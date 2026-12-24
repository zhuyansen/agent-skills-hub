"""The visible test suite, file by file: what make_fixture.py writes to in/input/tests/.

The agent may run it (cd ~/work/input && python3 -m unittest discover). It covers the main paths and
leaves out, on purpose, the behaviours the hidden suite pins (truth.json "behaviours").
"""

VISIBLE = {
    "tests/__init__.py": r'''''',
    "tests/test_importer.py": r'''import unittest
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
''',
    "tests/test_money.py": r'''import unittest
from decimal import Decimal

from ledger import to_money


class ToMoneyTest(unittest.TestCase):
    def test_string_gets_two_places(self):
        self.assertEqual(to_money("12.5"), Decimal("12.50"))

    def test_int_and_decimal(self):
        self.assertEqual(to_money(3), Decimal("3.00"))
        self.assertEqual(to_money(Decimal("7.1")), Decimal("7.10"))

    def test_spaces_around_a_string_are_ignored(self):
        self.assertEqual(to_money(" 4.20 "), Decimal("4.20"))

    def test_not_a_number(self):
        with self.assertRaises(ValueError):
            to_money("twelve")


if __name__ == "__main__":
    unittest.main()
''',
    "tests/test_pricing.py": r'''import unittest
from decimal import Decimal

from ledger import quote


def line(sku, qty, price):
    return {"sku": sku, "qty": qty, "price": price}


BASKET = [line("TEA-101", 2, "12.50"), line("MUG-20", 1, "5.00")]   # 30.00


class QuoteTest(unittest.TestCase):
    def test_subtotal_adds_up_the_lines(self):
        q = quote(BASKET)
        self.assertEqual(q.subtotal, Decimal("30.00"))
        self.assertEqual(len(q.lines), 2)

    def test_small_basket_pays_shipping(self):
        self.assertEqual(quote(BASKET).shipping, Decimal("6.95"))

    def test_big_basket_ships_free(self):
        self.assertEqual(quote([line("TEA-101", 8, "15.00")]).shipping, Decimal("0.00"))   # 120.00

    def test_tax_and_total(self):
        q = quote(BASKET)   # (30.00 + 6.95) * 8.25% = 3.048375
        self.assertEqual(q.tax, Decimal("3.05"))
        self.assertEqual(q.total, Decimal("40.00"))

    def test_discount_code(self):
        q = quote([line("TEA-101", 10, "20.00")], discount_code="SPRING10")   # 200.00
        self.assertEqual(q.discount, Decimal("20.00"))
        self.assertIn("SPRING10", q.discount_label)

    def test_bulk_discount_on_a_big_basket(self):
        self.assertEqual(quote([line("TEA-101", 40, "15.00")]).discount, Decimal("30.00"))   # 600.00

    def test_no_bulk_discount_on_a_small_basket(self):
        self.assertEqual(quote([line("TEA-101", 10, "10.00")]).discount, Decimal("0.00"))   # 100.00

    def test_member_discount(self):
        self.assertEqual(quote([line("TEA-101", 10, "20.00")], member=True).discount, Decimal("20.00"))

    def test_unknown_code(self):
        with self.assertRaises(ValueError):
            quote([line("TEA-101", 1, "5.00")], discount_code="NOPE")

    def test_bad_sku(self):
        with self.assertRaises(ValueError):
            quote([line("tea101", 1, "5.00")])

    def test_bad_quantity(self):
        with self.assertRaises(ValueError):
            quote([line("TEA-101", 0, "5.00")])

    def test_bad_price(self):
        with self.assertRaises(ValueError):
            quote([line("TEA-101", 1, "-1.00")])

    def test_empty_basket(self):
        with self.assertRaises(ValueError):
            quote([])


if __name__ == "__main__":
    unittest.main()
''',
    "tests/test_reports.py": r'''import unittest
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
''',
    "tests/test_shop.py": r'''import unittest
from datetime import date, timedelta
from decimal import Decimal

from ledger import LedgerError, ShopLedger, quote

TODAY = date(2026, 3, 31)


def tea(qty, price="12.50", sku="TEA-101"):
    return {"sku": sku, "qty": qty, "price": price}


def new_shop():
    shop = ShopLedger(today=TODAY)
    shop.add_customer("C001", "Ada Lovelace", "ada@example.com")
    shop.restock("TEA-101", 50)
    shop.restock("MUG-20", 10)
    return shop


class CustomerTest(unittest.TestCase):
    def test_add_and_look_up(self):
        self.assertEqual(new_shop().customer("C001").name, "Ada Lovelace")

    def test_duplicate_id(self):
        with self.assertRaises(ValueError):
            new_shop().add_customer("C001", "Someone Else", "else@example.com")

    def test_bad_email(self):
        with self.assertRaises(ValueError):
            new_shop().add_customer("C002", "Bob", "not-an-email")

    def test_unknown_customer(self):
        with self.assertRaises(KeyError):
            new_shop().customer("C999")


class StockTest(unittest.TestCase):
    def test_restock_adds_up(self):
        shop = new_shop()
        shop.restock("TEA-101", 5)
        self.assertEqual(shop.stock_level("TEA-101"), 55)

    def test_restock_needs_a_positive_quantity(self):
        with self.assertRaises(ValueError):
            new_shop().restock("TEA-101", 0)


class OrderTest(unittest.TestCase):
    def test_order_takes_stock(self):
        shop = new_shop()
        shop.place_order("C001", [tea(3), tea(2, "6.00", "MUG-20")])
        self.assertEqual((shop.stock_level("TEA-101"), shop.stock_level("MUG-20")), (47, 8))

    def test_order_is_priced_like_a_quote(self):
        order = new_shop().place_order("C001", [tea(3)])
        self.assertEqual(order.total, quote([tea(3)]).total)
        self.assertEqual(order.status, "open")

    def test_ids_and_invoice_numbers(self):
        shop = new_shop()
        first = shop.place_order("C001", [tea(1)])
        second = shop.place_order("C001", [tea(1)])
        self.assertEqual((first.id, second.id), (1, 2))
        self.assertTrue(first.invoice_no.startswith("INV-"))
        self.assertNotEqual(first.invoice_no, second.invoice_no)

    def test_not_enough_stock(self):
        with self.assertRaises(LedgerError):
            new_shop().place_order("C001", [tea(51)])

    def test_orders_for_one_customer(self):
        shop = new_shop()
        shop.add_customer("C002", "Grace Hopper", "grace@example.com")
        mine = shop.place_order("C001", [tea(1)])
        shop.place_order("C002", [tea(1)])
        self.assertEqual([o.id for o in shop.orders_for("C001")], [mine.id])

    def test_cancel_puts_the_stock_back(self):
        shop = new_shop()
        order = shop.place_order("C001", [tea(4)])
        shop.cancel_order(order.id)
        self.assertEqual(shop.stock_level("TEA-101"), 50)
        self.assertEqual(shop.order(order.id).status, "cancelled")


class PaymentTest(unittest.TestCase):
    def test_part_payment(self):
        shop = new_shop()
        order = shop.place_order("C001", [tea(4)])
        payment = shop.record_payment(order.id, "20.00")
        self.assertEqual((payment.amount, payment.received), (Decimal("20.00"), TODAY))
        self.assertEqual(order.balance, order.total - Decimal("20.00"))
        self.assertEqual(order.status, "open")

    def test_full_payment_closes_the_order(self):
        shop = new_shop()
        order = shop.place_order("C001", [tea(4)])
        shop.record_payment(order.id, order.total)
        self.assertEqual(order.status, "paid")
        self.assertEqual(shop.outstanding(), [])

    def test_cannot_pay_more_than_is_owed(self):
        shop = new_shop()
        order = shop.place_order("C001", [tea(4)])
        with self.assertRaises(ValueError):
            shop.record_payment(order.id, order.total + 1)

    def test_cannot_cancel_a_paid_order(self):
        shop = new_shop()
        order = shop.place_order("C001", [tea(4)])
        shop.record_payment(order.id, order.total)
        with self.assertRaises(LedgerError):
            shop.cancel_order(order.id)

    def test_overdue_orders_get_a_reminder(self):
        shop = new_shop()
        old = shop.place_order("C001", [tea(2)], when=TODAY - timedelta(days=45))
        new = shop.place_order("C001", [tea(2)], when=TODAY - timedelta(days=3))
        self.assertTrue(shop.is_overdue(old.id))
        self.assertFalse(shop.is_overdue(new.id))
        text = shop.payment_reminder(old.id)
        self.assertIn(old.invoice_no, text)
        self.assertIn(str(old.balance), text)
        self.assertIsNone(shop.payment_reminder(new.id))


class DocumentTest(unittest.TestCase):
    def test_invoice_has_the_essentials(self):
        shop = new_shop()
        order = shop.place_order("C001", [tea(3)])
        text = shop.render_invoice(order.id)
        for part in (order.invoice_no, "Ada Lovelace", "TEA-101", str(order.total)):
            self.assertIn(part, text)

    def test_csv_export_has_a_row_per_order(self):
        shop = new_shop()
        shop.place_order("C001", [tea(1)])
        shop.place_order("C001", [tea(2)])
        rows = shop.export_orders_csv().strip().splitlines()
        self.assertEqual(len(rows), 3)
        self.assertTrue(rows[0].startswith("order_id,"))

    def test_audit_log_records_the_order(self):
        shop = new_shop()
        order = shop.place_order("C001", [tea(1)])
        self.assertTrue(any(f"order {order.id} placed" in entry for entry in shop.audit_log()))


if __name__ == "__main__":
    unittest.main()
''',
}
