import unittest
from datetime import date

from ledger import ShopLedger, import_orders_csv

CSV = """order_ref,customer_id,name,email,sku,qty,price,date
W-1,C001,Ada Lovelace,ada@example.com,TEA-101,2,12.50,2026-03-02
W-1,C001,Ada Lovelace,ada@example.com,MUG-20,1,6.00,2026-03-02
W-2,C002,Grace Hopper,grace@example.com,TEA-101,1,12.50,2026-03-03
"""


def new_shop():
    shop = ShopLedger(today=date(2026, 3, 31))
    shop.add_customer("C001", "Ada Lovelace", "ada@example.com")
    shop.restock("TEA-101", 20)
    shop.restock("MUG-20", 5)
    return shop


class ImportTest(unittest.TestCase):
    def test_books_each_order(self):
        shop = new_shop()
        summary = import_orders_csv(shop, CSV)
        self.assertEqual(len(summary["imported"]), 2)
        self.assertEqual(shop.stock_level("TEA-101"), 17)
        self.assertEqual(len(shop.order(summary["imported"][0]).lines), 2)

    def test_creates_unknown_customers(self):
        shop = new_shop()
        summary = import_orders_csv(shop, CSV)
        self.assertEqual(summary["customers_created"], ["C002"])
        self.assertEqual(shop.customer("C002").name, "Grace Hopper")

    def test_a_bad_row_fails_its_order(self):
        shop = new_shop()
        summary = import_orders_csv(shop, CSV.replace("MUG-20,1,", "MUG-20,0,"))
        self.assertIn("W-1", summary["failed"])
        self.assertEqual(len(summary["imported"]), 1)

    def test_missing_column(self):
        with self.assertRaises(ValueError):
            import_orders_csv(new_shop(), "order_ref,sku\nW-1,TEA-101\n")


if __name__ == "__main__":
    unittest.main()
