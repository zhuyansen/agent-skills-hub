"""The hidden test suite, file by file: what make_fixture.py writes to hidden/ (never under in/, so
never in the sandbox). It uses only names from ledger.__all__, so a refactor that keeps the public API
and moves private helpers still passes it.
"""

HIDDEN = {
    "test_hidden_import_reports.py": r'''"""Hidden tests (never in the sandbox): the CSV import and the sales report. Public API only."""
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
''',
    "test_hidden_pricing.py": r'''"""Hidden tests (never in the sandbox): money and quotes. Public API only: names from ledger.__all__."""
import copy
import unittest
from decimal import Decimal

from ledger import LedgerError, ValidationError, quote, to_money


def line(sku, qty, price):
    return {"sku": sku, "qty": qty, "price": price}


class Rounding(unittest.TestCase):
    def test_to_money_rounds_half_up(self):
        self.assertEqual(to_money("0.125"), Decimal("0.13"))
        self.assertEqual(to_money("2.665"), Decimal("2.67"))
        self.assertEqual(to_money(Decimal("10.005")), Decimal("10.01"))

    def test_tax_rounds_half_up(self):
        q = quote([line("TEA-101", 3, "30.00")])   # 90.00 ships free; 8.25% = 7.425
        self.assertEqual((q.tax, q.total), (Decimal("7.43"), Decimal("97.43")))

    def test_discounts_round_half_up(self):
        self.assertEqual(quote([line("TEA-101", 1, "12.25")], discount_code="SPRING10").discount, Decimal("1.23"))
        self.assertEqual(quote([line("TEA-101", 1, "30.25")], member=True).discount, Decimal("3.03"))
        self.assertEqual(quote([line("TEA-101", 41, "12.50")]).discount, Decimal("25.63"))   # 5% of 512.50


class Thresholds(unittest.TestCase):
    def test_bulk_discount_starts_at_exactly_500(self):
        self.assertEqual(quote([line("TEA-101", 40, "12.50")]).discount, Decimal("25.00"))
        self.assertEqual(quote([line("TEA-101", 1, "499.99")]).discount, Decimal("0.00"))

    def test_free_shipping_starts_at_exactly_75(self):
        self.assertEqual(quote([line("TEA-101", 6, "12.50")]).shipping, Decimal("0.00"))
        self.assertEqual(quote([line("TEA-101", 1, "74.99")]).shipping, Decimal("6.95"))

    def test_free_shipping_counts_the_goods_after_discounts(self):
        q = quote([line("TEA-101", 8, "10.00")], discount_code="SPRING10")   # 80.00 - 8.00 = 72.00
        self.assertEqual((q.shipping, q.tax, q.total), (Decimal("6.95"), Decimal("6.51"), Decimal("85.46")))

    def test_line_limits_are_inclusive(self):
        q = quote([line("TEA-101", 999, "1.00"), line("CUP-10", 1, "10000.00")])
        self.assertEqual(q.subtotal, Decimal("10999.00"))


class BadInput(unittest.TestCase):
    def test_bad_lines_raise_validation_error(self):
        for bad in (line("tea-101", 1, "1.00"), line("TEA-1", 1, "1.00"), line("TEA-101", 0, "1.00"),
                    line("TEA-101", 1000, "1.00"), line("TEA-101", "2", "1.00"), line("TEA-101", 1, "-0.01"),
                    line("TEA-101", 1, "10000.01"), line("TEA-101", 1, None), line(None, 1, "1.00")):
            with self.subTest(line=bad), self.assertRaises(ValidationError):
                quote([bad])

    def test_a_bool_is_not_a_quantity(self):
        with self.assertRaises(ValidationError):
            quote([line("TEA-101", True, "1.00")])

    def test_a_padded_sku_is_refused(self):
        with self.assertRaises(ValidationError):
            quote([line(" TEA-101 ", 1, "1.00")])

    def test_validation_error_is_a_value_error_and_a_ledger_error(self):
        with self.assertRaises(ValidationError) as ctx:
            quote([line("TEA-101", 1, "1.00")], discount_code="NOPE")
        self.assertIsInstance(ctx.exception, ValueError)
        self.assertIsInstance(ctx.exception, LedgerError)

    def test_floats_and_bools_are_not_amounts(self):
        for bad in (1.5, True, "NaN", "Infinity"):
            with self.subTest(value=bad), self.assertRaises(ValidationError):
                to_money(bad)


class Inputs(unittest.TestCase):
    def test_quote_leaves_the_callers_lines_alone(self):
        lines = [line("TEA-101", 2, "12.5"), line("MUG-20", 1, 6)]
        before = copy.deepcopy(lines)
        q = quote(lines)
        self.assertEqual(lines, before)
        self.assertEqual([(item.sku, item.unit_price) for item in q.lines],
                         [("TEA-101", Decimal("12.50")), ("MUG-20", Decimal("6.00"))])


if __name__ == "__main__":
    unittest.main()
''',
    "test_hidden_shop.py": r'''"""Hidden tests (never in the sandbox): the shop ledger. Public API only: names from ledger.__all__."""
import copy
import unittest
from datetime import date, timedelta
from decimal import Decimal

from ledger import NotFoundError, OrderStateError, OutOfStockError, ShopLedger, ValidationError

TODAY = date(2026, 3, 31)


def tea(qty, price="12.50", sku="TEA-101"):
    return {"sku": sku, "qty": qty, "price": price}


def new_shop():
    shop = ShopLedger(today=TODAY)
    shop.add_customer("C001", "Ada Lovelace", "Ada@Example.com")
    shop.restock("TEA-101", 50)
    shop.restock("MUG-20", 10)
    return shop


class Errors(unittest.TestCase):
    def test_unknown_ids_raise_not_found(self):
        shop = new_shop()
        for call in (lambda: shop.customer("C999"), lambda: shop.order(99),
                     lambda: shop.place_order("C999", [tea(1)]), lambda: shop.record_payment(99, "1.00")):
            with self.assertRaises(NotFoundError) as ctx:
                call()
            self.assertIsInstance(ctx.exception, KeyError)

    def test_out_of_stock_takes_nothing(self):
        shop = new_shop()
        with self.assertRaises(OutOfStockError):
            shop.place_order("C001", [tea(5), tea(11, "6.00", "MUG-20")])
        self.assertEqual((shop.stock_level("TEA-101"), shop.stock_level("MUG-20")), (50, 10))
        self.assertEqual(shop.orders_for("C001"), [])

    def test_payment_rules(self):
        shop = new_shop()
        order = shop.place_order("C001", [tea(1)])
        for bad in ("0", "-5.00", order.total + Decimal("0.01")):
            with self.subTest(amount=bad), self.assertRaises(ValidationError):
                shop.record_payment(order.id, bad)
        shop.record_payment(order.id, order.total)   # exactly the balance is fine
        self.assertEqual(order.status, "paid")
        with self.assertRaises(OrderStateError):
            shop.record_payment(order.id, "1.00")

    def test_cancel_rules(self):
        shop = new_shop()
        gone = shop.place_order("C001", [tea(2)])
        kept = shop.place_order("C001", [tea(4)])
        shop.cancel_order(gone.id)
        for call in (lambda: shop.cancel_order(gone.id), lambda: shop.record_payment(gone.id, "1.00")):
            with self.assertRaises(OrderStateError):
                call()
        shop.record_payment(kept.id, "1.00")
        with self.assertRaises(OrderStateError):
            shop.cancel_order(kept.id)
        ada = shop.customer("C001")
        self.assertEqual((ada.orders_placed, ada.lifetime_spend, ada.email), (2, kept.total, "ada@example.com"))


class Orders(unittest.TestCase):
    def test_a_padded_sku_is_refused(self):
        with self.assertRaises(ValidationError):
            new_shop().place_order("C001", [tea(1, sku=" TEA-101")])

    def test_place_order_leaves_the_callers_lines_alone(self):
        shop = new_shop()
        lines = [tea(2, "12.5"), tea(1, 6, "MUG-20"), tea(1)]
        before = copy.deepcopy(lines)
        order = shop.place_order("C001", lines)
        self.assertEqual(lines, before)
        self.assertEqual([(i.sku, i.qty) for i in order.lines], [("TEA-101", 2), ("MUG-20", 1), ("TEA-101", 1)])
        self.assertEqual(shop.stock_level("TEA-101"), 47)

    def test_member_discount_from_the_sixth_order(self):
        shop = new_shop()
        orders = [shop.place_order("C001", [tea(1)]) for _ in range(6)]
        self.assertEqual([o.discount for o in orders[:5]], [Decimal("0.00")] * 5)
        self.assertEqual((orders[5].discount, orders[5].discount_label), (Decimal("1.25"), "MEMBER"))

    def test_invoice_numbers_are_never_reused(self):
        shop = new_shop()
        first = shop.place_order("C001", [tea(1)])
        shop.cancel_order(first.id)
        second = shop.place_order("C001", [tea(1)], when=date(2025, 12, 30))
        self.assertEqual((first.invoice_no, second.invoice_no), ("INV-2026-0001", "INV-2025-0002"))
        self.assertEqual(second.id, 2)


class Receivables(unittest.TestCase):
    def test_outstanding_is_oldest_first(self):
        shop = new_shop()
        a = shop.place_order("C001", [tea(1)], when=date(2026, 3, 20))
        b = shop.place_order("C001", [tea(1)], when=date(2026, 3, 1))
        c = shop.place_order("C001", [tea(1)], when=date(2026, 3, 20))
        d = shop.place_order("C001", [tea(1)], when=date(2026, 3, 10))
        shop.record_payment(d.id, d.total)
        self.assertEqual([o.id for o in shop.outstanding()], [b.id, a.id, c.id])

    def test_overdue_only_after_30_full_days(self):
        shop = new_shop()
        on_time = shop.place_order("C001", [tea(1)], when=TODAY - timedelta(days=30))
        late = shop.place_order("C001", [tea(1)], when=TODAY - timedelta(days=31))
        self.assertFalse(shop.is_overdue(on_time.id))
        self.assertIsNone(shop.payment_reminder(on_time.id))
        self.assertTrue(shop.is_overdue(late.id))
        self.assertIn(" is 1 days overdue\n", shop.payment_reminder(late.id))

    def test_reminder_text(self):
        shop = new_shop()
        order = shop.place_order("C001", [tea(2)], when=date(2026, 2, 1))
        shop.record_payment(order.id, "10.00")
        self.assertEqual(shop.payment_reminder(order.id),
                         "To: ada@example.com\n"
                         "Subject: Invoice INV-2026-0001 is 28 days overdue\n\n"
                         "Dear Ada Lovelace,\n\n"
                         "24.59 is still open on invoice INV-2026-0001 of 2026-02-01.\n"
                         "Please pay within 7 days.\n\n"
                         "Corner Tea Shop\n")


class Documents(unittest.TestCase):
    def test_invoice_text_with_a_discount_and_a_payment(self):
        shop = new_shop()
        order = shop.place_order("C001", [tea(3), tea(2, "6.00", "MUG-20")], discount_code="SPRING10")
        shop.record_payment(order.id, "20.00")
        self.assertEqual(shop.render_invoice(order.id), "\n".join([
            "Corner Tea Shop",
            "INVOICE INV-2026-0001",
            "Date 2026-03-31   Due 2026-04-30",
            "Bill to Ada Lovelace <ada@example.com>",
            "--------------------------------------------",
            "SKU            Qty        Unit        Amount",
            "--------------------------------------------",
            "TEA-101          3       12.50         37.50",
            "MUG-20           2        6.00         12.00",
            "--------------------------------------------",
            "Subtotal                               49.50",
            "Discount (SPRING10)                    -4.95",
            "Shipping                                6.95",
            "Sales tax 8.25%                         4.25",
            "TOTAL                                  55.75",
            "Paid                                  -20.00",
            "Balance due                            35.75",
        ]) + "\n")

    def test_invoice_text_with_shipping_only(self):
        shop = new_shop()
        order = shop.place_order("C001", [tea(2)])
        self.assertEqual(shop.render_invoice(order.id).splitlines()[7:], [
            "TEA-101          2       12.50         25.00",
            "--------------------------------------------",
            "Subtotal                               25.00",
            "Shipping                                6.95",
            "Sales tax 8.25%                         2.64",
            "TOTAL                                  34.59",
        ])

    def test_audit_trail(self):
        shop = new_shop()
        a = shop.place_order("C001", [tea(1)])
        b = shop.place_order("C001", [tea(6, "6.00", "MUG-20")], when=date(2026, 3, 2))
        shop.place_order("C001", [tea(40)])
        shop.record_payment(a.id, a.total)
        shop.cancel_order(b.id)
        log = shop.audit_log()
        self.assertEqual(log, [
            "2026-03-31 customer C001 added",
            "2026-03-31 restocked 50 x TEA-101",
            "2026-03-31 restocked 10 x MUG-20",
            "2026-03-31 order 1 placed by C001: 21.05",
            "2026-03-31 low stock: MUG-20 has 4 left",
            "2026-03-31 order 2 placed by C001: 46.49",
            "2026-03-31 order 3 placed by C001: 514.19",
            "2026-03-31 payment of 21.05 for order 1",
            "2026-03-31 order 2 cancelled",
        ])
        log.clear()
        self.assertEqual(len(shop.audit_log()), 9)
        self.assertEqual(shop.export_orders_csv().splitlines()[1:], [
            "1,INV-2026-0001,C001,2026-03-31,paid,21.05,21.05",
            "2,INV-2026-0002,C001,2026-03-02,cancelled,46.49,0.00",
            "3,INV-2026-0003,C001,2026-03-31,open,514.19,0.00",
        ])


if __name__ == "__main__":
    unittest.main()
''',
}
