import unittest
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
