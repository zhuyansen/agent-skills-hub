import unittest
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
