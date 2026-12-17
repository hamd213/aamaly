# Aamaly — Personal Finance & Life Management

Aamaly is a personal finance, wealth, commitments, and life-management workspace. It brings accounts, income, expenses, budgets, installments, transfers, assets, savings goals, documents, and reports together in one place. Aamaly is focused on financial and personal administration; religious and worship features are outside the product scope.

The implementation is a from-scratch rebuild inspired by the product vision and requirements explored in Hayati — not a copy or fork of Hayati's source code.

## Product principles

- Arabic-first, with complete Arabic RTL and English LTR support from the first release.
- Premium, human-crafted interface: calm, distinctive, spacious, and purposeful; avoid generic AI-generated dashboard patterns.
- Light and dark themes.
- Local-first data ownership, explicit backup/restore, and optional cloud sync.
- Financial correctness before visual polish: validated calculations, auditable transactions, explicit currency handling, and tests for every critical rule.
- Mobile-first iOS experience, with web preview/development support.
- OTA web-content updates where supported; native plugin or entitlement changes still require a new native iOS build.

## Product areas

1. **Home / Life Command Center** — financial snapshot, upcoming commitments, recent activity, goals, reminders, and contextual insights.
2. **Money & Accounts** — bank, cash, savings, emergency funds, credit cards, balances, and account activity.
3. **Transactions** — income, expenses, transfers, cash movements, card purchases/payments, loans, repayments, refunds, and company expenses paid personally.
4. **Budgets** — categories/subcategories, monthly limits, utilization, warnings, and period comparisons.
5. **People & Ledgers** — people and companies, receivables/payables, individual statements, and settlement history.
6. **Commitments & Installments** — recurring obligations, property installments, schedules, due dates, paid/unpaid status, final installment amount, and links to the relevant property/unit. Avoid duplicate representation between property schedules and general commitments.
7. **Salary & Cash-flow Planning** — expected salary date and actual receipt, monthly salary cycle, and allocation of upcoming obligations to the correct salary cycle (e.g. a November 1 installment may belong to the October salary plan).
8. **Wealth & Assets** — properties, property valuation and outstanding balance, gold holdings and valuation, other assets/liabilities, and net worth.
9. **Goals & Savings** — targets, contributions, progress, and linked transactions.
10. **Bills & Reminders** — recurring bills, due dates, expected amounts, and notification preferences.
11. **Family & Life Records** — family members, important dates/events, and user-managed personal records.
12. **Health Records** — optional private logs and records, with explicit user control.
13. **Documents** — attach, organize, search, and export documents/receipts.
14. **AI Assistant** — contextual Q&A grounded in the user's actual app data, receipt extraction, suggested actions requiring user confirmation, and proactive reviews. Never claim to have audited data that was not supplied.
15. **Reports & Data Portability** — statements, CSV/Excel-compatible exports, printable reports, and full JSON backup/restore.
16. **Settings & Security** — language, theme, base currency, exchange rates, gold prices, privacy, sync, device permissions, backup/restore, and app information.

## Financial correctness requirements

- Use decimal-safe monetary arithmetic; do not use floating-point accumulation for ledger balances.
- Preserve transaction currency and reporting/base-currency valuation separately.
- Transfers and cash withdrawals/deposits must not be misclassified as income or expense.
- Double-entry postings must balance per currency and must be immutable/auditable; edits and deletions use controlled reversals.
- Receivable/payable balances must be tied to a counterparty and currency.
- Every installment has its own amount and due date; the final installment may differ from regular installments.
- Property installment schedules and general commitments must have a single source of truth and must never double-count.
- Salary-cycle planning must distinguish expected salary from actual receipt and map obligations to the intended pay cycle.
- Empty or missing records are not evidence that a liability or obligation does not exist.
- Valuation calculations must show the exchange rate/price source and last-updated date.

## Engineering direction

The implementation is greenfield. Hayati is a reference for requirements and lessons learned only; do not copy its components, stylesheets, state management, accounting engine, storage layer, or backend code. Define domain models and business rules first, isolate domain logic from UI, and add automated tests before wiring screens to persistence.

## Delivery approach

Build in verified increments:
1. Product specification and domain model.
2. Core app shell, localization, design tokens, navigation, and accessible responsive UI.
3. Local-first data layer and validated finance/accounting domain.
4. Finance, commitments, assets, goals, and life modules.
5. Assistant and optional cloud services.
6. Automated tests, security review, iOS build configuration, and OTA pipeline.

No production data, API secrets, or Hayati credentials are copied into this repository.
