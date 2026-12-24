"""Records kept by the ledger."""
from dataclasses import dataclass
from datetime import date
from decimal import Decimal


@dataclass
class Customer:
    id: str
    name: str
    email: str
    orders_placed: int = 0
    lifetime_spend: Decimal = Decimal("0.00")


@dataclass(frozen=True)
class LineItem:
    sku: str
    qty: int
    unit_price: Decimal

    @property
    def amount(self) -> Decimal:
        return self.unit_price * self.qty


@dataclass
class Order:
    id: int
    customer_id: str
    lines: list
    placed: date
    subtotal: Decimal
    discount: Decimal
    shipping: Decimal
    tax: Decimal
    total: Decimal
    invoice_no: str
    discount_label: str = ""
    status: str = "open"          # open, paid or cancelled
    paid: Decimal = Decimal("0.00")

    @property
    def balance(self) -> Decimal:
        return self.total - self.paid


@dataclass(frozen=True)
class Payment:
    order_id: int
    amount: Decimal
    received: date
