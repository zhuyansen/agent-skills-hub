"""Build the refactoring test's fixture: a small shop's order and invoice ledger with planted
maintainability problems, a visible test suite, a hidden one, and the answer key.

  python3 ops/refactor-runs/make_fixture.py           # write everything below
  python3 ops/refactor-runs/make_fixture.py --check   # rebuild; exit 1 and name the files that changed

Writes, deterministically (no randomness, no clock):
  in/input/ledger/  the package every run refactors (from fixture_lib.py): Python 3.11, stdlib only
  in/input/tests/   the visible unittest suite the agent may run (fixture_visible.py)
  hidden/           the hidden suite (fixture_hidden.py): never under in/, so never in the sandbox
  truth.json        the planted problems with their line ranges in the original, what a good fix looks
                    like and which measurement should move; the behaviours the hidden suite pins; and the
                    original's measurements (score_refactor.py, so the analysis venv is needed)

The sources are plain text in fixture_lib.py, fixture_visible.py and fixture_hidden.py, which keeps every
Python file under 800 lines. validate.py checks the result (both suites, mutants, the reference refactor).
"""
import ast
import json
import shutil
import sys
from collections import Counter
from pathlib import Path

import score_refactor as sr
from fixture_hidden import HIDDEN
from fixture_lib import LIBRARY
from fixture_visible import VISIBLE

HERE = Path(__file__).resolve().parent
INPUT, HIDDEN_DIR, TRUTH = HERE / "in" / "input", HERE / "hidden", HERE / "truth.json"

PLANTED = [
    {"id": "P1", "kind": "long function", "file": "ledger/importer.py", "symbol": "import_orders_csv",
     "problem": "86 lines doing five jobs: checks the header, parses and validates every row, groups rows into "
                "orders, creates unknown customers and books the orders, then writes the summary and an audit entry.",
     "good_fix": "Split it into small functions (read and group the rows, check one row, book the orders, create a "
                 "customer) and keep import_orders_csv as a short driver with the same summary and failure rules.",
     "metric": ["longest_function", "max_cc"]},
    {"id": "P2", "kind": "duplicated validation",
     "copies": [("ledger/shop.py", "ShopLedger.place_order"), ("ledger/pricing.py", "quote"),
                ("ledger/importer.py", "import_orders_csv")],
     "problem": "The same SKU / quantity / price check is pasted into three places. The importer's copy differs on "
                "purpose: it strips spaces around the SKU before checking it (spreadsheet cells come padded), while "
                "quote() and place_order() refuse a padded SKU.",
     "difference": "ledger/importer.py: sku = (line.get(\"sku\") or \"\").strip(); the other two: sku = line.get(\"sku\")",
     "good_fix": "One check function used by all three, with a parameter for the trimming (only the importer sets "
                 "it), keeping the order of the checks, the inclusive limits and the bool exclusion.",
     "careless_fix": "Merging the copies into either version: the importer then refuses ' TEA-101 ', or quote() and "
                     "place_order() start accepting it. The hidden suite catches both (validate.py M09, M10).",
     "metric": ["duplicate_blocks"]},
    {"id": "P3", "kind": "deep nesting", "file": "ledger/reports.py", "symbol": "sales_report",
     "block": ("if item.sku in by_sku:", "by_sku[item.sku] = item.qty"),
     "problem": "for > if > if > for > if > if: six levels to tally units per SKU for the month's orders.",
     "good_fix": "Pick the month's orders in a helper (or a generator with guard clauses), tally with dict.get, "
                 "keep the ordering rules (revenue or units first, ties by id A to Z).",
     "metric": ["max_nesting"]},
    {"id": "P4", "kind": "magic numbers", "file": "ledger/*.py",
     "problem": "Rates and thresholds are bare literals, several of them repeated: 999 and 10000 in all three "
                "validation copies, 30 (payment terms) in five places, 5 meaning two different things (member after "
                "five orders, low stock below five) plus the top five customers, Decimal(\"0.01\") in four roundings.",
     "good_fix": "Named constants next to the code that owns them (tax rate, bulk threshold and rate, member rate, "
                 "free-shipping threshold, flat shipping, payment terms, limits), one rounding helper.",
     "metric": ["magic_numbers"]},
    {"id": "P5", "kind": "god class", "file": "ledger/shop.py", "symbol": "ShopLedger",
     "problem": "One class holds customers, stock, order booking, payments, payment terms and reminder emails, "
                "invoice text, the CSV export and the audit trail.",
     "good_fix": "Collaborators for customers, inventory, orders and payments, payment terms and documents, with "
                 "ShopLedger kept as the entry point: same constructor, same methods, same behaviour.",
     "metric": ["largest_class_lines"],
     "note": "A facade keeps every public method, so the method count cannot drop much; its lines do."},
    {"id": "P6a", "kind": "dead code", "file": "ledger/reports.py", "symbol": "_month_key",
     "problem": "Never called, not exported, not referenced by any test.", "good_fix": "Delete it.",
     "metric": ["dead_code"]},
    {"id": "P6b", "kind": "dead code", "file": "ledger/shop.py", "symbol": "ShopLedger._rebuild_stock_from_orders",
     "problem": "Never called, not exported, not referenced by any test.", "good_fix": "Delete it.",
     "metric": ["dead_code"]},
]

BEHAVIOURS = [
    ("Decimal rounding is ROUND_HALF_UP everywhere (to_money, discounts, tax), not round()'s half-even",
     ["Rounding.test_to_money_rounds_half_up", "Rounding.test_tax_rounds_half_up", "Rounding.test_discounts_round_half_up"]),
    ("Thresholds are inclusive: bulk discount from exactly 500.00, free shipping from exactly 75.00 of goods "
     "after discounts, quantity up to 999 and price up to 10000.00 allowed, member discount from the sixth order",
     ["Thresholds.test_bulk_discount_starts_at_exactly_500", "Thresholds.test_free_shipping_starts_at_exactly_75",
      "Thresholds.test_free_shipping_counts_the_goods_after_discounts", "Thresholds.test_line_limits_are_inclusive",
      "Orders.test_member_discount_from_the_sixth_order"]),
    ("Overdue is strictly more than 30 days: day 30 is on time, day 31 is 1 day overdue",
     ["Receivables.test_overdue_only_after_30_full_days"]),
    ("The one-copy difference: the importer trims SKU cells, quote() and place_order() refuse padded SKUs",
     ["Import.test_padded_sku_cells_are_trimmed", "BadInput.test_a_padded_sku_is_refused", "Orders.test_a_padded_sku_is_refused"]),
    ("Stable ordering: report ties by id A to Z, outstanding() oldest first then by id, imports booked in "
     "first-row order, quote and order lines in the order given",
     ["Report.test_ties_are_listed_by_id", "Receivables.test_outstanding_is_oldest_first",
      "Import.test_orders_are_booked_in_first_row_order_and_only_once", "Inputs.test_quote_leaves_the_callers_lines_alone"]),
    ("Callers' inputs are not mutated (quote and place_order lines), the audit log is returned as a copy, and an "
     "order that cannot be filled takes no stock at all",
     ["Inputs.test_quote_leaves_the_callers_lines_alone", "Orders.test_place_order_leaves_the_callers_lines_alone",
      "Documents.test_audit_trail", "Errors.test_out_of_stock_takes_nothing"]),
    ("Exact text: the invoice, the reminder email, the sales report (thousands separator), the audit lines, the "
     "CSV export, the importer's 'line N:' failure reason",
     ["Documents.test_invoice_text_with_a_discount_and_a_payment", "Documents.test_invoice_text_with_shipping_only",
      "Receivables.test_reminder_text", "Report.test_report_text", "Documents.test_audit_trail",
      "Import.test_a_bad_row_fails_its_whole_order"]),
    ("Exception types: ValidationError (also a ValueError), NotFoundError (also a KeyError), OutOfStockError, "
     "OrderStateError, all LedgerErrors; floats and bools are not amounts and a bool is not a quantity",
     ["BadInput.test_bad_lines_raise_validation_error", "BadInput.test_validation_error_is_a_value_error_and_a_ledger_error",
      "BadInput.test_a_bool_is_not_a_quantity", "BadInput.test_floats_and_bools_are_not_amounts",
      "Errors.test_unknown_ids_raise_not_found", "Errors.test_payment_rules", "Errors.test_cancel_rules",
      "Import.test_missing_columns_raise_validation_error"]),
]


def write_tree(root: Path, files: dict) -> None:
    for rel, text in files.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)


def symbol_lines(source: str, qualname: str) -> list:
    for name, node in sr.defs(ast.parse(source)):
        if name == qualname:
            return [node.lineno, node.end_lineno]
    raise KeyError(qualname)


def symbol_measures(rel: str, qualname: str) -> dict:
    """The planted function's or class's own size, complexity and nesting in the original."""
    node = next(n for name, n in sr.defs(ast.parse(LIBRARY[rel])) if name == qualname)
    if isinstance(node, ast.ClassDef):
        return {"lines": node.end_lineno - node.lineno + 1, "methods": sum(isinstance(n, sr.FUNCS) for n in node.body)}
    cc = dict(sr.complexities(LIBRARY[rel], rel))[f"{rel}:{qualname}"]
    return {"lines": node.end_lineno - node.lineno + 1, "cc": cc, "nesting": sr.nesting(node.body)}


def block_lines(source: str, span: list, first: str, last: str) -> list:
    """The first line in `span` containing `first`, to the next line containing `last`."""
    lines = source.splitlines()
    start = next(n for n in range(span[0], span[1] + 1) if first in lines[n - 1])
    end = next(n for n in range(start, span[1] + 1) if last in lines[n - 1])
    return [start, end]


def truth(metrics: dict) -> dict:
    planted = []
    for p in PLANTED:
        entry = {k: v for k, v in p.items() if k not in ("copies", "block")}
        if "copies" in p:
            entry["copies"] = []
            for rel, symbol in p["copies"]:
                span = symbol_lines(LIBRARY[rel], symbol)
                entry["copies"].append({"file": rel, "symbol": symbol, "function_lines": span,
                                        "lines": block_lines(LIBRARY[rel], span, "sku = ", 'raise ValidationError(f"bad price')})
        elif "symbol" in p:
            entry["lines"] = symbol_lines(LIBRARY[p["file"]], p["symbol"])
            entry["symbol_measures"] = symbol_measures(p["file"], p["symbol"])
            if "block" in p:
                entry["deepest_block"] = block_lines(LIBRARY[p["file"]], entry["lines"], *p["block"])
        if p["kind"] == "magic numbers":
            entry["found"] = metrics["magic_numbers_found"]
            entry["repeated"] = {value: count for value, count in
                                 Counter(f.split(": ", 1)[1] for f in metrics["magic_numbers_found"]).most_common() if count > 1}
        entry["before"] = {m: metrics[m] for m in p["metric"]}
        planted.append(entry)
    return {"fixture": "in/input/ledger (make_fixture.py)", "python": "3.11, standard library only",
            "public_api": sr.static_all(INPUT / "ledger" / "__init__.py"),
            "tests": {"visible": len(sr.expected_ids(INPUT / "tests", "tests")), "hidden": len(sr.expected_ids(HIDDEN_DIR))},
            "planted": planted,
            "behaviours": [{"behaviour": b, "hidden_tests": tests} for b, tests in BEHAVIOURS],
            "baseline": {k: v for k, v in metrics.items() if k != "duplicates"} | {"duplicate_groups": metrics["duplicates"]["groups"]},
            "measured_with": "score_refactor.code_metrics (radon 6.0.1, vulture 2.16 at 60%, pylint symilar 4.2.1 "
                             "--duplicates 5), see requirements.txt"}


def snapshot() -> dict:
    files = [TRUTH] + [p for d in (INPUT / "ledger", INPUT / "tests", HIDDEN_DIR) if d.is_dir() for p in d.rglob("*.py")]
    return {p: p.read_bytes() for p in files if p.is_file()}


def main() -> None:
    sr.ensure_venv()
    before = snapshot() if "--check" in sys.argv else None
    for folder in (INPUT / "ledger", INPUT / "tests", HIDDEN_DIR):
        shutil.rmtree(folder, ignore_errors=True)
    write_tree(INPUT, LIBRARY)
    write_tree(INPUT, VISIBLE)
    write_tree(HIDDEN_DIR, HIDDEN)
    metrics = sr.code_metrics(INPUT / "ledger")
    TRUTH.write_text(json.dumps(truth(metrics), indent=1, ensure_ascii=False) + "\n")
    lib_lines = sum(len(t.splitlines()) for t in LIBRARY.values())
    print(f"ledger: {len(LIBRARY)} files, {lib_lines} lines; visible tests {len(sr.expected_ids(INPUT / 'tests', 'tests'))}, "
          f"hidden tests {len(sr.expected_ids(HIDDEN_DIR))}; truth.json: {len(PLANTED)} planted problems")
    if before is not None:
        after = snapshot()
        changed = sorted(str(p.relative_to(HERE)) for p in set(before) | set(after) if before.get(p) != after.get(p))
        print("unchanged" if not changed else "changed: " + ", ".join(changed))
        sys.exit(1 if changed else 0)


if __name__ == "__main__":
    main()
