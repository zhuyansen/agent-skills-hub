from sqlalchemy import BigInteger, Column, DateTime, ForeignKey, String
from sqlalchemy.sql import func

from app.database import Base


class SecurityCheck(Base):
    """The last time the grader looked at a skill whose inputs moved, and what it saw (049).

    input_key hashes what the rules see of the row apart from the README text
    (grade_refresh.input_key). When it is unchanged the grade cannot change, so the
    grader records the look here instead of rewriting the skills row: a skills
    write re-inserts the README into the 1.1 GB full-text index. The audit page's
    "Audited" date is the later of this and skills.security_scanned_at.
    """

    __tablename__ = "security_checks"

    skill_id = Column(BigInteger, ForeignKey("skills.id", ondelete="CASCADE"), primary_key=True)  # skills.id is bigint
    input_key = Column(String(32), nullable=False)
    checked_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
