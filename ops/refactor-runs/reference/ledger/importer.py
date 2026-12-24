"""Import orders from the web shop's CSV export: order_ref, customer_id, name, email, sku, qty, price,
date (YYYY-MM-DD) and an optional discount code. Each row is one order line; rows with the same
order_ref make one order. SKU cells may carry stray spaces from spreadsheet exports; they are trimmed.
"""
import csv
import io
from datetime import date

from .errors import LedgerError, ValidationError
from .money import ZERO
from .validation import check_line

REQUIRED_COLUMNS = ("order_ref", "customer_id", "sku", "qty", "price", "date")
FIRST_DATA_LINE = 2      # line 1 is the header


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
    summary = {"imported": [], "skipped": [], "failed": {}, "customers_created": [], "rows": 0, "value": ZERO}
    _book_orders(ledger, _read_orders(reader, ledger, summary, stop_on_error), summary, stop_on_error)
    ledger.log_event(f"import: {len(summary['imported'])} orders booked, {len(summary['failed'])} failed, "
                     f"{len(summary['skipped'])} skipped")
    return summary


def _read_orders(reader, ledger, summary, stop_on_error):
    """{order_ref: order} from the rows, in first-seen order. A bad row fails its order; with
    stop_on_error it ends the reading and no order is booked."""
    orders = {}
    for line_no, row in enumerate(reader, start=FIRST_DATA_LINE):
        summary["rows"] += 1
        ref = _cell(row, "order_ref")
        if ref in summary["failed"] or _imported_before(ref, ledger, summary):
            continue
        try:
            _add_row(orders, ref, row)
        except ValidationError as exc:
            summary["failed"][ref] = f"line {line_no}: {exc}"
            orders.pop(ref, None)
            if stop_on_error:
                return {}
    return orders


def _imported_before(ref, ledger, summary):
    if ref not in ledger.imported_refs:
        return False
    if ref not in summary["skipped"]:
        summary["skipped"].append(ref)
    return True


def _add_row(orders, ref, row):
    """Add the row's line to its order, or raise ValidationError."""
    if not ref:
        raise ValidationError("no order_ref")
    item = check_line({**row, "qty": _quantity(row.get("qty"))}, trim_sku=True)
    try:
        placed = date.fromisoformat(_cell(row, "date"))
    except ValueError:
        raise ValidationError(f"bad date: {row.get('date')!r}") from None
    customer_id = _cell(row, "customer_id")
    order = orders.setdefault(ref, {"customer_id": customer_id, "name": _cell(row, "name"), "email": _cell(row, "email"),
                                    "code": _cell(row, "code") or None, "placed": placed, "lines": []})
    if order["customer_id"] != customer_id:
        raise ValidationError(f"the rows of {ref} name different customers")
    order["lines"].append({"sku": item.sku, "qty": item.qty, "price": item.unit_price})


def _cell(row, column):
    return (row.get(column) or "").strip()


def _quantity(cell):
    """A whole-number cell as an int; anything else as it is, for check_line to refuse."""
    return int(cell) if (cell or "").strip().isdigit() else cell


def _book_orders(ledger, orders, summary, stop_on_error):
    for ref, order in orders.items():
        try:
            _create_customer_if_new(ledger, order, summary)
            booked = ledger.place_order(order["customer_id"], order["lines"], order["code"], when=order["placed"])
        except LedgerError as exc:
            summary["failed"][ref] = str(exc)
            if stop_on_error:
                return
            continue
        ledger.imported_refs.add(ref)
        summary["imported"].append(booked.id)
        summary["value"] += booked.total


def _create_customer_if_new(ledger, order, summary):
    customer_id = order["customer_id"]
    if customer_id not in ledger.customers:
        ledger.add_customer(customer_id, order["name"] or customer_id, order["email"])
        summary["customers_created"].append(customer_id)
