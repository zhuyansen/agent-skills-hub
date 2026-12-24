"""Orders and the payments on them."""
from .errors import NotFoundError, OrderStateError, ValidationError
from .models import Order, Payment
from .money import to_money


class OrderBook:
    """Orders by id. An order's id is also its invoice number, so neither is ever reused."""

    def __init__(self):
        self.by_id = {}
        self.payments = []
        self._next_number = 1

    def add(self, customer_id, priced, placed):
        """Book a priced Quote as a new open order."""
        number = self._next_number
        self._next_number += 1
        order = Order(number, customer_id, list(priced.lines), placed, priced.subtotal, priced.discount,
                      priced.shipping, priced.tax, priced.total, f"INV-{placed.year}-{number:04d}",
                      priced.discount_label)
        self.by_id[number] = order
        return order

    def get(self, order_id):
        try:
            return self.by_id[order_id]
        except KeyError:
            raise NotFoundError(f"no order {order_id}") from None

    def of_customer(self, customer_id):
        return [order for order in self.by_id.values() if order.customer_id == customer_id]

    def open_oldest_first(self):
        """Open orders, oldest first; orders placed on the same day by id."""
        return sorted((o for o in self.by_id.values() if o.status == "open"), key=lambda o: (o.placed, o.id))

    @staticmethod
    def cancel(order):
        if order.status == "cancelled":
            raise OrderStateError(f"order {order.id} is already cancelled")
        if order.paid > 0:
            raise OrderStateError(f"order {order.id} has payments; refund it instead")
        order.status = "cancelled"

    def pay(self, order, amount, received):
        """Record a payment of up to the balance; the order is paid when nothing is left."""
        if order.status != "open":
            raise OrderStateError(f"order {order.id} is {order.status}")
        amount = to_money(amount)
        if amount <= 0 or amount > order.balance:
            raise ValidationError(f"a payment must be between 0.01 and {order.balance}, not {amount}")
        order.paid += amount
        if order.balance == 0:
            order.status = "paid"
        payment = Payment(order.id, amount, received)
        self.payments.append(payment)
        return payment
