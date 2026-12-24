"""ShopLedger: the shop's one entry point. It keeps the audit trail and hands the work to the classes
and modules that own it: customers, inventory, orders, pricing, payment terms and documents."""
from datetime import date
from decimal import Decimal

from . import billing, documents
from .customers import CustomerBook, is_member
from .errors import ValidationError
from .inventory import Inventory
from .orders import OrderBook
from .pricing import price_items
from .validation import check_line, units_by_sku

MANUAL_CHECK_FROM = Decimal("1000.00")     # orders from this total are flagged in the audit log


class ShopLedger:
    """Everything one shop keeps, in memory. `today` fixes the ledger's date (default: the real date).

    Order ids start at 1; invoice numbers run INV-<year>-0001, INV-<year>-0002, ... and are never reused.
    """

    def __init__(self, shop_name="Corner Tea Shop", today=None):
        self.shop_name = shop_name
        self.customer_book = CustomerBook()
        self.inventory = Inventory()
        self.order_book = OrderBook()
        self.audit = []
        self.imported_refs = set()
        self._today = today

    @property
    def customers(self):
        return self.customer_book.by_id

    @property
    def orders(self):
        return self.order_book.by_id

    def today(self):
        return self._today or date.today()

    def log_event(self, message):
        self.audit.append(f"{self.today().isoformat()} {message}")

    def add_customer(self, customer_id, name, email):
        customer = self.customer_book.add(customer_id, name, email)
        self.log_event(f"customer {customer_id} added")
        return customer

    def customer(self, customer_id):
        return self.customer_book.get(customer_id)

    def restock(self, sku, qty):
        self.inventory.restock(sku, qty)
        self.log_event(f"restocked {qty} x {sku}")

    def stock_level(self, sku):
        return self.inventory.level(sku)

    def place_order(self, customer_id, lines, discount_code=None, when=None):
        """Check, price and book an order: takes the stock and issues the invoice number.

        Customers with five or more earlier orders get the member discount. Nothing is taken
        from stock unless every line can be filled. `when` backdates the order.
        """
        customer = self.customer(customer_id)
        if not lines:
            raise ValidationError("an order needs at least one line")
        items = [check_line(line) for line in lines]
        wanted = units_by_sku(items)
        self.inventory.check(wanted)
        priced = price_items(items, discount_code, member=is_member(customer))   # may refuse the code
        for sku, left in self.inventory.take(wanted):
            self.log_event(f"low stock: {sku} has {left} left")
        order = self.order_book.add(customer_id, priced, when or self.today())
        customer.orders_placed += 1
        customer.lifetime_spend += order.total
        self.log_event(f"order {order.id} placed by {customer_id}: {order.total}")
        if order.total >= MANUAL_CHECK_FROM:
            self.log_event(f"order {order.id} is over {MANUAL_CHECK_FROM}: check it by hand")
        return order

    def order(self, order_id):
        return self.order_book.get(order_id)

    def orders_for(self, customer_id):
        """The customer's orders, in the order they were placed."""
        self.customer(customer_id)
        return self.order_book.of_customer(customer_id)

    def cancel_order(self, order_id):
        """Cancel an order nothing has been paid on, and put its stock back."""
        order = self.order(order_id)
        self.order_book.cancel(order)
        self.inventory.put_back(order.lines)
        self.customers[order.customer_id].lifetime_spend -= order.total
        self.log_event(f"order {order_id} cancelled")

    def record_payment(self, order_id, amount, when=None):
        payment = self.order_book.pay(self.order(order_id), amount, when or self.today())
        self.log_event(f"payment of {payment.amount} for order {order_id}")
        return payment

    def outstanding(self):
        """Open orders, oldest first; orders placed on the same day by order id."""
        return self.order_book.open_oldest_first()

    def is_overdue(self, order_id):
        """Still open more than billing.PAYMENT_TERMS_DAYS days after it was placed."""
        return billing.is_overdue(self.order(order_id), self.today())

    def payment_reminder(self, order_id):
        """The text of a reminder email for an overdue order, or None if it is not overdue."""
        order = self.order(order_id)
        return billing.reminder_text(order, self.customers[order.customer_id], self.today(), self.shop_name)

    def render_invoice(self, order_id):
        order = self.order(order_id)
        return documents.render_invoice(order, self.customers[order.customer_id], self.shop_name)

    def export_orders_csv(self):
        """Every order as one CSV row, by order id, for the accountant."""
        return documents.orders_csv(self.orders.values())

    def audit_log(self):
        """What happened, oldest first, as "<date> <event>" lines. A copy: changing it changes nothing."""
        return list(self.audit)
