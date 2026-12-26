"""B2 Search Console snapshot. No OAuth or network required."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "ops" / "gsc"))
import skill_search as search  # noqa: E402


def row(path, impressions, clicks=0):
    return {"page": "https://agentskillshub.top/" + path, "impressions": impressions, "clicks": clicks}


def test_search_thresholds_apply_after_normalizing_page_variants():
    # A page qualifies on one click, or on more than 50 impressions (more than 5 until 2026-12-25).
    assert search.qualified_repos([
        row("skill/Owner/One/", 50),
        row("skill/Owner/Two/", 1, 1),
        row("skill/owner/Three?ref=x", 40),
        row("skill/Owner/THREE/#details", 11),
        row("skill/Owner/One/sub-skill/", 100, 10),
        row("audit/Owner/One/", 100, 10),
        row("browse/skills/a/", 100, 10),
        {**row("", 10), "page": "https://example.org/skill/Owner/One/"},
    ]) == ["owner/three", "owner/two"]


def test_all_gsc_pages_are_read(monkeypatch):
    from types import SimpleNamespace

    rows = [row("skill/owner/one/", 50), row("skill/owner/two/", 1), row("skill/owner/one/", 1)]

    def query(service, site, start, end, dimensions, limit, data_state, start_row):
        assert dimensions == ["page"]
        return rows[start_row:start_row + limit]

    monkeypatch.setattr(search, "PAGE_SIZE", 2)
    monkeypatch.setitem(sys.modules, "fetch_gsc", SimpleNamespace(
        get_service=lambda: None, pick_site=lambda svc: "site", query=query,
    ))
    assert search.qualified_repos(search.fetch_pages("2026-09-14", "2026-12-16")) == ["owner/one"]
