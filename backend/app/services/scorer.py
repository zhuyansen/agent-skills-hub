import json
import logging
import math
from datetime import datetime, timezone
from typing import List

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.models.skill import Skill
from app.services.platform_inferrer import PlatformInferrer
from app.services.quality_analyzer import QualityAnalyzer
from app.services.skill_batches import bulk_update_skills, commit_batch
from app.services.token_estimator import TokenEstimator

logger = logging.getLogger(__name__)

SCORE_COLUMNS = (
    ("score", "DOUBLE PRECISION"),
    ("star_momentum", "DOUBLE PRECISION"),
)
# Progress line every this many scores written
SCORE_LOG_EVERY = 2000
# A new row carries the column default, score 0, until its first scoring lands. A score batch that
# times out is rolled back and skipped (_write_scores), and a sync scores only the Repos it changed,
# so nothing picked those rows up again: on 2026-12-25, 2,227 rows were still at 0, left by bad
# nights in April, July, October, November and December. Each sync now takes up to this many of
# them along with its own. No row scored on a healthy sync has come out at exactly 0.
UNSCORED_CATCH_UP = 3000


def unscored_repo_names(db: Session, limit: int = UNSCORED_CATCH_UP) -> list[str]:
    """Repos still at the default score 0, newest first: the ones an earlier sync failed to score."""
    rows = db.execute(
        text("SELECT repo_full_name FROM skills WHERE score = 0 ORDER BY id DESC LIMIT :limit"),
        {"limit": limit},
    ).fetchall()
    return [row.repo_full_name for row in rows]


def with_unscored(changed: list[str], unscored: list[str]) -> list[str]:
    """`changed`, then the unscored Repos that are not already in it."""
    seen = set(changed)
    return changed + [name for name in unscored if name not in seen]


def with_catch_up(db: Session, changed: list[str]) -> list[str]:
    """`changed` plus the Repos earlier syncs left unscored; just `changed` when that lookup fails."""
    try:
        return with_unscored(changed, unscored_repo_names(db))
    except SQLAlchemyError as exc:
        logger.warning("Unscored catch-up skipped: %s", exc)
        db.rollback()
        return changed


class ScoringEngine:
    """Computes a 0-100 quality score for each skill.

    v3 improvements (inspired by SkillsBench paper, arXiv:2602.12670):
    - Domain-aware scoring: specialized domains (healthcare, manufacturing, etc.)
      benefit most from Skills (+51.9pp healthcare vs +4.5pp software engineering)
    - Quality weight increased: paper shows skill quality is the #1 predictor
    - Platform diversity bonus: paper shows cross-harness portability matters
    - Log normalization for stars/forks/followers/commits (reduces outlier dominance)
    - Exponential time decay for recency (smooth curve instead of step function)
    - Momentum uses z-score instead of min-max (better distribution)
    """

    WEIGHTS = {
        "stars": 0.15,           # reduced from 0.18: paper shows stars != quality
        "forks": 0.08,           # reduced from 0.10
        "author_followers": 0.06,  # reduced from 0.08
        "issue_resolution": 0.10,
        "commits": 0.08,        # reduced from 0.10
        "recency": 0.11,
        "quality": 0.25,        # INCREASED from 0.20: paper's key finding
        "size_bonus": 0.05,
        "momentum": 0.07,       # reduced from 0.08
        "domain_bonus": 0.05,   # NEW: domain-specific effectiveness
    }

    # Display-scale factor. The 10 signals are partially anti-correlated (an
    # established repo can't also have spike momentum; famous repos lose the
    # size bonus), so the raw weighted sum empirically tops out ~67/100 —
    # which reads as "the best repo in the catalog is a C+". The composite is
    # a ranking INDEX, not a measurement, so a monotonic rescale is legitimate:
    # ×1.42 puts the empirical ceiling at ~95 without changing any ordering.
    # Existing rows were backfilled with the same factor (2026-07-03); keep
    # them in sync if this ever changes.
    SCALE = 1.42

    @classmethod
    def finalize_score(cls, raw: float) -> float:
        """Map the 0-1 weighted signal sum to the displayed 0-100 score.

        Monotonic ×SCALE rescale capped at 100 — the composite is a ranking
        index, so rescaling the display range never reorders anything.
        Covered by tests/test_scorer.py.
        """
        return round(min(raw * 100 * cls.SCALE, 100.0), 1)

    # Domain specialization bonus — from SkillsBench Table 4
    # Paper shows Skills benefit varies hugely by domain:
    #   Healthcare: +51.9pp, Manufacturing: +41.9pp (high benefit)
    #   Software Engineering: +4.5pp, Mathematics: +6.0pp (low benefit, well-covered)
    # We give bonus to skills in under-served domains where Skills matter most
    DOMAIN_BONUS = {
        # Categories matching specialized domains (high Skills benefit)
        "mcp-server": 0.6,       # Infrastructure: cross-domain utility
        "claude-skill": 0.8,     # Agent-native: highest relevance
        "codex-skill": 0.7,      # Agent-native
        "agent-tool": 0.7,       # General agent tooling
        "ai-skill": 0.6,         # General AI skills
        "llm-plugin": 0.5,       # LLM integration
        "youmind-plugin": 0.5,   # Specialized plugin
        "uncategorized": 0.3,    # Unknown: neutral
    }

    # Topic-based domain bonus (supplement category-level scoring)
    # Skills in specialized/under-served domains get extra credit
    TOPIC_DOMAIN_BONUS = {
        "healthcare": 0.3, "medical": 0.3, "clinical": 0.3,
        "manufacturing": 0.25, "industrial": 0.25,
        "cybersecurity": 0.2, "security": 0.15,
        "finance": 0.2, "fintech": 0.2, "trading": 0.15,
        "robotics": 0.15, "iot": 0.15,
        "energy": 0.15, "climate": 0.15,
        "science": 0.1, "research": 0.1,
        "education": 0.1,
        # Well-covered domains get less bonus (models already know these)
        "web": 0.0, "frontend": 0.0, "backend": 0.0,
        "javascript": 0.0, "python": 0.0,
    }

    def score_all(self, db: Session, batch_size: int = 500,
                  changed_repo_names: list[str] | None = None) -> int:
        """Re-score skills with batch commits to avoid PgBouncer timeouts.

        If changed_repo_names is given, only run quality/platform/token analysis
        on those skills (incremental mode). Scoring normalization still uses all
        skills for correct min/max calculations.
        """
        # Run quality/platform/token only on changed skills (or all if first run)
        analyzer = QualityAnalyzer()
        analyzer.analyze_all(db, batch_size=batch_size,
                             repo_names=changed_repo_names)

        inferrer = PlatformInferrer()
        inferrer.infer_all(db, batch_size=batch_size,
                           repo_names=changed_repo_names)

        estimator = TokenEstimator()
        estimator.estimate_all(db, batch_size=batch_size,
                               repo_names=changed_repo_names)

        # Load lightweight tuples for global normalization stats
        # (avoids loading full ORM objects for 54K+ skills)
        rows = db.execute(text(
            "SELECT id, stars, forks, author_followers, total_commits, "
            "prev_stars, open_issues, total_issues, last_commit_at, "
            "quality_score, repo_size_kb, category, topics, language, "
            "star_momentum, repo_full_name "
            "FROM skills"
        )).fetchall()
        if not rows:
            return 0

        logger.info("Computing normalization stats from %d skills", len(rows))

        # Pre-compute log values and their global (min, max) bounds once —
        # avoids O(changed * total) min/max scans over ~300K rows.
        stars_log = [math.log1p(r.stars or 0) for r in rows]
        forks_log = [math.log1p(r.forks or 0) for r in rows]
        followers_log = [math.log1p(r.author_followers or 0) for r in rows]
        commits_log = [math.log1p(r.total_commits or 0) for r in rows]
        stars_lo, stars_hi = min(stars_log), max(stars_log)
        forks_lo, forks_hi = min(forks_log), max(forks_log)
        followers_lo, followers_hi = min(followers_log), max(followers_log)
        commits_lo, commits_hi = min(commits_log), max(commits_log)

        # Momentum z-score stats
        deltas = [(r.stars or 0) - (r.prev_stars or 0) for r in rows]
        delta_mean = sum(deltas) / len(deltas) if deltas else 0
        delta_std = (
            math.sqrt(sum((d - delta_mean) ** 2 for d in deltas) / len(deltas))
            if deltas
            else 1
        )
        if delta_std < 1:
            delta_std = 1

        # Build set of changed repo names for filtering
        changed_set = set(changed_repo_names) if changed_repo_names else None

        # Score only changed skills (or all if no filter)
        updates = []
        for i, row in enumerate(rows):
            if changed_set and row.repo_full_name not in changed_set:
                continue

            norm_stars = self._scale_bounds(stars_log[i], stars_lo, stars_hi)
            norm_forks = self._scale_bounds(forks_log[i], forks_lo, forks_hi)
            norm_followers = self._scale_bounds(followers_log[i], followers_lo, followers_hi)
            norm_commits = self._scale_bounds(commits_log[i], commits_lo, commits_hi)
            ir = self._issue_resolution_rate_raw(
                row.total_issues or 0, row.open_issues or 0)
            recency = self._recency_decay_raw(row.last_commit_at)
            quality = (row.quality_score or 0) / 100.0
            size_bonus = self._size_bonus_raw(row.repo_size_kb or 0)
            momentum = self._momentum_zscore_raw(
                row.stars or 0, row.prev_stars or 0,
                delta_mean, delta_std)
            domain_bonus = self._domain_bonus_raw(
                row.category, row.topics)

            raw = (
                self.WEIGHTS["stars"] * norm_stars
                + self.WEIGHTS["forks"] * norm_forks
                + self.WEIGHTS["author_followers"] * norm_followers
                + self.WEIGHTS["issue_resolution"] * ir
                + self.WEIGHTS["commits"] * norm_commits
                + self.WEIGHTS["recency"] * recency
                + self.WEIGHTS["quality"] * quality
                + self.WEIGHTS["size_bonus"] * size_bonus
                + self.WEIGHTS["momentum"] * momentum
                + self.WEIGHTS["domain_bonus"] * domain_bonus
            )
            updates.append({
                "id": row.id,
                "score": self.finalize_score(raw),
                "star_momentum": round(momentum, 3),
            })

        # Bulk UPDATE via single multi-row VALUES statement per batch
        logger.info("Updating scores for %d skills via bulk SQL", len(updates))
        written = self._write_scores(db, updates, batch_size)
        logger.info("Scored %d skills", written)
        return written

    @staticmethod
    def _write_scores(db: Session, updates: list[dict], batch_size: int) -> int:
        """Write scores one multi-row SQL batch at a time; a failing batch is rolled back and skipped."""
        written = 0
        for start in range(0, len(updates), batch_size):
            batch = updates[start:start + batch_size]
            try:
                bulk_update_skills(db, SCORE_COLUMNS, batch)
            except SQLAlchemyError as exc:
                logger.error("Score update: batch at %d failed: %s", start, exc)
                db.rollback()
                continue
            if commit_batch(db, "Score update", start + len(batch)):
                written += len(batch)
            if (start + batch_size) % SCORE_LOG_EVERY == 0 or start + batch_size >= len(updates):
                logger.info("Score update: %d/%d", min(start + batch_size, len(updates)), len(updates))
        return written

    @staticmethod
    def _scale_bounds(log_value: float, lo: float, hi: float) -> float:
        if hi <= lo:
            return 0.0
        return (log_value - lo) / (hi - lo)

    @classmethod
    def _log_normalize(cls, log_value: float, all_log_values: List[float]) -> float:
        """Normalize using log1p values to reduce outlier dominance.

        log1p(stars) compresses the range: a repo with 100k stars won't
        dominate 100x more than one with 1k stars (only ~2.3x in log space).
        """
        return cls._scale_bounds(log_value, min(all_log_values), max(all_log_values))

    @staticmethod
    def _issue_resolution_rate(skill: Skill) -> float:
        total = skill.total_issues
        if total == 0:
            return 0.5  # neutral when no issues exist
        closed = total - skill.open_issues
        return max(0.0, min(1.0, closed / total))

    @staticmethod
    def _recency_decay(skill: Skill) -> float:
        """Exponential time decay: e^(-0.01 * age_days).

        - 1 day old  -> 0.99
        - 30 days    -> 0.74
        - 90 days    -> 0.41
        - 180 days   -> 0.17
        - 365 days   -> 0.026

        Much smoother than the old step function.
        """
        if not skill.last_commit_at:
            return 0.05
        now = datetime.now(timezone.utc)
        last = skill.last_commit_at
        if last.tzinfo is None:
            last = last.replace(tzinfo=timezone.utc)
        days = max((now - last).total_seconds() / 86400, 0)
        return math.exp(-0.01 * days)

    @staticmethod
    def _momentum_zscore(skill: Skill, mean: float, std: float) -> float:
        """Z-score momentum: how many standard deviations above the mean.

        Clamp to [0, 1] for scoring. 0.5 = average growth.
        """
        delta = skill.stars - (skill.prev_stars or 0)
        z = (delta - mean) / std
        # Map z-score to 0-1: z=0 -> 0.5, z=2 -> ~0.95, z=-2 -> ~0.05
        return max(0.0, min(1.0, 0.5 + 0.25 * z))

    @staticmethod
    def _size_bonus(skill: Skill) -> float:
        """Reward focused repos, penalize bloated ones.

        Paper Finding 5: 2-3 focused Skills outperform 4+ Skills.
        Smaller, focused repos tend to be more effective as Skills.
        """
        size_kb = skill.repo_size_kb or 0
        if size_kb <= 0:
            return 0.3  # unknown size, neutral
        if size_kb <= 100:
            return 1.0  # micro: highly focused
        if size_kb <= 500:
            return 0.8  # small: good
        if size_kb <= 5000:
            return 0.5  # medium: ok
        return 0.2  # large: penalized

    def _domain_bonus(self, skill: Skill) -> float:
        """Domain-aware scoring bonus.

        SkillsBench Table 4 shows Skills benefit varies hugely by domain:
        - Healthcare: +51.9pp, Manufacturing: +41.9pp (specialized domains)
        - Software Engineering: +4.5pp (well-covered by models already)

        Skills in specialized/under-served domains deserve higher scores because
        they provide more value to agents that lack domain knowledge.
        """
        score = 0.0

        # Category-level bonus
        category = skill.category or "uncategorized"
        score += self.DOMAIN_BONUS.get(category, 0.3)

        # Topic-level bonus (check for specialized domain topics)
        try:
            topics = json.loads(skill.topics) if skill.topics else []
        except (json.JSONDecodeError, TypeError):
            topics = []

        max_topic_bonus = 0.0
        for topic in topics:
            topic_lower = topic.lower()
            for keyword, bonus in self.TOPIC_DOMAIN_BONUS.items():
                if keyword in topic_lower:
                    max_topic_bonus = max(max_topic_bonus, bonus)
        score += max_topic_bonus

        return min(score, 1.0)

    # ── Raw-value variants (for SQL-row scoring without ORM) ──

    @staticmethod
    def _issue_resolution_rate_raw(total_issues: int, open_issues: int) -> float:
        if total_issues == 0:
            return 0.5
        closed = total_issues - open_issues
        return max(0.0, min(1.0, closed / total_issues))

    @staticmethod
    def _recency_decay_raw(pushed_at) -> float:
        if not pushed_at:
            return 0.05
        now = datetime.now(timezone.utc)
        last = pushed_at
        if hasattr(last, 'tzinfo') and last.tzinfo is None:
            last = last.replace(tzinfo=timezone.utc)
        days = max((now - last).total_seconds() / 86400, 0)
        return math.exp(-0.01 * days)

    @staticmethod
    def _momentum_zscore_raw(stars: int, prev_stars: int,
                             mean: float, std: float) -> float:
        delta = stars - (prev_stars or 0)
        z = (delta - mean) / std
        return max(0.0, min(1.0, 0.5 + 0.25 * z))

    @staticmethod
    def _size_bonus_raw(size_kb: int) -> float:
        if size_kb <= 0:
            return 0.3
        if size_kb <= 100:
            return 1.0
        if size_kb <= 500:
            return 0.8
        if size_kb <= 5000:
            return 0.5
        return 0.2

    def _domain_bonus_raw(self, category: str, topics_json: str) -> float:
        score = 0.0
        score += self.DOMAIN_BONUS.get(category or "uncategorized", 0.3)
        try:
            topics = json.loads(topics_json) if topics_json else []
        except (json.JSONDecodeError, TypeError):
            topics = []
        max_topic_bonus = 0.0
        for topic in topics:
            topic_lower = topic.lower()
            for keyword, bonus in self.TOPIC_DOMAIN_BONUS.items():
                if keyword in topic_lower:
                    max_topic_bonus = max(max_topic_bonus, bonus)
        score += max_topic_bonus
        return min(score, 1.0)

