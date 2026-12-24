"""Hidden tests (never in the sandbox): the shop ledger. Public API only: names from ledger.__all__."""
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
