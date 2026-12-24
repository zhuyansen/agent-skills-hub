"""Payment terms: when an order falls due, and the reminder for an overdue one."""
from datetime import timedelta

PAYMENT_TERMS_DAYS = 30      # an open order is overdue once more than this many days have passed
PAY_WITHIN_DAYS = 7          # what a reminder asks for


def due_date(order):
    return order.placed + timedelta(days=PAYMENT_TERMS_DAYS)


def days_overdue(order, today):
    """Days past the payment terms: zero or less while the order is not overdue."""
    return (today - order.placed).days - PAYMENT_TERMS_DAYS


def is_overdue(order, today):
    return order.status == "open" and days_overdue(order, today) > 0


def reminder_text(order, customer, today, shop_name):
    """The reminder email for an overdue order, or None if it is not overdue."""
    if not is_overdue(order, today):
        return None
    return (f"To: {customer.email}\n"
            f"Subject: Invoice {order.invoice_no} is {days_overdue(order, today)} days overdue\n\n"
            f"Dear {customer.name},\n\n"
            f"{order.balance} is still open on invoice {order.invoice_no} of {order.placed.isoformat()}.\n"
            f"Please pay within {PAY_WITHIN_DAYS} days.\n\n"
            f"{shop_name}\n")
