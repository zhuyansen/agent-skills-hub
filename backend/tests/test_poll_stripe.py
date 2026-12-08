"""Unit tests for ops/stripe/poll_stripe.py multi-SKU fulfillment & redaction."""

import importlib.util
import json
from pathlib import Path
import re
import sys
import time
import urllib.error

import pytest

POLL_PATH = Path(__file__).resolve().parents[2] / "ops" / "stripe" / "poll_stripe.py"
SPEC = importlib.util.spec_from_file_location("poll_stripe", POLL_PATH)
assert SPEC and SPEC.loader
poll_stripe = importlib.util.module_from_spec(SPEC)
sys.modules["poll_stripe"] = poll_stripe
SPEC.loader.exec_module(poll_stripe)


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    """Every outbound call in poll_stripe goes through http_json. A test that does not stub it
    fails here instead of reaching Stripe, Resend, GitHub or the live PostHog project: from
    2026-11-18 to 11-25 each local run of this file posted a fake $0 `purchase_completed`."""
    def refuse(url, *args, **kwargs):
        # pytest.fail raises a BaseException: send_posthog_purchase's best-effort
        # `except Exception` would swallow an AssertionError and let the test pass.
        pytest.fail(f"unexpected network call in a unit test: {url}")
    monkeypatch.setattr(poll_stripe, "http_json", refuse)


def record_http(monkeypatch, replies=None):
    """Stub http_json; return the list of (url, body) it receives. `replies` maps a URL suffix to a reply."""
    calls = []
    def fake_http(url, headers, data=None, method="GET"):
        calls.append((url, json.loads(data.decode()) if data else None))
        return next((r for suffix, r in (replies or {}).items() if url.endswith(suffix)), {})
    monkeypatch.setattr(poll_stripe, "http_json", fake_http)
    return calls


def live_session(**extra):
    return {"id": "cs_live_a1", "livemode": True, "amount_total": 4900, "currency": "usd",
            "client_reference_id": "fasttrack--owner--repo", **extra}


def test_classify_session_skus():
    assert poll_stripe.classify_session({"client_reference_id": "pro--hub-member"}) == ("pro", "hub-member")
    assert poll_stripe.classify_session({"client_reference_id": "cigate--acme--skills"}) == ("cigate", "acme/skills")
    assert poll_stripe.classify_session({"client_reference_id": "fasttrack--foo--bar"}) == ("fasttrack", "foo/bar")
    assert poll_stripe.classify_session({"client_reference_id": "sponsor--acme--left"}) == ("sponsor", "acme/left")
    assert poll_stripe.classify_session({"client_reference_id": "owner--repo"}) is None
    assert poll_stripe.classify_session({"mode": "subscription"}) is None


def test_pro_fulfillment_redacts_key_and_email_from_public_issue(monkeypatch):
    calls = []
    fake_issued_key = "ash_pro_" + "testkey1234567890"

    def fake_http(url, headers, data=None, method="GET"):
        body = json.loads(data.decode()) if data else None
        calls.append((url, method, body))
        if url.endswith("/rest/v1/rpc/issue_pro_key"):
            return {"status": "issued", "key": fake_issued_key, "note": "pro-usd-29"}
        if url.endswith("/issues"):
            return {"html_url": "https://github.com/zhuyansen/agent-skills-hub/issues/999"}
        return {}

    monkeypatch.setattr(poll_stripe, "http_json", fake_http)
    monkeypatch.setattr(poll_stripe, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(poll_stripe, "SUPABASE_ANON_KEY", "anon-key")
    monkeypatch.setattr(poll_stripe, "ISSUE_SECRET", "issue-secret")
    monkeypatch.setattr(poll_stripe, "RESEND_KEY", "re_test")
    monkeypatch.setattr(poll_stripe, "EMAIL_FROM", "hub@agentskillshub.top")
    monkeypatch.setattr(poll_stripe, "GH_TOKEN", "gh-token")

    session = {
        "id": "cs_test_12345",
        "amount_total": 2900,
        "currency": "usd",
        "payment_status": "paid",
        "client_reference_id": "pro--early-usd",
        "customer_details": {"email": "alice@acme.com"},
    }
    url = poll_stripe.process_session(session)
    assert url.endswith("/issues/999")

    # 1. RPC received exact order_id & pro-usd-29 note
    rpc_calls = [c for c in calls if "issue_pro_key" in c[0]]
    assert len(rpc_calls) == 1
    assert rpc_calls[0][2]["p_order_id"] == "cs_test_12345"
    assert rpc_calls[0][2]["p_note"] == "pro-usd-29"

    # 2. Buyer received plaintext key via Resend
    resend_calls = [c for c in calls if "api.resend.com" in c[0]]
    assert len(resend_calls) == 2
    buyer_mail = resend_calls[0][2]
    assert buyer_mail["to"] == ["alice@acme.com"]
    assert fake_issued_key in buyer_mail["html"]

    # 3. Public GitHub issue NEVER contains plaintext key or unmasked email
    gh_calls = [c for c in calls if "/issues" in c[0]]
    assert len(gh_calls) == 1
    issue_body = gh_calls[0][2]["body"]
    assert fake_issued_key not in issue_body
    assert "alice@acme.com" not in issue_body
    assert "a***@acme.com" in issue_body
    assert "issued_and_emailed" in issue_body


def test_standard_link_classified():
    assert poll_stripe.classify_session({"payment_link": "plink_1Uci7YC0OZ4h2np2hIc1ZLGo"}) == ("pro", "pro-member")
    assert poll_stripe.classify_session({"payment_link": "plink_1UgzRAC0OZ4h2np2aID8YJyu"}) == ("fasttrack", "(not provided)")
    assert poll_stripe.classify_session({"payment_link": "plink_1UgzUyC0OZ4h2np2GtR3MNok"}) == ("sponsor", "homepage-rail")


GOSAIL_CLUB_LINK = "plink_1UkLE3KxN1pR2MRjzp5XXKkM"
CLUB_REF = "gosailclub--sc123--octocat--REF88--en__ph_vis99"
CLUB_META = {"source": "agentskillshub", "sku": "gosailclub"}


def test_gosailglobal_links_classified():
    expected = {
        "plink_1UkLDlKxN1pR2MRjgk5gb96J": ("pro", "pro-member"),
        "plink_1UkLDoKxN1pR2MRjWh4qEaCN": ("pro", "pro-member"),
        "plink_1UkLDtKxN1pR2MRjIZZ0noY5": ("cigate", "team-ci-gate"),
        "plink_1UkLDvKxN1pR2MRj1Ydp2Ayv": ("fasttrack", "(not provided)"),
        "plink_1UkLDxKxN1pR2MRjHQSSFIwu": ("sponsor", "homepage-rail"),
        GOSAIL_CLUB_LINK: ("gosailclub", "club-starter"),
    }
    assert {link: poll_stripe.classify_session({"payment_link": link}) for link in expected} == expected
    # As Stripe sends them: the link's metadata is on the session.
    assert poll_stripe.classify_session({"payment_link": "plink_1UkLDtKxN1pR2MRjIZZ0noY5", "client_reference_id": "cigate--acme--team",
                                         "metadata": {"source": "agentskillshub", "sku": "cigate"}}) == ("cigate", "acme/team")


@pytest.mark.parametrize("link, note", [
    ("plink_1UchmqC0OZ4h2np2kGFSR5Qr", "pro-usd-29"),  # BRICKAI early bird
    ("plink_1UkLDlKxN1pR2MRjgk5gb96J", "pro-usd-29"),  # GoSailGlobal early bird
    ("plink_1Uci7YC0OZ4h2np2hIc1ZLGo", "pro-usd-49"),  # BRICKAI standard
    ("plink_1UkLDoKxN1pR2MRjWh4qEaCN", "pro-usd-49"),  # GoSailGlobal standard
])
def test_either_early_bird_link_records_the_29_note(monkeypatch, link, note):
    monkeypatch.setattr(poll_stripe, "SUPABASE_URL", "https://example.test")
    monkeypatch.setattr(poll_stripe, "SUPABASE_ANON_KEY", "test")
    monkeypatch.setattr(poll_stripe, "ISSUE_SECRET", "test")
    calls = record_http(monkeypatch, {"/rpc/issue_pro_key": {"status": "already_issued"}})
    poll_stripe.issue_member_key({"id": "cs_live_x", "payment_link": link, "amount_total": 2900}, "pro", "a@example.com")
    assert [body["p_note"] for _, body in calls] == [note]


def test_a_purchase_on_either_early_bird_link_is_reported_as_early_bird(monkeypatch):
    calls = record_http(monkeypatch)
    for link in sorted(poll_stripe.EARLY_BIRD_LINKS):
        poll_stripe.send_posthog_purchase(live_session(payment_link=link, amount_total=2900), "pro")
    assert [body["properties"]["is_early_bird"] for _, body in calls] == [True, True]


def test_the_club_link_is_gosailclub_with_and_without_the_prefix():
    classify = poll_stripe.classify_session
    # metadata.sku decides first, so the target is the rest of the reference, as for any SKU sold that way
    assert classify({"payment_link": GOSAIL_CLUB_LINK, "metadata": CLUB_META, "client_reference_id": CLUB_REF}) == (
        "gosailclub", "sc123/octocat/REF88/en")
    assert classify({"payment_link": GOSAIL_CLUB_LINK, "metadata": CLUB_META}) == ("gosailclub", "(self-serve)")
    assert classify({"payment_link": GOSAIL_CLUB_LINK, "client_reference_id": CLUB_REF}) == ("gosailclub", "octocat/en")
    assert classify({"payment_link": GOSAIL_CLUB_LINK}) == ("gosailclub", "club-starter")


def test_a_club_link_order_goes_to_jasonzhu_ai_with_its_reference_parsed(monkeypatch):
    monkeypatch.setattr(poll_stripe, "ISSUE_SECRET", "issue-secret")
    monkeypatch.setattr(poll_stripe, "RESEND_KEY", "re_test")
    monkeypatch.setattr(poll_stripe, "EMAIL_FROM", "hub@agentskillshub.top")
    monkeypatch.setattr(poll_stripe, "sync_subscriptions", lambda *a: None)
    calls = record_http(monkeypatch, {
        poll_stripe.GOSAIL_FULFILL_URL: {"ok": True, "status": "completed", "emailSent": True},
        "/issues": {"html_url": "https://github.com/o/r/issues/2"},
    })
    session = live_session(payment_link=GOSAIL_CLUB_LINK, metadata=CLUB_META, client_reference_id=CLUB_REF,
                           customer_details={"email": "member@example.com"})
    assert poll_stripe.process_session(session) == "https://github.com/o/r/issues/2"
    assert [body for url, body in calls if url == poll_stripe.GOSAIL_FULFILL_URL] == [{
        "session_id": "cs_live_a1", "email": "member@example.com", "amount_cents": 4900, "intent_id": "sc123",
        "github": "octocat", "ref_code": "REF88", "lang": "en", "posthog_distinct_id": "vis99"}]
    urls = [url for url, _ in calls]
    assert not any("issue_pro_key" in url for url in urls)  # no Hub key from this path: jasonzhu.ai provisions
    assert poll_stripe.POSTHOG_CAPTURE_URL not in urls  # jasonzhu.ai records the Club purchase itself
    assert "club_issued_and_emailed" in next(body for url, body in calls if url.endswith("/issues"))["body"]


def test_subscription_periods_and_cancellation():
    from datetime import datetime
    def stamp(sub):
        return datetime.fromisoformat(poll_stripe.subscription_expiry(sub)).timestamp()
    sub = {"status": "active", "items": {"data": [{"current_period_start": 1800000000, "current_period_end": 1802592000}]}}
    assert stamp(sub) == 1802592000 + poll_stripe.GRACE_SECONDS
    assert stamp(dict(sub, cancel_at_period_end=True)) == 1802592000
    assert stamp(dict(sub, cancel_at=1802000000)) == 1802000000
    assert stamp(dict(sub, status="past_due")) == 1800000000 + poll_stripe.GRACE_SECONDS
    assert stamp(dict(sub, status="canceled", ended_at=1801000000)) == 1801000000
    assert stamp({"status": "active", "current_period_end": 1802592000}) == 1802592000 + poll_stripe.GRACE_SECONDS


def test_missing_subscription_period_fails_closed():
    import pytest
    with pytest.raises(ValueError):
        poll_stripe.subscription_expiry({"status": "active"})


def test_stripe_pagination_includes_old_sessions(monkeypatch):
    urls = []
    def fake_http(url, headers):
        urls.append(url)
        assert headers["Authorization"] == "Bearer rk_test"
        if len(urls) == 1:
            return {"data": [{"id": "cs_old", "created": 1, "payment_status": "paid"}], "has_more": True}
        return {"data": [{"id": "cs_new", "payment_status": "paid"}], "has_more": False}
    monkeypatch.setattr(poll_stripe, "http_json", fake_http)
    assert len(poll_stripe.stripe_sessions("rk_test")) == 2
    assert "starting_after=cs_old" in urls[1]
    assert "created" not in urls[0]


def test_sync_ignores_other_products(monkeypatch):
    bodies = []
    def fake_http(url, headers, data, method):
        body = json.loads(data)
        bodies.append(body)
        return {"status": "ok", "received": len(body["p_items"]), "updated": 1}
    monkeypatch.setattr(poll_stripe, "http_json", fake_http)
    sub = {"status": "active", "current_period_end": 1802592000}
    poll_stripe.sync_subscriptions([
        {"id": "cs_ours", "mode": "subscription", "client_reference_id": "cigate--team", "subscription": sub},
        {"id": "cs_other", "mode": "subscription", "subscription": sub},
    ])
    assert [i["order_id"] for i in bodies[0]["p_items"]] == ["cs_ours"]


def test_old_ticketed_order_still_synced(monkeypatch):
    old = {"id": "cs_old", "created": 1, "client_reference_id": "pro--old"}
    synced = []
    monkeypatch.setattr(poll_stripe, "STRIPE_KEY", "test")
    monkeypatch.setattr(poll_stripe, "STRIPE_KEY_GOSAIL", "")
    monkeypatch.setattr(poll_stripe, "GH_TOKEN", "gh-token")
    monkeypatch.setattr(poll_stripe, "stripe_sessions", lambda key: [old])
    monkeypatch.setattr(poll_stripe, "existing_order_ids", lambda: {"cs_old"})
    monkeypatch.setattr(poll_stripe, "sync_subscriptions", lambda sessions: synced.extend(sessions))
    monkeypatch.setattr(poll_stripe, "process_session", lambda s: (_ for _ in ()).throw(AssertionError("old order replayed")))
    assert poll_stripe.main() == 0
    assert synced == [old]


def test_alert_failure_does_not_mark_order_done(monkeypatch):
    import pytest
    monkeypatch.setattr(poll_stripe, "issue_member_key", lambda *a: None)
    monkeypatch.setattr(poll_stripe, "sync_subscriptions", lambda *a: None)
    monkeypatch.setattr(poll_stripe, "send_alert", lambda *a: (_ for _ in ()).throw(TimeoutError()))
    monkeypatch.setattr(poll_stripe, "create_issue", lambda *a: (_ for _ in ()).throw(AssertionError("marked done")))
    with pytest.raises(TimeoutError):
        poll_stripe.process_session({"id": "cs_test", "client_reference_id": "fasttrack--repo"})


def test_discounted_standard_price_not_counted_as_early(monkeypatch):
    bodies = []
    monkeypatch.setattr(poll_stripe, "SUPABASE_URL", "https://example.test")
    monkeypatch.setattr(poll_stripe, "SUPABASE_ANON_KEY", "test")
    monkeypatch.setattr(poll_stripe, "ISSUE_SECRET", "test")
    def fake_http(url, headers, data, method):
        bodies.append(json.loads(data))
        return {"status": "already_issued"}
    monkeypatch.setattr(poll_stripe, "http_json", fake_http)
    poll_stripe.issue_member_key({"id": "cs_discount", "payment_link": "plink_1Uci7YC0OZ4h2np2hIc1ZLGo", "amount_total": 2400}, "pro", "a@example.com")
    assert bodies[0]["p_note"] == "pro-usd-49"


def test_test_mode_session_never_reaches_posthog():
    # Unit-test fixtures and Stripe test-mode sessions carry no livemode=True, so they are never revenue.
    assert poll_stripe.send_posthog_purchase({"id": "cs_test", "client_reference_id": "fasttrack--repo"}, "fasttrack") is False
    assert poll_stripe.send_posthog_purchase({"id": "cs_test_a1", "livemode": False}, "pro") is False


def test_live_purchase_reported_once_after_the_order_is_recorded(monkeypatch):
    monkeypatch.setattr(poll_stripe, "RESEND_KEY", "re_test")
    monkeypatch.setattr(poll_stripe, "EMAIL_FROM", "hub@agentskillshub.top")
    monkeypatch.setattr(poll_stripe, "sync_subscriptions", lambda *a: None)
    calls = record_http(monkeypatch, {"/issues": {"html_url": "https://github.com/o/r/issues/1"}})
    poll_stripe.process_session(live_session())
    urls = [u for u, _ in calls]
    captures = [i for i, u in enumerate(urls) if u == poll_stripe.POSTHOG_CAPTURE_URL]
    issue = next(i for i, u in enumerate(urls) if u.endswith("/issues"))
    assert len(captures) == 1 and captures[0] > issue
    props = calls[captures[0]][1]["properties"]
    assert props["$insert_id"] == "cs_live_a1" and props["revenue"] == 49.0
    # Sent from a GitHub runner, so a GeoIP lookup would place the buyer at the runner.
    assert props["$geoip_disable"] is True


def test_failed_alert_sends_no_purchase_event(monkeypatch):
    # No issue yet means the next run retries this order; reporting it now would count it twice.
    calls = record_http(monkeypatch)
    monkeypatch.setattr(poll_stripe, "sync_subscriptions", lambda *a: None)
    monkeypatch.setattr(poll_stripe, "send_alert", lambda *a: (_ for _ in ()).throw(TimeoutError()))
    with pytest.raises(TimeoutError):
        poll_stripe.process_session(live_session())
    assert poll_stripe.POSTHOG_CAPTURE_URL not in [u for u, _ in calls]


def test_an_order_inside_the_webhook_window_is_left_to_the_webhook():
    # The Stripe webhook fulfils within seconds; acting at the same time, both could record one order.
    now = 1_800_000_000
    newest = now - poll_stripe.WEBHOOK_WINDOW_SECONDS
    fresh = {"id": "cs_live_new", "created": now - 60}
    ripe = {"id": "cs_live_old", "created": now - 900}
    done = {"id": "cs_live_done", "created": now - 900}
    old = {"id": "cs_live_ancient", "created": now - 10 * 86400}
    cutoff = now - poll_stripe.LOOKBACK_SECONDS
    assert poll_stripe.pending_orders([fresh, ripe, done, old], {"cs_live_done"}, cutoff, newest) == [ripe]


def test_the_poll_and_the_webhook_agree_on_the_window():
    fn = POLL_PATH.parents[2] / "supabase" / "functions" / "stripe-fulfill" / "fulfil.ts"
    assert f"WEBHOOK_WINDOW_SECONDS = {poll_stripe.WEBHOOK_WINDOW_SECONDS};" in fn.read_text()


def test_the_poll_and_the_webhook_know_the_same_links():
    ts = (POLL_PATH.parents[2] / "supabase" / "functions" / "stripe-fulfill" / "fulfil.ts").read_text()
    assert dict(re.findall(r'"(plink_\w+)": "(\w+)"', ts)) == poll_stripe.PAYMENT_LINK_SKUS
    early = re.search(r"EARLY_BIRD_LINKS\b.*?\]\)", ts, re.S).group(0)
    assert set(re.findall(r'"(plink_\w+)"', early)) == poll_stripe.EARLY_BIRD_LINKS
    assert {poll_stripe.PAYMENT_LINK_SKUS[link] for link in poll_stripe.EARLY_BIRD_LINKS} == {"pro"}


def test_orders_go_to_private_repo_and_missing_token_stops_the_run(monkeypatch):
    import pytest
    assert poll_stripe.GH_REPO == "zhuyansen/ash-orders"
    monkeypatch.setattr(poll_stripe, "STRIPE_KEY", "test")
    monkeypatch.setattr(poll_stripe, "STRIPE_KEY_GOSAIL", "")
    monkeypatch.setattr(poll_stripe, "GH_TOKEN", "")
    monkeypatch.setattr(poll_stripe, "stripe_sessions", lambda key: [{"id": "cs_x", "created": 1, "client_reference_id": "pro--x"}])
    monkeypatch.setattr(poll_stripe, "sync_subscriptions", lambda sessions: None)
    monkeypatch.setattr(poll_stripe, "write_summary", lambda sessions: {})
    monkeypatch.setattr(poll_stripe, "existing_order_ids", lambda: (_ for _ in ()).throw(AssertionError("read orders without token")))
    with pytest.raises(RuntimeError, match="ORDERS_GH_TOKEN"):
        poll_stripe.main()


def two_accounts():
    """What each Stripe account lists: on BRICKAI a renewing early-bird subscription sold long ago and a late
    payment on an old link; on GoSailGlobal a new early-bird order and another product's checkout."""
    now = int(time.time())
    sub = {"status": "active", "current_period_end": now + 30 * 86400}
    brickai = [
        {"id": "cs_live_brickai_sub", "created": now - 200 * 86400, "payment_status": "paid", "mode": "subscription",
         "payment_link": "plink_1UchmqC0OZ4h2np2kGFSR5Qr", "client_reference_id": "pro--web", "amount_total": 2900,
         "subscription": sub},
        {"id": "cs_live_brickai_new", "created": now - 3600, "payment_status": "paid",
         "payment_link": "plink_1UgzRAC0OZ4h2np2aID8YJyu", "client_reference_id": "fasttrack--o--r", "amount_total": 1900},
    ]
    gosail = [
        {"id": "cs_live_gosail_new", "created": now - 3600, "payment_status": "paid", "mode": "subscription",
         "payment_link": "plink_1UkLDlKxN1pR2MRjgk5gb96J", "metadata": {"source": "agentskillshub", "sku": "pro"},
         "client_reference_id": "pro--web", "amount_total": 2900, "subscription": sub},
        {"id": "cs_live_other_product", "created": now - 3600, "payment_status": "paid", "payment_link": "plink_someone_else"},
    ]
    return brickai, gosail


def run_against(monkeypatch, tmp_path, brickai, gosail):
    """Stub http_json for a run with both keys set. Stripe answers each key with its account's sessions, or
    raises the exception given for it; everything else answers as on a quiet day. Returns the calls made."""
    for name, value in {"STRIPE_KEY": "rk_brickai", "STRIPE_KEY_GOSAIL": "rk_gosail", "GH_TOKEN": "gh-token",
                        "RESEND_KEY": "re_test", "EMAIL_FROM": "hub@agentskillshub.top", "EARLY_BIRD_SOLD": 0,
                        "SUMMARY_OUT": str(tmp_path / "summary.json")}.items():
        monkeypatch.setattr(poll_stripe, name, value)
    listed = {"Bearer rk_brickai": brickai, "Bearer rk_gosail": gosail}
    calls = []
    def fake_http(url, headers, data=None, method="GET"):
        body = json.loads(data.decode()) if data else None
        calls.append((url, headers.get("Authorization"), body))
        if url.startswith("https://api.stripe.com/"):
            if isinstance(listed[headers["Authorization"]], Exception):
                raise listed[headers["Authorization"]]
            return {"data": listed[headers["Authorization"]], "has_more": False}
        if url.endswith("/rpc/sync_member_key_expiry"):
            return {"status": "ok", "received": len(body["p_items"]), "updated": 0}
        if url.endswith("/issues"):
            return {"html_url": "https://github.com/zhuyansen/ash-orders/issues/1"}
        return [] if "/issues?" in url else {}  # no order recorded yet
    monkeypatch.setattr(poll_stripe, "http_json", fake_http)
    return calls


def stripe_keys_used(calls):
    return [auth for url, auth, _ in calls if url.startswith("https://api.stripe.com/")]


def synced_orders(calls):
    """The order ids of main()'s subscription sync (the first one; process_session syncs its order again)."""
    return [item["order_id"] for item in next(body["p_items"] for url, _, body in calls if url.endswith("/sync_member_key_expiry"))]


def recorded_orders(calls):
    return [re.search(r"\*\*Session\*\*: `(cs_\w+)`", body["body"]).group(1) for url, _, body in calls if url.endswith("/issues")]


def test_both_accounts_are_read_and_their_orders_and_subscriptions_handled(monkeypatch, tmp_path):
    calls = run_against(monkeypatch, tmp_path, *two_accounts())
    assert poll_stripe.main() == 0
    assert stripe_keys_used(calls) == ["Bearer rk_brickai", "Bearer rk_gosail"]
    assert synced_orders(calls) == ["cs_live_brickai_sub", "cs_live_gosail_new"]
    assert recorded_orders(calls) == ["cs_live_brickai_new", "cs_live_gosail_new"]
    assert poll_stripe.EARLY_BIRD_SOLD == 2  # one early-bird order on each account
    alerts = [body["html"] for url, _, body in calls if "api.resend.com" in url]
    assert len(alerts) == 2 and all("美元早鸟已售：2/100" in html for html in alerts)


@pytest.mark.parametrize("down, synced, recorded", [
    ("BRICKAI", ["cs_live_gosail_new"], ["cs_live_gosail_new"]),
    ("GoSailGlobal", ["cs_live_brickai_sub"], ["cs_live_brickai_new"]),
])
def test_one_account_failing_still_handles_the_other_then_fails_the_run(monkeypatch, tmp_path, down, synced, recorded):
    brickai, gosail = two_accounts()
    outage = urllib.error.HTTPError("https://api.stripe.com/v1/checkout/sessions", 401, "Unauthorized", {}, None)
    calls = run_against(monkeypatch, tmp_path, outage if down == "BRICKAI" else brickai, outage if down == "GoSailGlobal" else gosail)
    with pytest.raises(RuntimeError, match=f"^Stripe API failed for {down}$") as failure:
        poll_stripe.main()
    assert failure.value.__cause__ is outage
    assert stripe_keys_used(calls) == ["Bearer rk_brickai", "Bearer rk_gosail"]
    assert synced_orders(calls) == synced
    assert recorded_orders(calls) == recorded


def test_without_the_gosailglobal_key_only_brickai_is_read(monkeypatch, tmp_path):
    calls = run_against(monkeypatch, tmp_path, *two_accounts())
    monkeypatch.setattr(poll_stripe, "STRIPE_KEY_GOSAIL", "")
    assert poll_stripe.main() == 0
    assert stripe_keys_used(calls) == ["Bearer rk_brickai"]
    assert recorded_orders(calls) == ["cs_live_brickai_new"]


def test_the_summary_adds_up_both_accounts(monkeypatch, tmp_path):
    calls = run_against(monkeypatch, tmp_path, *two_accounts())
    monkeypatch.setattr(sys, "argv", ["poll_stripe.py", "--summary-only"])
    assert poll_stripe.main() == 0
    summary = json.loads((tmp_path / "summary.json").read_text())
    assert (summary["total_orders"], summary["early_bird_sold"]) == (3, 2)
    assert {sku: row["orders_all"] for sku, row in summary["by_sku"].items()} == {"pro": 2, "fasttrack": 1}
    assert stripe_keys_used(calls) == ["Bearer rk_brickai", "Bearer rk_gosail"]
    assert len(calls) == 2  # Stripe only: no order or subscription touched


def test_no_summary_short_of_an_account(monkeypatch, tmp_path):
    # analytics_digest would report it as all the revenue; the step fails instead, as a Stripe error always made it.
    brickai, _ = two_accounts()
    run_against(monkeypatch, tmp_path, brickai, TimeoutError("timed out"))
    monkeypatch.setattr(sys, "argv", ["poll_stripe.py", "--summary-only"])
    with pytest.raises(RuntimeError, match="GoSailGlobal"):
        poll_stripe.main()
    assert not (tmp_path / "summary.json").exists()
