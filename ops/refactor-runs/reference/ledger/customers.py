"""The shop's customers."""
import re

from .errors import NotFoundError, ValidationError
from .models import Customer

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")
MEMBER_AFTER_ORDERS = 5      # customers with this many earlier orders get the member discount


class CustomerBook:
    def __init__(self):
        self.by_id = {}

    def add(self, customer_id, name, email):
        if customer_id in self.by_id:
            raise ValidationError(f"customer {customer_id} already exists")
        if not EMAIL_PATTERN.match(email or ""):
            raise ValidationError(f"bad email for {customer_id}: {email!r}")
        customer = Customer(customer_id, name.strip(), email.lower())
        self.by_id[customer_id] = customer
        return customer

    def get(self, customer_id):
        try:
            return self.by_id[customer_id]
        except KeyError:
            raise NotFoundError(f"no customer {customer_id}") from None


def is_member(customer):
    return customer.orders_placed >= MEMBER_AFTER_ORDERS
