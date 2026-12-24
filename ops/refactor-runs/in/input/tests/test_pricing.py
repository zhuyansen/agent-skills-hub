import unittest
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
