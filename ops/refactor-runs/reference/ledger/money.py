"""Money: every amount in the ledger is a Decimal with two places, rounded half up."""
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from .errors import ValidationError

CENT = Decimal("0.01")
ZERO = Decimal("0.00")
PERCENT = Decimal("100")


def round_money(amount):
    """Two places, rounded half up: Decimal("0.125") -> Decimal("0.13") (round() would give 0.12)."""
    return amount.quantize(CENT, rounding=ROUND_HALF_UP)


def share(amount, rate):
    """`rate` of `amount` (rate 0.05 is 5%), rounded like every other amount."""
    return round_money(amount * rate)


def to_money(value):
    """An int, str or Decimal as a two-place Decimal, rounded half up: "0.125" -> Decimal("0.13").

    Floats are refused, because most prices have no exact float value.
    """
    if isinstance(value, (bool, float)):
        raise ValidationError(f"amounts must be str, int or Decimal, not {type(value).__name__}")
    try:
        amount = Decimal(value.strip() if isinstance(value, str) else value)
    except (InvalidOperation, TypeError, ValueError):
        raise ValidationError(f"not an amount: {value!r}") from None
    if not amount.is_finite():
        raise ValidationError(f"not an amount: {value!r}")
    return round_money(amount)
