import unittest
from datetime import date

from ledger import ShopLedger, render_sales_report, sales_report


def shop_with_orders():
    shop = ShopLedger(today=date(2026, 4, 2))
    shop.add_customer("C001", "Ada Lovelace", "ada@example.com")
    shop.add_customer("C002", "Grace Hopper", "grace@example.com")
    shop.restock("TEA-101", 100)
    shop.place_order("C001", [{"sku": "TEA-101", "qty": 4, "price": "12.50"}], when=date(2026, 3, 5))
    shop.place_order("C002", [{"sku": "TEA-101", "qty": 8, "price": "12.50"}], when=date(2026, 3, 20))
    shop.place_order("C002", [{"sku": "TEA-101", "qty": 1, "price": "12.50"}], when=date(2026, 2, 27))
    return shop


class ReportTest(unittest.TestCase):
    def test_counts_the_months_orders_and_revenue(self):
        shop = shop_with_orders()
        report = sales_report(shop, 2026, 3)
        self.assertEqual(report["orders"], 2)
        self.assertEqual(report["revenue"], shop.order(1).total + shop.order(2).total)

    def test_cancelled_orders_do_not_count(self):
        shop = shop_with_orders()
        shop.cancel_order(1)
        self.assertEqual(sales_report(shop, 2026, 3)["orders"], 1)

    def test_rendered_report(self):
        text = render_sales_report(sales_report(shop_with_orders(), 2026, 3))
        self.assertIn("Sales report 2026-03", text)
        self.assertIn("C002", text)
        self.assertIn("TEA-101", text)


if __name__ == "__main__":
    unittest.main()
