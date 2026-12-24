"""Price quotes: line amounts, discounts, shipping and sales tax for a basket."""
from dataclasses import dataclass
from decimal import Decimal

from .errors import ValidationError
from .money import ZERO, share
from .validation import check_line

DISCOUNT_CODES = {"WELCOME5": Decimal("0.05"), "SPRING10": Decimal("0.10"), "VIP15": Decimal("0.15")}
BULK_FROM = Decimal("500.00")            # without a code, a subtotal from here gets BULK_RATE off
BULK_RATE = Decimal("0.05")
MEMBER_RATE = Decimal("0.10")            # off what is left after the code or bulk discount
FREE_SHIPPING_FROM = Decimal("75.00")    # goods after discounts
FLAT_SHIPPING = Decimal("6.95")
TAX_RATE = Decimal("0.0825")             # of goods plus shipping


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
    items = tuple(check_line(line) for line in lines)
    if not items:
        raise ValidationError("a quote needs at least one line")
    return price_items(items, discount_code, member)


def price_items(items, discount_code=None, member=False):
    """The Quote for line items that are already checked."""
    subtotal = sum((item.amount for item in items), ZERO)
    discount, label = _discount(subtotal, discount_code, member)
    goods = subtotal - discount
    shipping = ZERO if goods >= FREE_SHIPPING_FROM else FLAT_SHIPPING
    tax = share(goods + shipping, TAX_RATE)
    return Quote(tuple(items), subtotal, discount, shipping, tax, goods + shipping + tax, label)


def _discount(subtotal, code, member):
    discount, label = _code_or_bulk_discount(subtotal, code)
    if member:
        discount += share(subtotal - discount, MEMBER_RATE)
        label = f"{label}+MEMBER" if label else "MEMBER"
    return discount, label


def _code_or_bulk_discount(subtotal, code):
    if code is not None:
        if code not in DISCOUNT_CODES:
            raise ValidationError(f"unknown discount code: {code!r}")
        return share(subtotal, DISCOUNT_CODES[code]), code
    if subtotal >= BULK_FROM:
        return share(subtotal, BULK_RATE), "BULK"
    return ZERO, ""
