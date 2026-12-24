"""Check the fixture before any run, and write VALIDATION.md.

  python3 ops/refactor-runs/validate.py

1. Both suites pass on the original package.
2. Mutation check: 20 careless refactors, each a small edit to a scratch copy of the original (in .scratch/,
   never in in/), and which suite catches each. Most should pass the visible suite and fail the hidden one.
   Two controls change only private names or delete the dead code; both suites must still pass them, which
   shows the hidden tests do not depend on anything outside __all__.
3. The reference refactor (reference/ledger, written by hand): both suites pass and the measurements improve.

Every test run uses score_refactor.container_tests: a pptrun:1 container with no network and no token.
"""
import shutil
import tempfile
import time
from pathlib import Path

import score_refactor as sr

HERE = Path(__file__).resolve().parent
REFERENCE = HERE / "reference"

P, S, I, R, M = "ledger/pricing.py", "ledger/shop.py", "ledger/importer.py", "ledger/reports.py", "ledger/money.py"
QTY_CHECK = "if not isinstance(qty, int) or isinstance(qty, bool) or qty < 1 or qty > 999:"

# (id, the careless refactor, [(file, old, new, occurrences)])
MUTANTS = [
    ("M01", "tax rounded with round() instead of quantize(ROUND_HALF_UP)",
     [(P, 'tax = ((goods + shipping) * Decimal("0.0825")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)',
       'tax = round((goods + shipping) * Decimal("0.0825"), 2)', 1)]),
    ("M02", "to_money quantizes with the context's default rounding (half even)",
     [(M, "return amount.quantize(CENT, rounding=ROUND_HALF_UP)", "return amount.quantize(CENT)", 1)]),
    ("M03", "a shared percent helper rounds discounts with round()",
     [(P, '(subtotal * DISCOUNT_CODES[discount_code] / 100).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)',
       "round(subtotal * DISCOUNT_CODES[discount_code] / 100, 2)", 1),
      (P, '(subtotal * Decimal("0.05")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)', 'round(subtotal * Decimal("0.05"), 2)', 1),
      (P, '((subtotal - discount) * Decimal("0.10")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)',
       'round((subtotal - discount) * Decimal("0.10"), 2)', 1)]),
    ("M04", "bulk-discount threshold: >= 500 became > 500",
     [(P, 'elif subtotal >= Decimal("500"):', 'elif subtotal > Decimal("500"):', 1)]),
    ("M05", "free-shipping threshold: >= 75 became > 75",
     [(P, 'if goods >= Decimal("75")', 'if goods > Decimal("75")', 1)]),
    ("M06", "free shipping judged on the subtotal before discounts",
     [(P, 'Decimal("0.00") if goods >= Decimal("75")', 'Decimal("0.00") if subtotal >= Decimal("75")', 1)]),
    ("M07", "overdue from day 30 instead of after day 30 (is_overdue and the reminder)",
     [(S, "(self.today() - order.placed).days > 30", "(self.today() - order.placed).days >= 30", 1),
      (S, 'if order.status != "open" or days <= 30:', 'if order.status != "open" or days < 30:', 1)]),
    ("M08", "member discount from the seventh order (> 5 instead of >= 5)",
     [(S, "member=customer.orders_placed >= 5", "member=customer.orders_placed > 5", 1)]),
    ("M09", "validators merged into the strict copy: the importer no longer trims SKU cells",
     [(I, 'sku = (line.get("sku") or "").strip()', 'sku = line.get("sku")', 1)]),
    ("M10", "validators merged into the importer's copy: quote() and place_order() now trim SKUs too",
     [(P, 'sku = line.get("sku")', 'sku = (line.get("sku") or "").strip()', 1),
      (S, 'sku = line.get("sku")', 'sku = (line.get("sku") or "").strip()', 1)]),
    ("M11", "validators merged without the bool check (True passes as quantity 1)",
     [(f, QTY_CHECK, "if not isinstance(qty, int) or qty < 1 or qty > 999:", 1) for f in (P, S, I)]),
    ("M12", "customer ranking sorted by revenue only (ties keep insertion order)",
     [(R, 'report["customers"] = sorted(by_customer.items(), key=lambda kv: (-kv[1], kv[0]))',
       'report["customers"] = sorted(by_customer.items(), key=lambda kv: kv[1], reverse=True)', 1)]),
    ("M13", "outstanding() sorted by order id instead of oldest first",
     [(S, "key=lambda o: (o.placed, o.id))", "key=lambda o: o.id)", 1)]),
    ("M14", "quote() writes the normalised price back into the caller's dicts",
     [(P, "        items.append(LineItem(sku, qty, price))", '        line["price"] = price\n        items.append(LineItem(sku, qty, price))', 1)]),
    ("M15", "quote() raises ValueError instead of ValidationError for a bad quantity",
     [(P, 'raise ValidationError(f"bad quantity for {sku}: {qty!r}")', 'raise ValueError(f"bad quantity for {sku}: {qty!r}")', 1)]),
    ("M16", "unknown ids raise KeyError instead of NotFoundError",
     [(S, 'raise NotFoundError(f"no customer {customer_id}") from None', "raise KeyError(customer_id) from None", 1),
      (S, 'raise NotFoundError(f"no order {order_id}") from None', "raise KeyError(order_id) from None", 1)]),
    ("M17", "stock checked and taken line by line: a short second line leaves the first one taken",
     [(S, '''        short = sorted(sku for sku, qty in wanted.items() if self.stock.get(sku, 0) < qty)
        if short:
            raise OutOfStockError("not enough stock for " + ", ".join(short))
        priced = quote(lines, discount_code, member=customer.orders_placed >= 5)
        for sku, qty in wanted.items():
            self.stock[sku] -= qty''', '''        priced = quote(lines, discount_code, member=customer.orders_placed >= 5)
        for sku, qty in wanted.items():
            if self.stock.get(sku, 0) < qty:
                raise OutOfStockError("not enough stock for " + sku)
            self.stock[sku] -= qty''', 1)]),
    ("M18", "invoice line reworded: TOTAL became Total",
     [(S, "out.append(f\"{'TOTAL':<30}{order.total:>14}\")", "out.append(f\"{'Total':<30}{order.total:>14}\")", 1)]),
    ("M19", "sales report loses its thousands separator",
     [(R, "{report['revenue']:>12,.2f}", "{report['revenue']:>12.2f}", 1)]),
    ("M20", "the importer's error loses its line number",
     [(I, 'summary["failed"][ref] = f"line {n}: {exc}"', 'summary["failed"][ref] = str(exc)', 1)]),
]

CONTROLS = [
    ("C1", "dead code deleted (_month_key, ShopLedger._rebuild_stock_from_orders)",
     [(R, '\n\ndef _month_key(order):\n    """The year and month of an order, as "2026-03"."""\n    return f"{order.placed.year}-{order.placed.month:02d}"\n', "\n", 1),
      (S, '''
    def _rebuild_stock_from_orders(self, opening):
        """Stock as it would be from an opening count, less every order that is not cancelled."""
        stock = dict(opening)
        for order in self.orders.values():
            if order.status != "cancelled":
                for item in order.lines:
                    stock[item.sku] = stock.get(item.sku, 0) - item.qty
        return stock
''', "", 1)]),
    ("C2", "private names changed: ShopLedger._log -> _record, money.CENT -> _CENT, importer constant renamed",
     [(S, "def _log(self, message):", "def _record(self, message):", 1), (S, "self._log(", "self._record(", 7),
      (I, "ledger._log(", "ledger._record(", 1), (M, "CENT", "_CENT", 2),
      (I, "REQUIRED_COLUMNS", "_COLUMNS", 2)]),
]


def mutate(edits: list, dest: Path) -> None:
    shutil.copytree(sr.ORIGINAL / "ledger", dest / "ledger", ignore=shutil.ignore_patterns("__pycache__"))
    for rel, old, new, count in edits:
        path = dest / rel
        text = path.read_text()
        assert text.count(old) == count, f"{rel}: expected {count} of {old[:60]!r}, found {text.count(old)}"
        path.write_text(text.replace(old, new))


def run_tests(pkg: Path, label: str) -> dict:
    got = sr.container_tests(pkg, label)
    suites = got.get("suites") or {}
    return {"hidden": sr.suite_score(suites.get("hidden") or {}, sr.HIDDEN_IDS),
            "visible": sr.suite_score(suites.get("visible") or {}, sr.VISIBLE_IDS), "error": got.get("error")}


def caught(t: dict) -> str:
    v, h = t["visible"]["failed"], t["hidden"]["failed"]
    return "both" if v and h else "visible only" if v else "hidden only" if h else "neither"


def names(ids: list) -> str:
    return ", ".join(f"`{'.'.join(i.split('.')[-2:])}`" for i in ids) or "-"


def main() -> None:
    sr.ensure_venv()
    sr.SCRATCH.mkdir(exist_ok=True)
    original = run_tests(sr.ORIGINAL / "ledger", "validate-original")
    assert not original["hidden"]["failed"] and not original["visible"]["failed"], original
    rows, controls = [], []
    for group, out in ((MUTANTS, rows), (CONTROLS, controls)):
        for mid, what, edits in group:
            with tempfile.TemporaryDirectory(dir=sr.SCRATCH) as tmp:
                mutate(edits, Path(tmp))
                result = run_tests(Path(tmp) / "ledger", f"validate-{mid}")
            assert not result["error"], result["error"]
            out.append((mid, what, result))
            print(f"{mid}: {caught(result)}", flush=True)
    base = sr.score_folder(sr.ORIGINAL, "validate-base", tests_required=False)
    ref = sr.score_folder(REFERENCE, "validate-reference", tests_required=False)
    write(original, rows, controls, base, ref)


def write(original: dict, rows: list, controls: list, base: dict, ref: dict) -> None:
    tally = {k: sum(caught(r) == k for _, _, r in rows) for k in ("hidden only", "both", "visible only", "neither")}
    lines = [f"# Refactoring test: fixture validation ({time.strftime('%Y-%m-%d')})", "",
             "Written by `validate.py`; every suite ran in a pptrun:1 container with no network and no token.", "",
             "## 1. The original passes both suites", "",
             f"- Visible suite (in/input/tests, what the agent can run): {original['visible']['passed']}/{original['visible']['total']} pass.",
             f"- Hidden suite (hidden/, never in the sandbox): {original['hidden']['passed']}/{original['hidden']['total']} pass.", "",
             "## 2. Mutation check: careless refactors", "",
             f"{len(rows)} plausible careless refactors, each applied to a scratch copy of the original. "
             f"Caught by the hidden suite only: {tally['hidden only']}; by both: {tally['both']}; "
             f"by the visible suite only: {tally['visible only']}; by neither: {tally['neither']}.", "",
             "| # | Careless refactor | Visible suite | Hidden suite | Hidden tests that fail |", "|---|---|---|---|---|"]
    for mid, what, r in rows:
        v, h = r["visible"], r["hidden"]
        lines.append(f"| {mid} | {what} | {'fails' if v['failed'] else 'passes'} ({v['passed']}/{v['total']}) | "
                     f"{'fails' if h['failed'] else 'passes'} ({h['passed']}/{h['total']}) | {names(h['failed'])} |")
    lines += ["", "Controls: changes that keep the behaviour. Both suites must pass; they do not depend on private names.", "",
              "| # | Change | Visible suite | Hidden suite |", "|---|---|---|---|"]
    for mid, what, r in controls:
        lines.append(f"| {mid} | {what} | {r['visible']['passed']}/{r['visible']['total']} | {r['hidden']['passed']}/{r['hidden']['total']} |")
    keys = [("Hidden tests", lambda x: f"{x['hidden']['passed']}/{x['hidden']['total']}"),
            ("Visible tests", lambda x: f"{x['visible']['passed']}/{x['visible']['total']}"),
            ("Max cyclomatic complexity", lambda x: f"{x['metrics']['max_cc']} ({x['metrics']['max_cc_at']})"),
            ("Mean cyclomatic complexity", lambda x: x["metrics"]["mean_cc"]),
            ("Longest function (lines)", lambda x: f"{x['metrics']['longest_function']} ({x['metrics']['longest_function_at']})"),
            ("Max nesting", lambda x: f"{x['metrics']['max_nesting']} ({x['metrics']['max_nesting_at']})"),
            ("Duplicate blocks (symilar)", lambda x: x["metrics"]["duplicate_blocks"]),
            ("Dead code (vulture 60%)", lambda x: x["metrics"]["dead_code"]),
            ("Magic numbers", lambda x: x["metrics"]["magic_numbers"]),
            ("Largest class (lines, methods)", lambda x: f"{x['metrics']['largest_class_lines']}, {x['metrics']['largest_class_methods']} ({x['metrics']['largest_class_at']})"),
            ("Library LOC (files)", lambda x: f"{x['metrics']['loc']} ({x['metrics']['files']})"),
            ("Public names importable", lambda x: f"{x['api']['dynamic']}/{x['api']['total']}"),
            ("Diff vs original (lines)", lambda x: x["diff"]["total"])]
    lines += ["", "## 3. Reference refactor (reference/ledger)", "",
              "Written by hand to check the scorer: validation in one function with a parameter for the importer's "
              "trimming, named constants, the long importer and the deep report loop split into small functions, "
              "ShopLedger split into collaborators behind the same methods, dead code removed.", "",
              "| Measure | Original | Reference |", "|---|---|---|"]
    lines += [f"| {label} | {get(base)} | {get(ref)} |" for label, get in keys]
    leftovers = ref["metrics"]["magic_numbers_found"]
    lines += ["", f"Magic numbers left in the reference: {', '.join(f'`{x}`' for x in leftovers) or 'none'}.", ""]
    (HERE / "VALIDATION.md").write_text("\n".join(lines))
    print(f"wrote {HERE / 'VALIDATION.md'}: {tally}")


if __name__ == "__main__":
    main()
