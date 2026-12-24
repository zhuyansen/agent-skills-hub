"""Monthly sales report."""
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
