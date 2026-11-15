# Aamaly Product Specification

## Vision
Aamaly combines a personal finance workspace, private wealth overview, and life-management hub. It is a clean rebuild informed by Hayati's product exploration, not a source-code migration.

## Experience principles
- Arabic is the default language; English is supported from day one.
- Directionality is structural: RTL and LTR layouts must both work, not merely translated strings.
- Premium Modern visual language: deep evergreen, restrained warm gold, ivory surfaces, and a considered charcoal dark theme. Keep the interface calm and human-designed rather than a repeated template of identical cards.
- Mobile-first, thumb-friendly, accessible controls, meaningful empty states, and progressive disclosure.
- Local-first ownership and transparent backup/sync status.

## Navigation domains
- Home
- Money
- People & ledgers
- Commitments
- Wealth
- Goals
- Life
- Documents
- Assistant
- Reports
- Settings

## Feature requirements
### Home
A command center for liquid balances, monthly income/expenses, net worth, due items, recent transactions, active goals, and useful insights. Every number must drill into its source records.

### Money
Multiple accounts: bank, cash, savings, emergency reserve, credit card, receivable/payable control accounts, assets and liabilities. Each account has currency, opening balance, statement metadata where relevant, and a full activity ledger.

### Transactions and accounting
Support income, expense, transfer, cash withdrawal/deposit, card purchase/payment, money lent/borrowed, receivable/payable settlement, company expense paid personally, bank fees, and refunds. Use auditable journal entries and balanced postings. A transfer is not income or expense; cash withdrawal is not an expense; credit-card payment settles liability rather than recording a second expense.

### Budgets
Hierarchical categories and subcategories, per-currency limits, monthly and custom periods, actual vs planned, threshold alerts, and historical comparisons.

### People and ledgers
Individuals and companies with contact details, notes, currency-specific balances, statement view, transaction history, and settlement actions. Never mix balances of different currencies.

### Commitments and installments
Recurring obligations with frequency, due dates, individual installment amount/status, reminders, and optional asset link. Property schedules and general commitments must not create duplicate liabilities or duplicate cash-flow events. Store each installment explicitly; support a non-standard final installment and a distinct last-installment date.

### Salary-cycle planning
Keep expected salary date separate from actual receipt date. Allocate obligations to the salary cycle that funds them, rather than relying only on calendar month. Example: a payment due on November 1 may be assigned to the October salary cycle. Show planned vs paid.

### Wealth
Properties with unit identity, acquisition details, valuation, installment schedule, paid/outstanding amounts; gold by weight and karat with price assumptions and valuation date; other assets/liabilities; consolidated net worth with drill-down and valuation timestamps.

### Goals and savings
Targets, deadlines, contributions, linked accounts/transactions, and progress.

### Bills and reminders
Recurring utilities/services, expected amount, currency, due-day/date, payment state, and notification controls.

### Family and life records
Family members, important dates/events, and personal records managed by the user. Health records are optional and private, never inferred.

### Documents
Receipts and documents linked to transactions, assets, people, or commitments; search, preview, and export.

### Assistant
Context-grounded chat, receipt extraction, financial summaries, and proposed actions. Any action that changes financial data requires explicit user confirmation. The assistant must disclose when information is missing and must never claim it reviewed records it did not receive.

### Reports and portability
Account statements, cash-flow and budget reports, receivables/payables aging, asset/liability summary, CSV and spreadsheet-compatible exports, print-friendly reports, and complete JSON backup/restore with validation.

### Settings
Language, theme, base currency, exchange rates, gold prices, privacy, device permissions, optional sync, backup/restore, and app version.

## Explicitly deferred
Bank SMS ingestion and iOS Shortcuts automation were paused in the Hayati exploration; do not implement in the initial release without a new decision.
