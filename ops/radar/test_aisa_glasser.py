"""Unit tests for Glasser.ai backend + OpenRouter chat fallback in ops/radar/aisa.py."""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import aisa  # noqa: E402


def test_backend_selection(monkeypatch):
    monkeypatch.delenv("RADAR_BACKEND", raising=False)
    monkeypatch.delenv("GLASSER_API_KEY", raising=False)
    assert aisa.use_glasser() is False

    monkeypatch.setenv("GLASSER_API_KEY", "gl_test")
    assert aisa.use_glasser() is True

    monkeypatch.setenv("RADAR_BACKEND", "aisa")
    assert aisa.use_glasser() is False


def test_glasser_dataforseo_trends_and_volume(monkeypatch):
    monkeypatch.setenv("GLASSER_API_KEY", "gl_test")
    monkeypatch.delenv("RADAR_BACKEND", raising=False)

    seen = []

    def fake_req(url, body, idem="", tries=2):
        seen.append((url, body, idem))
        return {
            "id": "run_1",
            "status": "COMPLETED",
            "charge_usd": "0.0012",
            "output": {"tasks": [{"status_code": 20000, "result": [{"items": []}]}]},
        }

    monkeypatch.setattr(aisa, "_glasser_request", fake_req)
    data, cost = aisa.call_all([
        {
            "call_id": "s0",
            "tool": "post_dataforseo_keywords_trends_explore_live",
            "arguments": {"body": [{"keywords": ["claude code"], "date_from": "2026-11-01", "date_to": "2026-12-03"}]},
        },
        {
            "call_id": "vol",
            "tool": "post_dataforseo_keywords_gads_search_volume_live",
            "arguments": {"body": [{"keywords": ["claude code"], "location_code": 2840, "language_code": "en"}]},
        },
    ])

    assert cost == 2400
    assert set(data.keys()) == {"s0", "vol"}
    assert data["s0"]["tasks"][0]["status_code"] == 20000
    assert seen[0][1] == {
        "provider": "dataforseo",
        "endpoint": "/v3/keywords_data/dataforseo_trends/explore/live",
        "input": {"keywords": ["claude code"], "date_from": "2026-11-01", "date_to": "2026-12-03"},
    }
    assert seen[1][1]["endpoint"] == "/v3/keywords_data/google_ads/search_volume/live"
    assert seen[0][2] and seen[1][2] and seen[0][2] != seen[1][2]


def test_glasser_twitter_user_posts_and_search_normalization(monkeypatch):
    monkeypatch.setenv("GLASSER_API_KEY", "gl_test")
    monkeypatch.delenv("RADAR_BACKEND", raising=False)

    def fake_req(url, body, idem="", tries=2):
        if body["endpoint"] == "/twitter.user_posts":
            assert body["input"] == {"handle": "dotey"}
            return {
                "id": "run_u",
                "status": "COMPLETED",
                "charge_usd": "0.00037",
                "output": {
                    "output": {
                        "data": {
                            "tweets": [
                                {
                                    "id": "1996285439867556304",
                                    "text": "Testing NewTool https://t.co/abc",
                                    "likes": 1565,
                                    "views": 1109599,
                                    "createdUtc": 1764786512,
                                    "authorHandle": "dotey",
                                    "url": "https://x.com/dotey/status/1996285439867556304",
                                    "lang": "en",
                                }
                            ]
                        }
                    }
                },
            }
        assert body["endpoint"] == "/twitter.search"
        assert body["input"] == {"query": '"NewTool" min_faves:5', "queryType": "Top"}
        return {
            "id": "run_s",
            "status": "COMPLETED",
            "charge_usd": "0.00046",
            "output": {
                "output": {
                    "data": {
                        "items": [
                            {
                                "id": "2127081307427459521",
                                "text": "NewTool is awesome",
                                "likeCount": 954,
                                "viewCount": 136081,
                                "createdUtc": 1764786512,
                                "authorUsername": "alice",
                                "url": "https://x.com/alice/status/2127081307427459521",
                                "lang": "en",
                            }
                        ]
                    }
                }
            },
        }

    monkeypatch.setattr(aisa, "_glasser_request", fake_req)
    data, cost = aisa.call([
        {"call_id": "dotey", "tool": "get_twitter_user_last_tweets", "arguments": {"userName": "@dotey"}},
        {
            "call_id": "s",
            "tool": "get_twitter_tweet_advanced_search",
            "arguments": {"query": '"NewTool" min_faves:5', "queryType": "Top"},
        },
    ])

    assert cost == 830
    u_tweet = data["dotey"]["data"]["tweets"][0]
    assert u_tweet["likeCount"] == 1565
    assert u_tweet["viewCount"] == 1109599
    assert u_tweet["author"]["userName"] == "dotey"
    assert u_tweet["createdAt"].endswith("+0000 2025")

    s_tweet = data["s"]["tweets"][0]
    assert s_tweet["likeCount"] == 954
    assert s_tweet["author"]["userName"] == "alice"
    assert data["s"]["data"]["tweets"][0]["id"] == "2127081307427459521"


def test_glasser_tikhub_adapters_and_polling(monkeypatch):
    monkeypatch.setenv("GLASSER_API_KEY", "gl_test")
    monkeypatch.delenv("RADAR_BACKEND", raising=False)
    monkeypatch.setattr(aisa.time, "sleep", lambda _: None)

    calls_seen = []

    def fake_req(url, body, idem="", tries=2):
        calls_seen.append((url, body))
        if body is not None:
            return {"id": "run_async", "status": "QUEUED"}
        return {
            "id": "run_async",
            "status": "COMPLETED",
            "charge_usd": "0.001",
            "output": {"code": 200, "data": {"list": []}},
        }

    monkeypatch.setattr(aisa, "_glasser_request", fake_req)
    data, cost = aisa.call([
        {
            "call_id": "tags",
            "tool": "post_tikhub_tiktok_ads_get_trends_hashtag_list",
            "arguments": {"body": {"country_code": "US", "period": 7, "limit": 20}},
        }
    ])
    assert cost == 1000
    assert data["tags"]["code"] == 200
    assert calls_seen[0][1]["input"] == {"country_code": "US", "time_range": 7, "limit": 20}
    assert calls_seen[1][0].endswith("/v1/runs/run_async")


def test_glasser_failed_item_omitted_without_aborting_batch(monkeypatch):
    monkeypatch.setenv("GLASSER_API_KEY", "gl_test")
    monkeypatch.delenv("RADAR_BACKEND", raising=False)

    def fake_req(url, body, idem="", tries=2):
        if body["input"]["handle"] == "missing":
            return {"id": "run_bad", "status": "FAILED", "charge_usd": "0.00", "output": None}
        return {
            "id": "run_ok",
            "status": "COMPLETED",
            "charge_usd": "0.0004",
            "output": {"output": {"data": {"tweets": []}}},
        }

    monkeypatch.setattr(aisa, "_glasser_request", fake_req)
    data, cost = aisa.call_all([
        {"call_id": "missing", "tool": "get_twitter_user_last_tweets", "arguments": {"userName": "missing"}},
        {"call_id": "ok", "tool": "get_twitter_user_last_tweets", "arguments": {"userName": "ok"}},
    ])
    assert "missing" not in data
    assert "ok" in data
    assert cost == 400


def test_chat_routes_to_openrouter_when_glasser_active(monkeypatch):
    monkeypatch.setenv("GLASSER_API_KEY", "gl_test")
    monkeypatch.setenv("OPENROUTER_API_KEY", "or_test")
    monkeypatch.setenv("AISA_API_KEY", "aisa_empty")
    monkeypatch.delenv("RADAR_BACKEND", raising=False)

    captured = {}

    def fake_send(req, timeout):
        captured["url"] = req.full_url
        captured["auth"] = req.get_header("Authorization")
        captured["body"] = json.loads(req.data.decode())
        return {"choices": [{"message": {"content": '{"ok": true}'}}]}

    monkeypatch.setattr(aisa, "send", fake_send)
    res = aisa.chat("claude-sonnet-4-6", "sys", "usr", max_tokens=500)
    assert res == '{"ok": true}'
    assert captured["url"] == aisa.OPENROUTER_CHAT
    assert captured["auth"] == "Bearer or_test"
    assert captured["body"]["model"] == "anthropic/claude-sonnet-4.6"
