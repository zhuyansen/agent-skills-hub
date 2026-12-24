"""Import orders from the web shop's CSV export: order_ref, customer_id, name, email, sku, qty, price,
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
