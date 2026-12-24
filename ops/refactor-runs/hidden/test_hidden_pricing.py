"""Hidden tests (never in the sandbox): money and quotes. Public API only: names from ledger.__all__."""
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
