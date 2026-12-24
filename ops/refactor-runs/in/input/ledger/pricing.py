"""Price quotes: line amounts, discounts, shipping and sales tax for a basket."""
import re
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from .errors import ValidationError
from .models import LineItem
from .money import to_money

DISCOUNT_CODES = {"WELCOME5": Decimal("5"), "SPRING10": Decimal("10"), "VIP15": Decimal("15")}


@dataclass(frozen=True)
class Quote:
    """What a basket costs. `lines` keeps the order the lines were given in."""
    lines: tuple
    subtotal: Decimal
    discount: Decimal
    shipping: Decimal
    tax: Decimal
    total: Decimal
    discount_label: str = ""


def quote(lines, discount_code=None, member=False):
    """Price a basket of {"sku", "qty", "price"} dicts. The caller's list is left as it is.

    A discount code takes its percentage off; without one, baskets of 500.00 or more get 5% off.
    Members get another 10% off what is left. Shipping is 6.95 when the goods come to less than
    75.00 after discounts, else free. Sales tax is 8.25% of goods plus shipping.
    """
    items = []
    for line in lines:
        sku = line.get("sku")
        if not isinstance(sku, str) or not re.match(r"^[A-Z]{2,4}-\d{2,5}$", sku):
            raise ValidationError(f"bad SKU: {sku!r}")
        qty = line.get("qty")
        if not isinstance(qty, int) or isinstance(qty, bool) or qty < 1 or qty > 999:
            raise ValidationError(f"bad quantity for {sku}: {qty!r}")
        price = to_money(line.get("price"))
        if price < 0 or price > Decimal("10000"):
            raise ValidationError(f"bad price for {sku}: {price}")
        items.append(LineItem(sku, qty, price))
    if not items:
        raise ValidationError("a quote needs at least one line")
    subtotal = sum((item.amount for item in items), Decimal("0.00"))
    discount, label = Decimal("0.00"), ""
    if discount_code is not None:
        if discount_code not in DISCOUNT_CODES:
            raise ValidationError(f"unknown discount code: {discount_code!r}")
        discount = (subtotal * DISCOUNT_CODES[discount_code] / 100).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        label = discount_code
    elif subtotal >= Decimal("500"):
        discount = (subtotal * Decimal("0.05")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        label = "BULK"
    if member:
        discount += ((subtotal - discount) * Decimal("0.10")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        label = f"{label}+MEMBER" if label else "MEMBER"
    goods = subtotal - discount
    shipping = Decimal("0.00") if goods >= Decimal("75") else Decimal("6.95")
    tax = ((goods + shipping) * Decimal("0.0825")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return Quote(tuple(items), subtotal, discount, shipping, tax, goods + shipping + tax, label)
