"""The fixture package, file by file: what make_fixture.py writes to in/input/ledger/.

An order and invoice ledger for a small shop, Python 3.11, standard library only, with the planted
problems truth.json lists. Plain text in raw strings; nothing here is imported or run.
"""

LIBRARY = {
    "ledger/__init__.py": r'''"""An order and invoice ledger for a small shop: customers, stock, orders, invoices, payments, reports.

The public API is what __all__ lists. Everything else may change without notice.
"""
from .errors import LedgerError, NotFoundError, OrderStateError, OutOfStockError, ValidationError
from .importer import import_orders_csv
from .models import Customer, LineItem, Order, Payment
from .money import to_money
from .pricing import Quote, quote
from .reports import render_sales_report, sales_report
from .shop import ShopLedger

__all__ = [
    "ShopLedger",
    "Customer", "LineItem", "Order", "Payment", "Quote",
    "quote", "to_money", "import_orders_csv", "sales_report", "render_sales_report",
    "LedgerError", "ValidationError", "NotFoundError", "OutOfStockError", "OrderStateError",
]
''',
    "ledger/errors.py": r'''"""Errors the ledger raises on purpose. Catch LedgerError to catch them all."""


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
''',
    "ledger/importer.py": r'''"""Import orders from the web shop's CSV export: order_ref, customer_id, name, email, sku, qty, price,
date (YYYY-MM-DD) and an optional discount code. Each row is one order line; rows with the same
order_ref make one order. SKU cells may carry stray spaces from spreadsheet exports; they are trimmed.
"""
import csv
import io
import re
from datetime import date
from decimal import Decimal

from .errors import LedgerError, ValidationError
from .money import to_money

REQUIRED_COLUMNS = ("order_ref", "customer_id", "sku", "qty", "price", "date")


def import_orders_csv(ledger, text, stop_on_error=False):
    """Book every order in the CSV `text` into `ledger` and say what happened.

    Returns {"imported": [order ids], "skipped": [refs booked by an earlier import],
    "failed": {ref: reason}, "customers_created": [ids], "rows": rows read, "value": Decimal}.
    Orders are booked in the order their first row appears. A bad row fails its whole order
    and the other orders are still booked. With stop_on_error the first failure ends the
    import: nothing after it is booked, and nothing at all if the failure was a bad row.
    Unknown customers are created from the name and email columns.
    """
    reader = csv.DictReader(io.StringIO(text))
    missing = [column for column in REQUIRED_COLUMNS if column not in (reader.fieldnames or [])]
    if missing:
        raise ValidationError("the CSV has no column " + ", ".join(missing))
    summary = {"imported": [], "skipped": [], "failed": {}, "customers_created": [], "rows": 0,
               "value": Decimal("0.00")}
    groups = {}
    for n, line in enumerate(reader, start=2):
        summary["rows"] += 1
        ref = (line.get("order_ref") or "").strip()
        if ref in summary["failed"]:
            continue
        if ref in ledger.imported_refs:
            if ref not in summary["skipped"]:
                summary["skipped"].append(ref)
            continue
        if (line.get("qty") or "").strip().isdigit():
            line["qty"] = int(line["qty"])
        try:
            if not ref:
                raise ValidationError("no order_ref")
            sku = (line.get("sku") or "").strip()
            if not isinstance(sku, str) or not re.match(r"^[A-Z]{2,4}-\d{2,5}$", sku):
                raise ValidationError(f"bad SKU: {sku!r}")
            qty = line.get("qty")
            if not isinstance(qty, int) or isinstance(qty, bool) or qty < 1 or qty > 999:
                raise ValidationError(f"bad quantity for {sku}: {qty!r}")
            price = to_money(line.get("price"))
            if price < 0 or price > Decimal("10000"):
                raise ValidationError(f"bad price for {sku}: {price}")
            try:
                placed = date.fromisoformat((line.get("date") or "").strip())
            except ValueError:
                raise ValidationError(f"bad date: {line.get('date')!r}") from None
        except ValidationError as exc:
            summary["failed"][ref] = f"line {n}: {exc}"
            groups.pop(ref, None)
            if stop_on_error:
                groups.clear()
                break
            continue
        customer_id = (line.get("customer_id") or "").strip()
        group = groups.get(ref)
        if group is None:
            group = groups[ref] = {"customer_id": customer_id,
                                   "name": (line.get("name") or "").strip(),
                                   "email": (line.get("email") or "").strip(),
                                   "code": (line.get("code") or "").strip() or None,
                                   "placed": placed,
                                   "lines": []}
        elif group["customer_id"] != customer_id:
            summary["failed"][ref] = f"line {n}: the rows of {ref} name different customers"
            del groups[ref]
            if stop_on_error:
                groups.clear()
                break
            continue
        group["lines"].append({"sku": sku, "qty": qty, "price": price})
    for ref, group in groups.items():
        customer_id = group["customer_id"]
        try:
            if customer_id not in ledger.customers:
                ledger.add_customer(customer_id, group["name"] or customer_id, group["email"])
                summary["customers_created"].append(customer_id)
            order = ledger.place_order(customer_id, group["lines"], group["code"], when=group["placed"])
        except LedgerError as exc:
            summary["failed"][ref] = str(exc)
            if stop_on_error:
                break
            continue
        ledger.imported_refs.add(ref)
        summary["imported"].append(order.id)
        summary["value"] += order.total
    ledger._log(f"import: {len(summary['imported'])} orders booked, {len(summary['failed'])} failed, "
                f"{len(summary['skipped'])} skipped")
    return summary
''',
    "ledger/models.py": r'''"""Records kept by the ledger."""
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
''',
    "ledger/money.py": r'''"""Money: every amount in the ledger is a Decimal with two places, rounded half up."""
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
''',
    "ledger/pricing.py": r'''"""Price quotes: line amounts, discounts, shipping and sales tax for a basket."""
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
''',
    "ledger/reports.py": r'''"""Monthly sales report."""
from decimal import Decimal


def sales_report(ledger, year, month):
    """Sales for one calendar month, cancelled orders left out: orders (a count), revenue, discounts,
    tax, customers [(id, revenue)] highest first, skus [(sku, units)] most first (ties by id, A to Z),
    and overdue: ids of the month's orders still open more than 30 days after they were placed.
    """
    report = {"year": year, "month": month, "orders": 0, "revenue": Decimal("0.00"),
              "discounts": Decimal("0.00"), "tax": Decimal("0.00"), "customers": [], "skus": [], "overdue": []}
    by_customer = {}
    by_sku = {}
    for order in ledger.orders.values():
        if order.status != "cancelled":
            if order.placed.year == year and order.placed.month == month:
                report["orders"] += 1
                report["revenue"] += order.total
                report["discounts"] += order.discount
                report["tax"] += order.tax
                by_customer[order.customer_id] = by_customer.get(order.customer_id, Decimal("0.00")) + order.total
                for item in order.lines:
                    if item.qty > 0:
                        if item.sku in by_sku:
                            by_sku[item.sku] += item.qty
                        else:
                            by_sku[item.sku] = item.qty
                if order.status == "open":
                    if (ledger.today() - order.placed).days > 30:
                        report["overdue"].append(order.id)
    report["customers"] = sorted(by_customer.items(), key=lambda kv: (-kv[1], kv[0]))
    report["skus"] = sorted(by_sku.items(), key=lambda kv: (-kv[1], kv[0]))
    report["overdue"].sort()
    return report


def render_sales_report(report):
    """The report the way the shop prints it: plain text, the top five customers."""
    out = [f"Sales report {report['year']}-{report['month']:02d}", "=" * 32,
           f"{'Orders':<20}{report['orders']:>12}",
           f"{'Revenue':<20}{report['revenue']:>12,.2f}",
           f"{'Discounts':<20}{report['discounts']:>12,.2f}",
           f"{'Sales tax':<20}{report['tax']:>12,.2f}",
           "", "Top customers"]
    for customer_id, revenue in report["customers"][:5]:
        out.append(f"  {customer_id:<18}{revenue:>12,.2f}")
    out += ["", "Units by SKU"]
    for sku, units in report["skus"]:
        out.append(f"  {sku:<18}{units:>12}")
    if report["overdue"]:
        out += ["", "Overdue: " + ", ".join(f"#{n}" for n in report["overdue"])]
    return "\n".join(out) + "\n"


def _month_key(order):
    """The year and month of an order, as "2026-03"."""
    return f"{order.placed.year}-{order.placed.month:02d}"
''',
    "ledger/shop.py": r'''"""The shop's ledger: customers, stock, orders, payments, invoices, reminders and the audit trail."""
import csv
import io
import re
from datetime import date, timedelta
from decimal import Decimal

from .errors import NotFoundError, OrderStateError, OutOfStockError, ValidationError
from .models import Customer, Order, Payment
from .money import to_money
from .pricing import quote


class ShopLedger:
    """Everything one shop keeps, in memory. `today` fixes the ledger's date (default: the real date).

    Order ids start at 1; invoice numbers run INV-<year>-0001, INV-<year>-0002, ... and are never reused.
    """

    def __init__(self, shop_name="Corner Tea Shop", today=None):
        self.shop_name = shop_name
        self.customers = {}
        self.stock = {}
        self.orders = {}
        self.payments = []
        self.audit = []
        self.imported_refs = set()
        self._today = today
        self._next_order_id = 1
        self._next_invoice_no = 1

    def today(self):
        return self._today or date.today()

    def _log(self, message):
        self.audit.append(f"{self.today().isoformat()} {message}")

    def add_customer(self, customer_id, name, email):
        if customer_id in self.customers:
            raise ValidationError(f"customer {customer_id} already exists")
        if not re.match(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$", email or ""):
            raise ValidationError(f"bad email for {customer_id}: {email!r}")
        customer = Customer(customer_id, name.strip(), email.lower())
        self.customers[customer_id] = customer
        self._log(f"customer {customer_id} added")
        return customer

    def customer(self, customer_id):
        try:
            return self.customers[customer_id]
        except KeyError:
            raise NotFoundError(f"no customer {customer_id}") from None

    def restock(self, sku, qty):
        if not isinstance(qty, int) or isinstance(qty, bool) or qty < 1:
            raise ValidationError(f"restock quantity must be a positive whole number, not {qty!r}")
        self.stock[sku] = self.stock.get(sku, 0) + qty
        self._log(f"restocked {qty} x {sku}")

    def stock_level(self, sku):
        return self.stock.get(sku, 0)

    def place_order(self, customer_id, lines, discount_code=None, when=None):
        """Check, price and book an order: takes the stock and issues the invoice number.

        Customers with five or more earlier orders get the member discount. Nothing is taken
        from stock unless every line can be filled. `when` backdates the order.
        """
        customer = self.customer(customer_id)
        if not lines:
            raise ValidationError("an order needs at least one line")
        wanted = {}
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
            wanted[sku] = wanted.get(sku, 0) + qty
        short = sorted(sku for sku, qty in wanted.items() if self.stock.get(sku, 0) < qty)
        if short:
            raise OutOfStockError("not enough stock for " + ", ".join(short))
        priced = quote(lines, discount_code, member=customer.orders_placed >= 5)
        for sku, qty in wanted.items():
            self.stock[sku] -= qty
            if self.stock[sku] < 5:
                self._log(f"low stock: {sku} has {self.stock[sku]} left")
        placed = when or self.today()
        order = Order(self._next_order_id, customer_id, list(priced.lines), placed, priced.subtotal,
                      priced.discount, priced.shipping, priced.tax, priced.total,
                      f"INV-{placed.year}-{self._next_invoice_no:04d}", priced.discount_label)
        self._next_order_id += 1
        self._next_invoice_no += 1
        self.orders[order.id] = order
        customer.orders_placed += 1
        customer.lifetime_spend += order.total
        self._log(f"order {order.id} placed by {customer_id}: {order.total}")
        if order.total >= Decimal("1000"):
            self._log(f"order {order.id} is over 1000.00: check it by hand")
        return order

    def order(self, order_id):
        try:
            return self.orders[order_id]
        except KeyError:
            raise NotFoundError(f"no order {order_id}") from None

    def orders_for(self, customer_id):
        """The customer's orders, in the order they were placed."""
        self.customer(customer_id)
        return [o for o in self.orders.values() if o.customer_id == customer_id]

    def cancel_order(self, order_id):
        """Cancel an order nothing has been paid on, and put its stock back."""
        order = self.order(order_id)
        if order.status == "cancelled":
            raise OrderStateError(f"order {order_id} is already cancelled")
        if order.paid > 0:
            raise OrderStateError(f"order {order_id} has payments; refund it instead")
        order.status = "cancelled"
        for item in order.lines:
            self.stock[item.sku] = self.stock.get(item.sku, 0) + item.qty
        self.customers[order.customer_id].lifetime_spend -= order.total
        self._log(f"order {order_id} cancelled")

    def record_payment(self, order_id, amount, when=None):
        order = self.order(order_id)
        if order.status != "open":
            raise OrderStateError(f"order {order_id} is {order.status}")
        amount = to_money(amount)
        if amount <= 0 or amount > order.balance:
            raise ValidationError(f"a payment must be between 0.01 and {order.balance}, not {amount}")
        order.paid += amount
        if order.balance == 0:
            order.status = "paid"
        payment = Payment(order_id, amount, when or self.today())
        self.payments.append(payment)
        self._log(f"payment of {amount} for order {order_id}")
        return payment

    def outstanding(self):
        """Open orders, oldest first; orders placed on the same day by order id."""
        return sorted((o for o in self.orders.values() if o.status == "open"), key=lambda o: (o.placed, o.id))

    def is_overdue(self, order_id):
        """Still open more than 30 days after it was placed."""
        order = self.order(order_id)
        return order.status == "open" and (self.today() - order.placed).days > 30

    def payment_reminder(self, order_id):
        """The text of a reminder email for an overdue order, or None if it is not overdue."""
        order = self.order(order_id)
        days = (self.today() - order.placed).days
        if order.status != "open" or days <= 30:
            return None
        customer = self.customers[order.customer_id]
        return (f"To: {customer.email}\n"
                f"Subject: Invoice {order.invoice_no} is {days - 30} days overdue\n\n"
                f"Dear {customer.name},\n\n"
                f"{order.balance} is still open on invoice {order.invoice_no} of {order.placed.isoformat()}.\n"
                f"Please pay within 7 days.\n\n"
                f"{self.shop_name}\n")

    def render_invoice(self, order_id):
        """The invoice as plain text, 44 characters wide."""
        order = self.order(order_id)
        customer = self.customers[order.customer_id]
        rule = "-" * 44
        due = order.placed + timedelta(days=30)
        out = [self.shop_name, f"INVOICE {order.invoice_no}",
               f"Date {order.placed.isoformat()}   Due {due.isoformat()}",
               f"Bill to {customer.name} <{customer.email}>", rule,
               f"{'SKU':<12}{'Qty':>6}{'Unit':>12}{'Amount':>14}", rule]
        for item in order.lines:
            out.append(f"{item.sku:<12}{item.qty:>6}{item.unit_price:>12}{item.amount:>14}")
        out += [rule, f"{'Subtotal':<30}{order.subtotal:>14}"]
        if order.discount:
            out.append(f"{'Discount (' + order.discount_label + ')':<30}{-order.discount:>14}")
        out.append(f"{'Shipping':<30}{order.shipping:>14}")
        out.append(f"{'Sales tax 8.25%':<30}{order.tax:>14}")
        out.append(f"{'TOTAL':<30}{order.total:>14}")
        if order.paid:
            out.append(f"{'Paid':<30}{-order.paid:>14}")
            out.append(f"{'Balance due':<30}{order.balance:>14}")
        return "\n".join(out) + "\n"

    def export_orders_csv(self):
        """Every order as one CSV row, by order id, for the accountant."""
        buf = io.StringIO()
        writer = csv.writer(buf, lineterminator="\n")
        writer.writerow(["order_id", "invoice_no", "customer_id", "placed", "status", "total", "paid"])
        for order in sorted(self.orders.values(), key=lambda o: o.id):
            writer.writerow([order.id, order.invoice_no, order.customer_id, order.placed.isoformat(),
                             order.status, order.total, order.paid])
        return buf.getvalue()

    def audit_log(self):
        """What happened, oldest first, as "<date> <event>" lines. A copy: changing it changes nothing."""
        return list(self.audit)

    def _rebuild_stock_from_orders(self, opening):
        """Stock as it would be from an opening count, less every order that is not cancelled."""
        stock = dict(opening)
        for order in self.orders.values():
            if order.status != "cancelled":
                for item in order.lines:
                    stock[item.sku] = stock.get(item.sku, 0) - item.qty
        return stock
''',
}
