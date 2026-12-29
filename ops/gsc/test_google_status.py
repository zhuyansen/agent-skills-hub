"""Unit tests for ops/gsc/google_status.py (no network).

Run from ops/gsc/: python -m pytest test_google_status.py
"""
from datetime import date

import google_status as gs

TODAY = date(2026, 12, 29)
INCIDENTS = [
    {"external_desc": "January 2027 core update", "begin": "2026-12-16T18:00:00+00:00", "end": None,
     "updates": [{"when": "2026-12-16T22:51:05+00:00", "text": "Preannounced the January 2027 core update, which focuses on …"}]},
    {"external_desc": "December 2026 spam update", "begin": "2026-12-08T08:29:00+00:00", "end": "2026-12-09T12:45:00+00:00",
     "updates": [{"when": "2026-12-09T12:43:06+00:00", "text": "The rollout was complete as of December 9, 2026."},
                 {"when": "2026-12-08T08:29:34+00:00", "text": "Released the December 2026 spam update <https://…>, which applies globally …"}]},
    {"external_desc": "December 2026 core update", "begin": "2026-11-24T15:02:00+00:00", "end": "2026-12-18T10:10:00+00:00",
     "updates": [{"when": "2026-12-18T10:09:53+00:00", "text": "The rollout was complete as of December 18, 2026."},
                 {"when": "2026-12-16T16:35:47+00:00", "text": "Released the December 2026 core update on December 2, 2026. This core update …"},
                 {"when": "2026-11-24T15:03:11+00:00", "text": "Preannounced the December 2026 core update, which focuses on …"}]},
    {"external_desc": "May 2026 core update", "begin": "2026-05-21T00:00:00+00:00", "end": "2026-06-02T00:00:00+00:00",
     "updates": [{"when": "2026-05-21T16:00:00+00:00", "text": "Released the May 2026 core update."}]},
    {"external_desc": "Issues affecting indexing", "begin": "2026-12-20T00:00:00+00:00", "end": None,
     "updates": [{"when": "2026-12-20T01:00:00+00:00", "text": "We are investigating …"}]},
]


def test_only_recent_core_and_spam_updates_newest_first():
    names = [e["name"] for e in gs.summarize(INCIDENTS, TODAY)]
    assert names == ["January 2027 core update", "December 2026 spam update", "December 2026 core update"]


def test_a_preannounced_update_has_no_release_yet():
    january = gs.summarize(INCIDENTS, TODAY)[0]
    assert (january["state"], january["announced"], january["released"], january["end"]) == ("preannounced", "2026-12-16", None, None)


def test_the_release_day_comes_from_the_text_when_the_post_came_later():
    december = next(e for e in gs.summarize(INCIDENTS, TODAY) if e["name"] == "December 2026 core update")
    assert december["state"] == "complete"
    assert (december["released"], december["released_posted"], december["end"]) == ("2026-12-02", "2026-12-16", "2026-12-18")


def test_without_a_day_in_the_text_the_release_post_dates_it():
    spam = next(e for e in gs.summarize(INCIDENTS, TODAY) if e["name"] == "December 2026 spam update")
    assert spam["released"] == "2026-12-08"


def test_released_and_not_finished_is_rolling():
    rolling = [{**INCIDENTS[2], "end": None}]
    assert gs.summarize(rolling, TODAY)[0]["state"] == "rolling"
