"""Infer platform compatibility from skill metadata with negation + file detection."""
import json
import logging
import re
from typing import List

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.models.skill import Skill
from app.services.skill_batches import bulk_update_skills, commit_batch, skill_batches

logger = logging.getLogger(__name__)

PLATFORM_COLUMNS = (("platforms", "TEXT"),)


class PlatformInferrer:
    """Infers which platforms/runtimes a skill is compatible with."""

    LANGUAGE_MAP = {
        "Python": "python",
        "TypeScript": "node",
        "JavaScript": "node",
        "Go": "go",
        "Rust": "rust",
        "Ruby": "ruby",
        "Java": "java",
        "C#": "dotnet",
        "Shell": "cli",
        "Bash": "cli",
    }

    TOPIC_KEYWORDS = {
        "docker": "docker",
        "kubernetes": "k8s",
        "aws": "aws",
        "cli": "cli",
        "vscode": "vscode",
        "browser": "browser",
        "web": "browser",
        "chrome": "browser",
        "claude": "claude-code",
        "claude-code": "claude-code",
        "claude-skill": "claude-code",
        "codex": "codex",
        "openai-codex": "codex",
        "codex-skill": "codex",
        "gemini": "gemini",
        "mcp": "mcp",
        "model-context-protocol": "mcp",
        "mcp-server": "mcp",
    }

    # Short enough to sit inside unrelated words, so matched only as whole words:
    # "web" in "websites", "cli" in "mcp-client", "aws" in "laws" (11-05).
    WHOLE_WORD_KEYWORDS = {"web", "cli", "aws"}

    # A topic like gemini-seo or perplexity-geo names an engine the skill optimizes
    # for, not a runtime it runs on (Akii's SEO plugin was listed under Gemini).
    OPTIMIZATION_TARGET_TOPIC = re.compile(r"-(?:seo|geo|aeo)$")

    NEGATION_PATTERNS = [
        r"not\s+compatible\s+with\s+(\w+)",
        r"without\s+(\w+)\s+support",
        r"no\s+(\w+)\s+support",
        r"doesn'?t\s+support\s+(\w+)",
    ]

    FILE_HINTS = {
        "dockerfile": "docker",
        "docker-compose": "docker",
        "mcp.json": "mcp",
        "package.json": "node",
        "pyproject.toml": "python",
        "cargo.toml": "rust",
        "go.mod": "go",
        "makefile": "cli",
    }

    def infer_all(self, db: Session, batch_size: int = 500,
                  repo_names: list[str] | None = None) -> int:
        """Infer platforms for skills. If repo_names given, only those."""
        seen = count = 0
        use_bulk = hasattr(db, "execute")
        for batch in skill_batches(db, repo_names, batch_size):
            seen += len(batch)
            if use_bulk:
                rows = [{"id": skill.id, "platforms": json.dumps(self._infer(skill))} for skill in batch]
                try:
                    bulk_update_skills(db, PLATFORM_COLUMNS, rows)
                except SQLAlchemyError as exc:
                    logger.error("Platform inference: batch at %d failed: %s", seen, exc)
                    db.rollback()
                    continue
            else:
                for skill in batch:
                    skill.platforms = json.dumps(self._infer(skill))
            if commit_batch(db, "Platform inference", seen):
                count += len(batch)
        logger.info("Platform inference: %d skills", count)
        return count

    def _infer(self, skill: Skill) -> List[str]:
        platforms = set()

        # From language
        if skill.language and skill.language in self.LANGUAGE_MAP:
            platforms.add(self.LANGUAGE_MAP[skill.language])

        # From topics
        topics = json.loads(skill.topics) if skill.topics else []
        for topic in topics:
            topic_lower = topic.lower()
            if self.OPTIMIZATION_TARGET_TOPIC.search(topic_lower):
                continue
            for keyword, platform in self.TOPIC_KEYWORDS.items():
                if self._mentions(keyword, topic_lower):
                    platforms.add(platform)

        # From description
        desc_lower = (skill.description or "").lower()
        for keyword, platform in self.TOPIC_KEYWORDS.items():
            if self._mentions(keyword, desc_lower):
                platforms.add(platform)

        # From repo name
        name_lower = skill.repo_name.lower()
        for keyword, platform in self.TOPIC_KEYWORDS.items():
            if self._mentions(keyword, name_lower):
                platforms.add(platform)

        # File hints from description + README preview
        readme_preview = (skill.readme_content or "")[:2000].lower() if hasattr(skill, "readme_content") and skill.readme_content else ""
        combined_text = f"{desc_lower} {readme_preview}"
        for file_hint, platform in self.FILE_HINTS.items():
            if file_hint in combined_text:
                platforms.add(platform)

        # Apply negation: remove platforms explicitly excluded in description
        for pattern in self.NEGATION_PATTERNS:
            for match in re.findall(pattern, desc_lower):
                match_lower = match.lower()
                for keyword, platform in self.TOPIC_KEYWORDS.items():
                    if match_lower in keyword or keyword in match_lower:
                        platforms.discard(platform)
                for lang, platform in self.LANGUAGE_MAP.items():
                    if match_lower == lang.lower():
                        platforms.discard(platform)

        return sorted(platforms)

    @classmethod
    def _mentions(cls, keyword: str, text: str) -> bool:
        """Whether `text` mentions `keyword`: anywhere, or as a whole word for the short ones."""
        if keyword not in cls.WHOLE_WORD_KEYWORDS:
            return keyword in text
        return re.search(rf"(?<![a-z0-9]){re.escape(keyword)}(?![a-z0-9])", text) is not None
