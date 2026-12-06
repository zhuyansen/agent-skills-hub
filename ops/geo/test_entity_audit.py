"""Offline tests for entity_audit.py: python3 -m unittest ops/geo/test_entity_audit.py

Layers B (GoAnyAPI Google results) and C (Perplexity and a no-web model through AIsa) were retired on
2026-12-01: every call failed while the report said COMPLETED. Full mode must not call them or score them.
"""
import sys
import unittest
from pathlib import Path

GEO = Path(__file__).resolve().parent
sys.path.insert(0, str(GEO))
import entity_audit  # noqa: E402

NODES = [{"node": "1_Entity_Home_Connected_Graph", "status": "VERIFIED"},
         {"node": "7_Fact_Consistency", "status": "VERIFIED"}]


class RetiredLayersTests(unittest.TestCase):
    def test_full_mode_says_b_and_c_are_retired(self):
        r = entity_audit.build_report("full", NODES, "2026-12-01T00:00:00Z")
        self.assertEqual(r["layers_B_C"]["status"], "RETIRED_2026-12-01")
        self.assertIn("Layer B、C 已停用（2026-12-01）：接口一直失败，读数不可信；代价是没有不联网模型的读数了", r["layers_B_C"]["note"])
        self.assertNotIn("layer_B_google_us_serp", r)
        self.assertNotIn("layer_C_forrester_split", r)

    def test_statuses_are_layer_a_only(self):
        for mode in ("molecule", "full"):
            r = entity_audit.build_report(mode, NODES, "t")
            self.assertIn("Audited 2 live molecule nodes", r["verified_receipt"])
            self.assertNotIn("layer_B", r["verified_receipt"])
        self.assertNotIn("layers_B_C", entity_audit.build_report("molecule", NODES, "t"))

    def test_the_probes_and_their_endpoints_are_gone(self):
        for name in ("run_serp_probes", "run_forrester_split_probe", "http_post_json"):
            self.assertFalse(hasattr(entity_audit, name), name)
        src = (GEO / "entity_audit.py").read_text(encoding="utf-8")
        for endpoint in ("goanyapi.com", "GOANYAPI_API_KEY", "AISA_API_KEY", "perplexity/sonar", "chat/completions"):
            self.assertNotIn(endpoint, src, endpoint)


def wikidata_answers(by_qid):
    """A stand-in for http_get: by_qid maps a QID to (http status, body)."""
    def get(url, *args, **kwargs):
        qid = url.split("ids=")[1].split("&")[0]
        code, body = by_qid[qid]
        return code, {}, body
    return get


GONE = lambda qid: (200, '{"entities":{"%s":{"id":"%s","missing":""}},"success":1}' % (qid, qid))  # noqa: E731
ALIVE = lambda qid: (200, '{"entities":{"%s":{"id":"%s","labels":{"en":{"value":"Agent Skills Hub"}},"claims":{"P31":[]}}}}' % (qid, qid))  # noqa: E731


class WikidataNodeTests(unittest.TestCase):
    """Node 2. Wikidata deleted both items on 2026-12-05; a missing item is the expected answer."""

    def setUp(self):
        self._get = entity_audit.http_get
        self.addCleanup(lambda: setattr(entity_audit, "http_get", self._get))

    def run_with(self, by_qid):
        entity_audit.http_get = wikidata_answers(by_qid)
        return entity_audit.audit_wikidata()

    def test_both_items_deleted_is_retired_not_degraded(self):
        r = self.run_with({"Q141986406": GONE("Q141986406"), "Q141735092": GONE("Q141735092")})
        self.assertEqual(r["status"], "RETIRED_2026-12-05")
        self.assertEqual({i["status"] for i in r["items"].values()}, {"DELETED"})
        self.assertIn("不算故障", r["note"])

    def test_an_item_that_answers_again_asks_for_a_review(self):
        r = self.run_with({"Q141986406": ALIVE("Q141986406"), "Q141735092": GONE("Q141735092")})
        self.assertEqual(r["status"], "REVIEW_ITEM_BACK")
        self.assertEqual(r["items"]["organization"]["label_en"], "Agent Skills Hub")

    def test_when_wikidata_cannot_be_asked_it_says_unknown(self):
        for bad in ((503, "upstream error"), (-1, "timed out"), (200, "<html>not json</html>"), (200, '{"entities":{}}')):
            r = self.run_with({"Q141986406": bad, "Q141735092": GONE("Q141735092")})
            self.assertEqual(r["status"], "UNKNOWN", bad)
            self.assertEqual(r["items"]["organization"]["status"], "UNKNOWN", bad)


if __name__ == "__main__":
    unittest.main()
