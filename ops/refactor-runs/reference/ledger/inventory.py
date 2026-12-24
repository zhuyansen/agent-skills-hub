"""Stock on hand."""
from .errors import OutOfStockError, ValidationError

LOW_STOCK_BELOW = 5      # a sale that leaves fewer units than this is noted in the audit log


class Inventory:
    def __init__(self):
        self.units = {}

    def level(self, sku):
        return self.units.get(sku, 0)

    def restock(self, sku, qty):
        if not isinstance(qty, int) or isinstance(qty, bool) or qty < 1:
            raise ValidationError(f"restock quantity must be a positive whole number, not {qty!r}")
        self.units[sku] = self.level(sku) + qty

    def check(self, wanted):
        """OutOfStockError naming every short SKU, A to Z, unless all of {sku: units} is on hand."""
        short = sorted(sku for sku, qty in wanted.items() if self.level(sku) < qty)
        if short:
            raise OutOfStockError("not enough stock for " + ", ".join(short))

    def take(self, wanted):
        """Take {sku: units}, checked first; returns [(sku, units left)] for the SKUs now low."""
        for sku, qty in wanted.items():
            self.units[sku] -= qty
        return [(sku, self.units[sku]) for sku in wanted if self.units[sku] < LOW_STOCK_BELOW]

    def put_back(self, items):
        for item in items:
            self.units[item.sku] = self.level(item.sku) + item.qty
