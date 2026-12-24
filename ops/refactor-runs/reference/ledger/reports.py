"""Monthly sales report."""
from .billing import is_overdue
from .money import ZERO

TOP_CUSTOMERS = 5
RULE_WIDTH = 32
LABEL_WIDTH, VALUE_WIDTH = 20, 12
INDENT = "  "


def sales_report(ledger, year, month):
    """Sales for one calendar month, cancelled orders left out: orders (a count), revenue, discounts,
    tax, customers [(id, revenue)] highest first, skus [(sku, units)] most first (ties by id, A to Z),
    and overdue: ids of the month's orders still open more than 30 days after they were placed.
    """
    report = {"year": year, "month": month, "orders": 0, "revenue": ZERO, "discounts": ZERO, "tax": ZERO,
              "customers": [], "skus": [], "overdue": []}
    revenue_by_customer, units_by_sku = {}, {}
    today = ledger.today()
    for order in _orders_in_month(ledger, year, month):
        report["orders"] += 1
        report["revenue"] += order.total
        report["discounts"] += order.discount
        report["tax"] += order.tax
        revenue_by_customer[order.customer_id] = revenue_by_customer.get(order.customer_id, ZERO) + order.total
        for item in (item for item in order.lines if item.qty > 0):
            units_by_sku[item.sku] = units_by_sku.get(item.sku, 0) + item.qty
        if is_overdue(order, today):
            report["overdue"].append(order.id)
    report["customers"] = _ranked(revenue_by_customer)
    report["skus"] = _ranked(units_by_sku)
    report["overdue"].sort()
    return report


def _orders_in_month(ledger, year, month):
    return (order for order in ledger.orders.values()
            if order.status != "cancelled" and (order.placed.year, order.placed.month) == (year, month))


def _ranked(totals):
    """Highest first; ties by key, A to Z."""
    return sorted(totals.items(), key=lambda kv: (-kv[1], kv[0]))


def render_sales_report(report):
    """The report the way the shop prints it: plain text, the top TOP_CUSTOMERS customers."""
    out = [f"Sales report {report['year']}-{report['month']:02d}", "=" * RULE_WIDTH,
           _row("Orders", report["orders"]), _row("Revenue", report["revenue"], ",.2f"),
           _row("Discounts", report["discounts"], ",.2f"), _row("Sales tax", report["tax"], ",.2f"),
           "", "Top customers"]
    out += [_row(INDENT + customer_id, revenue, ",.2f") for customer_id, revenue in report["customers"][:TOP_CUSTOMERS]]
    out += ["", "Units by SKU"]
    out += [_row(INDENT + sku, units) for sku, units in report["skus"]]
    if report["overdue"]:
        out += ["", "Overdue: " + ", ".join(f"#{n}" for n in report["overdue"])]
    return "\n".join(out) + "\n"


def _row(label, value, spec=""):
    return f"{label:<{LABEL_WIDTH}}{value:>{VALUE_WIDTH}{spec}}"
