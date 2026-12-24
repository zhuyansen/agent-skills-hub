"""The one check of an order line, shared by quotes, orders and the CSV import."""
import re
from decimal import Decimal

from .errors import ValidationError
from .models import LineItem
from .money import to_money

SKU_PATTERN = re.compile(r"^[A-Z]{2,4}-\d{2,5}$")
MAX_QTY = 999
MAX_UNIT_PRICE = Decimal("10000")


def check_line(line, *, trim_sku=False):
    """A {"sku", "qty", "price"} dict as a LineItem, or ValidationError for the first bad field
    (SKU, then quantity, then price). Limits are inclusive; a bool is not a quantity.

    trim_sku strips spaces around the SKU first. Only the CSV import asks for it: spreadsheet cells
    come padded, while a padded SKU passed in code is refused.
    """
    sku = line.get("sku")
    if trim_sku:
        sku = (sku or "").strip()
    if not isinstance(sku, str) or not SKU_PATTERN.match(sku):
        raise ValidationError(f"bad SKU: {sku!r}")
    qty = line.get("qty")
    if not isinstance(qty, int) or isinstance(qty, bool) or not 1 <= qty <= MAX_QTY:
        raise ValidationError(f"bad quantity for {sku}: {qty!r}")
    price = to_money(line.get("price"))
    if not 0 <= price <= MAX_UNIT_PRICE:
        raise ValidationError(f"bad price for {sku}: {price}")
    return LineItem(sku, qty, price)


def units_by_sku(items):
    """{sku: units} over line items, SKUs in the order they first appear."""
    units = {}
    for item in items:
        units[item.sku] = units.get(item.sku, 0) + item.qty
    return units
