# Domain Rules and Invariants

These rules are acceptance criteria, not UI suggestions.

1. Monetary values use decimal-safe arithmetic (integer minor units or a decimal library). No floating-point summation for balances.
2. Every amount retains its transaction currency. Base-currency valuation is a separate derived value with a recorded exchange rate and valuation timestamp.
3. Journal entries balance per currency. Posting is atomic: either all lines and account effects are saved, or none are.
4. Posted transactions are not silently mutated. Corrections use reversal/replacement entries with an audit trail.
5. Transfers, cash withdrawals and cash deposits move value between accounts; they do not affect income/expense totals.
6. A credit-card purchase records expense and card liability once. A card payment reduces liability and cash/bank, without duplicating the expense.
7. Receivable/payable movements require a counterparty and matching currency. Settlements reduce the correct counterparty balance.
8. A company expense paid personally creates a recoverable amount from the company unless explicitly classified otherwise.
9. Each installment stores its own due date, amount, currency, status and paid date. The final installment is not assumed equal to the regular amount.
10. Property installments and general commitments have one canonical schedule/event identity. They must not be counted twice in liabilities, cash-flow plans, or reminders.
11. Expected salary and actual salary receipt are separate facts. Salary-cycle assignment is explicit and can differ from the calendar month of an installment.
12. Missing or empty data is unknown, not proof that no debt/commitment exists.
13. Net worth includes only correctly classified assets and liabilities; avoid counting both a property outstanding schedule and the same loan liability twice.
14. Every valuation displays its source/assumption and last-updated date.
15. Backup restore validates schema/version and previews conflicts before replacing existing data.
16. Local guest data and authenticated account data are isolated. Cloud sync is optional and must be protected by row-level authorization.
17. Sensitive records are private by default; no health/family content is sent to an AI service unless the user explicitly invokes a feature that needs it and the data scope is disclosed.
18. All dates are stored in a consistent canonical format and rendered using the selected locale/time zone.
