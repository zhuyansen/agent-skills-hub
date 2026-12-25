"""Unit tests for the ScoringEngine static helpers."""

import math
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from sqlalchemy.exc import OperationalError

from app.services.scorer import (UNSCORED_CATCH_UP, ScoringEngine, unscored_repo_names, with_catch_up,
                                 with_unscored)


def _make_skill(**overrides):
    """Create a minimal skill-like object for testing."""
    defaults = {
        "stars": 100,
        "forks": 20,
        "open_issues": 5,
        "total_issues": 20,
        "total_commits": 50,
        "author_followers": 10,
        "prev_stars": 80,
        "quality_score": 50,
        "repo_size_kb": 200,
        "last_commit_at": datetime.now(timezone.utc) - timedelta(days=10),
        "star_momentum": 0.0,
        "score": 0.0,
    }
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


class TestLogNormalize:
    def test_returns_zero_when_all_equal(self):
        vals = [math.log1p(10)] * 5
        assert ScoringEngine._log_normalize(vals[0], vals) == 0.0

    def test_min_is_zero(self):
        vals = [math.log1p(0), math.log1p(100), math.log1p(500)]
        assert ScoringEngine._log_normalize(vals[0], vals) == 0.0

    def test_max_is_one(self):
        vals = [math.log1p(0), math.log1p(100), math.log1p(500)]
        assert ScoringEngine._log_normalize(vals[-1], vals) == 1.0

    def test_mid_between_zero_and_one(self):
        vals = [math.log1p(0), math.log1p(100), math.log1p(500)]
        mid = ScoringEngine._log_normalize(vals[1], vals)
        assert 0.0 < mid < 1.0


class TestIssueResolutionRate:
    def test_no_issues_returns_neutral(self):
        skill = _make_skill(total_issues=0, open_issues=0)
        assert ScoringEngine._issue_resolution_rate(skill) == 0.5

    def test_all_closed(self):
        skill = _make_skill(total_issues=20, open_issues=0)
        assert ScoringEngine._issue_resolution_rate(skill) == 1.0

    def test_all_open(self):
        skill = _make_skill(total_issues=10, open_issues=10)
        assert ScoringEngine._issue_resolution_rate(skill) == 0.0

    def test_half_resolved(self):
        skill = _make_skill(total_issues=10, open_issues=5)
        assert ScoringEngine._issue_resolution_rate(skill) == 0.5


class TestRecencyDecay:
    def test_no_commit_returns_minimum(self):
        skill = _make_skill(last_commit_at=None)
        assert ScoringEngine._recency_decay(skill) == 0.05

    def test_recent_commit_near_one(self):
        skill = _make_skill(last_commit_at=datetime.now(timezone.utc) - timedelta(hours=1))
        assert ScoringEngine._recency_decay(skill) > 0.99

    def test_old_commit_near_zero(self):
        skill = _make_skill(last_commit_at=datetime.now(timezone.utc) - timedelta(days=365))
        assert ScoringEngine._recency_decay(skill) < 0.05

    def test_30_day_decay(self):
        skill = _make_skill(last_commit_at=datetime.now(timezone.utc) - timedelta(days=30))
        val = ScoringEngine._recency_decay(skill)
        assert 0.70 < val < 0.78  # e^(-0.3) ≈ 0.74

    def test_naive_datetime_handled(self):
        """Ensure naive datetimes (no tzinfo) don't crash."""
        skill = _make_skill(last_commit_at=datetime(2024, 1, 1))
        val = ScoringEngine._recency_decay(skill)
        assert 0.0 <= val <= 1.0


class TestMomentumZscore:
    def test_average_growth_maps_to_half(self):
        skill = _make_skill(stars=110, prev_stars=100)
        # mean=10, delta=10 => z=0 => 0.5
        assert ScoringEngine._momentum_zscore(skill, mean=10, std=5) == 0.5

    def test_high_growth_above_half(self):
        skill = _make_skill(stars=200, prev_stars=100)
        val = ScoringEngine._momentum_zscore(skill, mean=10, std=20)
        assert val > 0.5

    def test_no_growth_below_half(self):
        skill = _make_skill(stars=100, prev_stars=100)
        val = ScoringEngine._momentum_zscore(skill, mean=10, std=5)
        assert val < 0.5

    def test_clamped_to_zero_one(self):
        skill = _make_skill(stars=100, prev_stars=100)
        val = ScoringEngine._momentum_zscore(skill, mean=1000, std=1)
        assert val >= 0.0
        skill2 = _make_skill(stars=100000, prev_stars=0)
        val2 = ScoringEngine._momentum_zscore(skill2, mean=0, std=1)
        assert val2 <= 1.0


class TestSizeBonus:
    def test_unknown_size(self):
        assert ScoringEngine._size_bonus(_make_skill(repo_size_kb=0)) == 0.3

    def test_micro(self):
        assert ScoringEngine._size_bonus(_make_skill(repo_size_kb=50)) == 1.0

    def test_small(self):
        assert ScoringEngine._size_bonus(_make_skill(repo_size_kb=200)) == 0.8

    def test_medium(self):
        assert ScoringEngine._size_bonus(_make_skill(repo_size_kb=3000)) == 0.5

    def test_large(self):
        assert ScoringEngine._size_bonus(_make_skill(repo_size_kb=10000)) == 0.2


class TestFinalizeScore:
    """The ×1.42 display rescale (2026-07-03). 127K DB rows were backfilled
    with the same formula — if SCALE changes, the backfill must change too."""

    def test_scale_matches_backfill_factor(self):
        assert ScoringEngine.SCALE == 1.42

    def test_known_values(self):
        # Old empirical ceiling 66.8 → 94.9 (anthropics/skills).
        assert ScoringEngine.finalize_score(0.668) == 94.9
        assert ScoringEngine.finalize_score(0.0) == 0.0

    def test_cap_at_100(self):
        assert ScoringEngine.finalize_score(0.9) == 100.0
        assert ScoringEngine.finalize_score(5.0) == 100.0

    def test_monotonic_never_reorders(self):
        raws = [i / 1000 for i in range(0, 1001, 7)]
        scores = [ScoringEngine.finalize_score(r) for r in raws]
        assert scores == sorted(scores)

    def test_range_bounds(self):
        for r in (0.0, 0.1, 0.5, 0.704, 0.71, 1.0):
            assert 0.0 <= ScoringEngine.finalize_score(r) <= 100.0


def test_a_score_batch_that_fails_is_skipped_not_fatal():
    from sqlalchemy.exc import OperationalError

    from app.services.scorer import ScoringEngine

    class _Db:
        def __init__(self):
            self.executes = self.commits = self.rollbacks = 0

        def execute(self, stmt, params):
            self.executes += 1
            if 3 in (v for k, v in params.items() if k.startswith("id_")):
                raise OperationalError("UPDATE skills", {}, Exception("canceling statement due to statement timeout"))

        def commit(self):
            self.commits += 1

        def rollback(self):
            self.rollbacks += 1

    db = _Db()
    updates = [{"id": i, "score": 1.0, "star_momentum": 0.0} for i in range(1, 7)]
    assert ScoringEngine._write_scores(db, updates, 2) == 4  # the batch holding id 3 is dropped
    assert (db.executes, db.commits, db.rollbacks) == (3, 2, 1)


def test_bulk_sql_end_to_end_on_real_session():
    """QualityAnalyzer, PlatformInferrer, TokenEstimator, and ScoringEngine write via 1 VALUES query per batch."""
    from sqlalchemy import create_engine, event, text
    from sqlalchemy.orm import sessionmaker

    from app.services.platform_inferrer import PlatformInferrer
    from app.services.quality_analyzer import QualityAnalyzer
    from app.services.scorer import ScoringEngine
    from app.services.token_estimator import TokenEstimator

    engine = create_engine("sqlite:///:memory:")
    with engine.begin() as conn:
        conn.execute(text("""
            CREATE TABLE skills (
                id INTEGER PRIMARY KEY,
                repo_full_name TEXT UNIQUE NOT NULL,
                repo_name TEXT NOT NULL,
                repo_url TEXT NOT NULL,
                description TEXT DEFAULT '',
                homepage_url TEXT DEFAULT '',
                author_name TEXT NOT NULL,
                author_avatar_url TEXT DEFAULT '',
                author_followers INTEGER DEFAULT 0,
                stars INTEGER DEFAULT 0,
                forks INTEGER DEFAULT 0,
                open_issues INTEGER DEFAULT 0,
                total_issues INTEGER DEFAULT 0,
                watchers INTEGER DEFAULT 0,
                total_commits INTEGER DEFAULT 0,
                contributors_count INTEGER DEFAULT 0,
                created_at DATETIME,
                last_commit_at DATETIME,
                pushed_at DATETIME,
                category TEXT DEFAULT 'uncategorized',
                language TEXT DEFAULT '',
                topics TEXT DEFAULT '[]',
                tags TEXT DEFAULT '{}',
                license TEXT DEFAULT '',
                score REAL DEFAULT 0.0,
                prev_stars INTEGER DEFAULT 0,
                star_momentum REAL DEFAULT 0.0,
                quality_completeness REAL DEFAULT 0.0,
                quality_clarity REAL DEFAULT 0.0,
                quality_specificity REAL DEFAULT 0.0,
                quality_examples REAL DEFAULT 0.0,
                quality_score REAL DEFAULT 0.0,
                project_type TEXT DEFAULT 'tool',
                quality_agent_readiness REAL DEFAULT 0.0,
                size_category TEXT DEFAULT 'unknown',
                repo_size_kb INTEGER DEFAULT 0,
                readme_size INTEGER DEFAULT 0,
                readme_content TEXT,
                readme_structure_score REAL DEFAULT 0.0,
                readme_fetched_at DATETIME,
                file_count INTEGER DEFAULT 0,
                platforms TEXT DEFAULT '[]',
                estimated_tokens INTEGER DEFAULT 0,
                security_grade TEXT DEFAULT 'unknown',
                security_flags TEXT DEFAULT '[]',
                security_scanned_at DATETIME,
                scanner_version TEXT,
                security_llm_grade TEXT,
                security_llm_analysis TEXT,
                is_official BOOLEAN DEFAULT 0,
                first_seen DATETIME,
                last_synced DATETIME
            )
        """))
        for i in range(1, 6):
            conn.execute(
                text(
                    "INSERT INTO skills (id, repo_full_name, repo_name, repo_url, author_name, "
                    "description, language, topics, stars, repo_size_kb, readme_size, readme_content) "
                    "VALUES (:id, :full, :name, :url, 'org', 'A claude skill for testing', 'Python', "
                    "'[\"claude-code\",\"mcp\"]', :stars, 100, 1200, '# Install\n```bash\npip install x\n```')"
                ),
                {"id": i, "full": f"org/skill-{i}", "name": f"skill-{i}", "url": f"https://github.com/org/skill-{i}", "stars": i * 50},
            )

    update_stmts: list[str] = []

    @event.listens_for(engine, "before_cursor_execute")
    def _track(_conn, _cursor, statement, _params, _ctx, _many):
        if "UPDATE skills" in statement:
            update_stmts.append(statement)

    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    with SessionLocal() as db:
        names = [f"org/skill-{i}" for i in range(1, 6)]
        assert QualityAnalyzer().analyze_all(db, batch_size=3, repo_names=names) == 5
        assert PlatformInferrer().infer_all(db, batch_size=3, repo_names=names) == 5
        assert TokenEstimator().estimate_all(db, batch_size=3, repo_names=names) == 5
        assert ScoringEngine()._write_scores(
            db,
            [{"id": i, "score": 50.0 + i, "star_momentum": 0.5} for i in range(1, 6)],
            batch_size=3,
        ) == 5

        rows = db.execute(
            text("SELECT id, quality_score, platforms, estimated_tokens, score, star_momentum FROM skills ORDER BY id")
        ).fetchall()

    # 5 rows with batch_size=3 => exactly 2 bulk UPDATE statements per phase (8 total, not 20).
    assert len(update_stmts) == 8
    assert all("WITH v(" in s and "FROM v" in s for s in update_stmts)
    for idx, row in enumerate(rows, start=1):
        assert row.quality_score > 0
        assert "python" in row.platforms and "claude-code" in row.platforms
        assert row.estimated_tokens > 0
        assert row.score == 50.0 + idx
        assert row.star_momentum == 0.5


class _ScoreDb:
    """Answers the one query unscored_repo_names runs, over rows of (id, repo_full_name, score)."""

    def __init__(self, rows):
        self.rows, self.statements = rows, []

    def execute(self, statement, params):
        self.statements.append((str(statement), dict(params)))
        left = sorted((r for r in self.rows if r[2] == 0), key=lambda r: -r[0])[:params["limit"]]
        return SimpleNamespace(fetchall=lambda: [SimpleNamespace(repo_full_name=r[1]) for r in left])


class TestUnscoredCatchUp:
    """Rows whose first scoring failed sit at the default 0; the next sync takes them along."""

    def test_only_rows_at_zero_newest_first(self):
        db = _ScoreDb([(1, "o/old-zero", 0), (2, "o/scored", 41.5), (3, "o/new-zero", 0.0), (4, "o/low", 0.1)])
        assert unscored_repo_names(db) == ["o/new-zero", "o/old-zero"]

    def test_the_query_reads_the_score_index_and_is_capped(self):
        db = _ScoreDb([(i, f"o/r{i}", 0) for i in range(1, 11)])
        assert unscored_repo_names(db, limit=4) == ["o/r10", "o/r9", "o/r8", "o/r7"]
        statement, params = db.statements[0]
        assert "WHERE score = 0" in statement and "ORDER BY id DESC" in statement
        assert params == {"limit": 4}
        unscored_repo_names(db)
        assert db.statements[1][1] == {"limit": UNSCORED_CATCH_UP}

    def test_changed_repos_come_first_and_none_is_listed_twice(self):
        changed = ["o/a", "o/b"]
        assert with_unscored(changed, ["o/z", "o/b", "o/y"]) == ["o/a", "o/b", "o/z", "o/y"]
        assert changed == ["o/a", "o/b"]

    def test_nothing_left_behind_changes_nothing(self):
        assert with_unscored(["o/a"], []) == ["o/a"]
        assert with_unscored([], ["o/z"]) == ["o/z"]

    def test_the_sync_scores_its_own_repos_plus_the_ones_left_at_zero(self):
        db = _ScoreDb([(1, "o/left", 0), (2, "o/changed", 0), (3, "o/fine", 55.0)])
        assert with_catch_up(db, ["o/changed", "o/other"]) == ["o/changed", "o/other", "o/left"]

    def test_a_failed_lookup_never_stops_the_sync(self):
        class _Down:
            rolled_back = False

            def execute(self, statement, params):
                raise OperationalError("SELECT", params, Exception("canceling statement due to statement timeout"))

            def rollback(self):
                self.rolled_back = True

        db = _Down()
        assert with_catch_up(db, ["o/a"]) == ["o/a"]
        assert db.rolled_back
