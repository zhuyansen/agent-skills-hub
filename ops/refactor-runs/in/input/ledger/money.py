"""Money: every amount in the ledger is a Decimal with two places, rounded half up."""
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from .errors import ValidationError

CENT = Decimal("0.01")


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
    return amount.quantize(CENT, rounding=ROUND_HALF_UP)
