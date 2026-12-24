"""Hidden tests (never in the sandbox): the CSV import and the sales report. Public API only."""
import unittest
from datetime import date
from decimal import Decimal

from ledger import ShopLedger, ValidationError, import_orders_csv, render_sales_report, sales_report

HEADER = "order_ref,customer_id,name,email,sku,qty,price,date,code\n"


def csv_text(*rows):
    return HEADER + "".join(row + "\n" for row in rows)


def new_shop():
    shop = ShopLedger(today=date(2026, 3, 31))
    shop.add_customer("C001", "Ada Lovelace", "ada@example.com")
    shop.restock("TEA-101", 50)
    shop.restock("MUG-20", 10)
    return shop


class Import(unittest.TestCase):
    def test_padded_sku_cells_are_trimmed(self):
        shop = new_shop()
        summary = import_orders_csv(shop, csv_text("W-7,C001,Ada Lovelace,ada@example.com, TEA-101 ,2,12.50,2026-03-02,"))
        order = shop.order(summary["imported"][0])
        self.assertEqual([(item.sku, item.qty) for item in order.lines], [("TEA-101", 2)])
        self.assertEqual(shop.stock_level("TEA-101"), 48)

    def test_a_bad_row_fails_its_whole_order(self):
        shop = new_shop()
        summary = import_orders_csv(shop, csv_text(
            "W-1,C001,Ada Lovelace,ada@example.com,TEA-101,2,12.50,2026-03-02,",
            "W-2,C001,Ada Lovelace,ada@example.com,TEA-101,1,12.50,2026-03-03,",
            "W-1,C001,Ada Lovelace,ada@example.com,MUG-20,abc,6.00,2026-03-02,"))
        self.assertEqual(list(summary["failed"]), ["W-1"])
        self.assertTrue(summary["failed"]["W-1"].startswith("line 4: "), summary["failed"]["W-1"])
        self.assertEqual(len(summary["imported"]), 1)
        self.assertEqual((shop.stock_level("TEA-101"), shop.stock_level("MUG-20")), (49, 10))

    def test_orders_are_booked_in_first_row_order_and_only_once(self):
        text = csv_text("W-9,C009,Zed Shaw,zed@example.com,TEA-101,1,12.50,2026-03-05,",
                        "W-3,C005,Eve Ng,eve@example.com,TEA-101,1,12.50,2026-03-01,WELCOME5",
                        "W-9,C009,Zed Shaw,zed@example.com,MUG-20,1,6.00,2026-03-05,")
        shop = new_shop()
        summary = import_orders_csv(shop, text)
        self.assertEqual(summary["customers_created"], ["C009", "C005"])
        self.assertEqual([(shop.order(i).customer_id, len(shop.order(i).lines)) for i in summary["imported"]],
                         [("C009", 2), ("C005", 1)])
        self.assertEqual(shop.order(summary["imported"][1]).discount_label, "WELCOME5")
        again = import_orders_csv(shop, text)
        self.assertEqual((again["imported"], again["skipped"]), ([], ["W-9", "W-3"]))

    def test_stop_on_error_books_nothing_after_a_bad_row(self):
        text = csv_text("W-1,C001,Ada Lovelace,ada@example.com,TEA-101,2,12.50,2026-03-02,",
                        "W-2,C001,Ada Lovelace,ada@example.com,TEA-101,0,12.50,2026-03-02,",
                        "W-3,C001,Ada Lovelace,ada@example.com,TEA-101,1,12.50,2026-03-02,")
        shop = new_shop()
        summary = import_orders_csv(shop, text, stop_on_error=True)
        self.assertEqual((summary["imported"], list(summary["failed"])), ([], ["W-2"]))
        self.assertEqual(shop.stock_level("TEA-101"), 50)
        self.assertEqual(len(import_orders_csv(new_shop(), text)["imported"]), 2)

    def test_missing_columns_raise_validation_error(self):
        with self.assertRaises(ValidationError):
            import_orders_csv(new_shop(), "order_ref,sku\nW-1,TEA-101\n")


def report_shop():
    shop = ShopLedger(today=date(2026, 4, 15))
    for cid, name in (("C003", "Edsger Dijkstra"), ("C001", "Ada Lovelace"), ("C002", "Grace Hopper")):
        shop.add_customer(cid, name, f"{cid.lower()}@example.com")
    for sku in ("TEA-101", "MUG-20", "POT-70"):
        shop.restock(sku, 100)
    basket = [{"sku": "TEA-101", "qty": 4, "price": "12.50"}, {"sku": "MUG-20", "qty": 4, "price": "6.00"}]
    shop.place_order("C003", basket, when=date(2026, 3, 2))                    # 87.63, open: overdue
    paid = shop.place_order("C001", basket, when=date(2026, 3, 3))             # 87.63, paid
    shop.record_payment(paid.id, paid.total)
    shop.place_order("C002", [{"sku": "POT-70", "qty": 30, "price": "40.00"}], when=date(2026, 3, 20))
    gone = shop.place_order("C002", [{"sku": "MUG-20", "qty": 4, "price": "6.00"}], when=date(2026, 3, 16))
    shop.cancel_order(gone.id)
    shop.place_order("C001", [{"sku": "TEA-101", "qty": 1, "price": "12.50"}], when=date(2026, 2, 27))
    return shop


class Report(unittest.TestCase):
    def test_ties_are_listed_by_id(self):
        report = sales_report(report_shop(), 2026, 3)
        self.assertEqual(report["customers"], [("C002", Decimal("1234.05")), ("C001", Decimal("87.63")),
                                               ("C003", Decimal("87.63"))])
        self.assertEqual(report["skus"], [("POT-70", 30), ("MUG-20", 8), ("TEA-101", 8)])
        self.assertEqual(report["overdue"], [1])

    def test_report_text(self):
        self.assertEqual(render_sales_report(sales_report(report_shop(), 2026, 3)), "\n".join([
            "Sales report 2026-03",
            "================================",
            "Orders                         3",
            "Revenue                 1,409.31",
            "Discounts                  60.00",
            "Sales tax                 107.41",
            "",
            "Top customers",
            "  C002                  1,234.05",
            "  C001                     87.63",
            "  C003                     87.63",
            "",
            "Units by SKU",
            "  POT-70                      30",
            "  MUG-20                       8",
            "  TEA-101                      8",
            "",
            "Overdue: #1",
        ]) + "\n")


if __name__ == "__main__":
    unittest.main()
