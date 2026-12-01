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


if __name__ == "__main__":
    unittest.main()
