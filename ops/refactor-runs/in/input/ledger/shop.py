"""The shop's ledger: customers, stock, orders, payments, invoices, reminders and the audit trail."""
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
