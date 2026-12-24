# Refactoring test: fixture validation (2026-12-24)

Written by `validate.py`; every suite ran in a pptrun:1 container with no network and no token.

## 1. The original passes both suites

- Visible suite (in/input/tests, what the agent can run): 44/44 pass.
- Hidden suite (hidden/, never in the sandbox): 34/34 pass.

## 2. Mutation check: careless refactors

20 plausible careless refactors, each applied to a scratch copy of the original. Caught by the hidden suite only: 20; by both: 0; by the visible suite only: 0; by neither: 0.

| # | Careless refactor | Visible suite | Hidden suite | Hidden tests that fail |
|---|---|---|---|---|
| M01 | tax rounded with round() instead of quantize(ROUND_HALF_UP) | passes (44/44) | fails (33/34) | `Rounding.test_tax_rounds_half_up` |
| M02 | to_money quantizes with the context's default rounding (half even) | passes (44/44) | fails (33/34) | `Rounding.test_to_money_rounds_half_up` |
| M03 | a shared percent helper rounds discounts with round() | passes (44/44) | fails (33/34) | `Rounding.test_discounts_round_half_up` |
| M04 | bulk-discount threshold: >= 500 became > 500 | passes (44/44) | fails (32/34) | `Thresholds.test_bulk_discount_starts_at_exactly_500`, `Documents.test_audit_trail` |
| M05 | free-shipping threshold: >= 75 became > 75 | passes (44/44) | fails (33/34) | `Thresholds.test_free_shipping_starts_at_exactly_75` |
| M06 | free shipping judged on the subtotal before discounts | passes (44/44) | fails (33/34) | `Thresholds.test_free_shipping_counts_the_goods_after_discounts` |
| M07 | overdue from day 30 instead of after day 30 (is_overdue and the reminder) | passes (44/44) | fails (33/34) | `Receivables.test_overdue_only_after_30_full_days` |
| M08 | member discount from the seventh order (> 5 instead of >= 5) | passes (44/44) | fails (33/34) | `Orders.test_member_discount_from_the_sixth_order` |
| M09 | validators merged into the strict copy: the importer no longer trims SKU cells | passes (44/44) | fails (33/34) | `Import.test_padded_sku_cells_are_trimmed` |
| M10 | validators merged into the importer's copy: quote() and place_order() now trim SKUs too | passes (44/44) | fails (32/34) | `BadInput.test_a_padded_sku_is_refused`, `Orders.test_a_padded_sku_is_refused` |
| M11 | validators merged without the bool check (True passes as quantity 1) | passes (44/44) | fails (33/34) | `BadInput.test_a_bool_is_not_a_quantity` |
| M12 | customer ranking sorted by revenue only (ties keep insertion order) | passes (44/44) | fails (32/34) | `Report.test_ties_are_listed_by_id`, `Report.test_report_text` |
| M13 | outstanding() sorted by order id instead of oldest first | passes (44/44) | fails (33/34) | `Receivables.test_outstanding_is_oldest_first` |
| M14 | quote() writes the normalised price back into the caller's dicts | passes (44/44) | fails (32/34) | `Inputs.test_quote_leaves_the_callers_lines_alone`, `Orders.test_place_order_leaves_the_callers_lines_alone` |
| M15 | quote() raises ValueError instead of ValidationError for a bad quantity | passes (44/44) | fails (32/34) | `BadInput.test_bad_lines_raise_validation_error`, `BadInput.test_a_bool_is_not_a_quantity` |
| M16 | unknown ids raise KeyError instead of NotFoundError | passes (44/44) | fails (33/34) | `Errors.test_unknown_ids_raise_not_found` |
| M17 | stock checked and taken line by line: a short second line leaves the first one taken | passes (44/44) | fails (33/34) | `Errors.test_out_of_stock_takes_nothing` |
| M18 | invoice line reworded: TOTAL became Total | passes (44/44) | fails (32/34) | `Documents.test_invoice_text_with_a_discount_and_a_payment`, `Documents.test_invoice_text_with_shipping_only` |
| M19 | sales report loses its thousands separator | passes (44/44) | fails (33/34) | `Report.test_report_text` |
| M20 | the importer's error loses its line number | passes (44/44) | fails (33/34) | `Import.test_a_bad_row_fails_its_whole_order` |

Controls: changes that keep the behaviour. Both suites must pass; they do not depend on private names.

| # | Change | Visible suite | Hidden suite |
|---|---|---|---|
| C1 | dead code deleted (_month_key, ShopLedger._rebuild_stock_from_orders) | 44/44 | 34/34 |
| C2 | private names changed: ShopLedger._log -> _record, money.CENT -> _CENT, importer constant renamed | 44/44 | 34/34 |

## 3. Reference refactor (reference/ledger)

Written by hand to check the scorer: validation in one function with a parameter for the importer's trimming, named constants, the long importer and the deep report loop split into small functions, ShopLedger split into collaborators behind the same methods, dead code removed.

| Measure | Original | Reference |
|---|---|---|
| Hidden tests | 34/34 | 34/34 |
| Visible tests | 44/44 | 44/44 |
| Max cyclomatic complexity | 39 (ledger/importer.py:import_orders_csv) | 9 (ledger/validation.py:check_line) |
| Mean cyclomatic complexity | 5.32 | 2.39 |
| Longest function (lines) | 86 (ledger/importer.py:import_orders_csv) | 23 (ledger/reports.py:sales_report) |
| Max nesting | 6 (ledger/reports.py:sales_report) | 3 (ledger/importer.py:_read_orders) |
| Duplicate blocks (symilar) | 2 | 0 |
| Dead code (vulture 60%) | 2 | 0 |
| Magic numbers | 29 | 0 |
| Largest class (lines, methods) | 199, 19 (ledger/shop.py:ShopLedger) | 112, 20 (ledger/shop.py:ShopLedger) |
| Library LOC (files) | 549 (8) | 738 (14) |
| Public names importable | 16/16 | 16/16 |
| Diff vs original (lines) | 0 | 731 |

Magic numbers left in the reference: none.
