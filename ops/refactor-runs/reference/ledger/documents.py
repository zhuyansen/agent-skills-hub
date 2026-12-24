"""Documents: the printed invoice and the accountant's CSV of orders."""
import csv
import io

from .billing import due_date
from .money import PERCENT
from .pricing import TAX_RATE

SKU_WIDTH, QTY_WIDTH, UNIT_WIDTH, AMOUNT_WIDTH = 12, 6, 12, 14
INVOICE_WIDTH = SKU_WIDTH + QTY_WIDTH + UNIT_WIDTH + AMOUNT_WIDTH     # 44
LABEL_WIDTH = INVOICE_WIDTH - AMOUNT_WIDTH
CSV_COLUMNS = ["order_id", "invoice_no", "customer_id", "placed", "status", "total", "paid"]


def render_invoice(order, customer, shop_name):
    """The invoice as plain text, INVOICE_WIDTH characters wide."""
    rule = "-" * INVOICE_WIDTH
    out = [shop_name, f"INVOICE {order.invoice_no}",
           f"Date {order.placed.isoformat()}   Due {due_date(order).isoformat()}",
           f"Bill to {customer.name} <{customer.email}>", rule, _item_row("SKU", "Qty", "Unit", "Amount"), rule]
    out += [_item_row(item.sku, item.qty, item.unit_price, item.amount) for item in order.lines]
    out.append(rule)
    out += [f"{label:<{LABEL_WIDTH}}{amount:>{AMOUNT_WIDTH}}" for label, amount in _totals(order)]
    return "\n".join(out) + "\n"


def _item_row(sku, qty, unit, amount):
    return f"{sku:<{SKU_WIDTH}}{qty:>{QTY_WIDTH}}{unit:>{UNIT_WIDTH}}{amount:>{AMOUNT_WIDTH}}"


def _totals(order):
    rows = [("Subtotal", order.subtotal)]
    if order.discount:
        rows.append((f"Discount ({order.discount_label})", -order.discount))
    rows += [("Shipping", order.shipping), (f"Sales tax {(TAX_RATE * PERCENT).normalize()}%", order.tax),
             ("TOTAL", order.total)]
    if order.paid:
        rows += [("Paid", -order.paid), ("Balance due", order.balance)]
    return rows


def orders_csv(orders):
    """One CSV row per order, by order id."""
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(CSV_COLUMNS)
    for order in sorted(orders, key=lambda o: o.id):
        writer.writerow([order.id, order.invoice_no, order.customer_id, order.placed.isoformat(),
                         order.status, order.total, order.paid])
    return buf.getvalue()
