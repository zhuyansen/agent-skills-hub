"""Errors the ledger raises on purpose. Catch LedgerError to catch them all."""


class LedgerError(Exception):
    """Base class of every error the ledger raises."""


class ValidationError(LedgerError, ValueError):
    """Bad input: a malformed SKU, a quantity or price out of range, an unknown discount code."""


class NotFoundError(LedgerError, KeyError):
    """No customer or order with that id."""

    def __str__(self):
        return str(self.args[0]) if self.args else ""


class OutOfStockError(LedgerError):
    """Not enough units on hand to fill an order."""


class OrderStateError(LedgerError):
    """The order cannot do that now: paying a cancelled order, cancelling a paid one."""
