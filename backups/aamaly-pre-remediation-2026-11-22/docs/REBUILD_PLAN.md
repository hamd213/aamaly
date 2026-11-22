# Greenfield Rebuild Plan

## Phase 0 — product and domain foundation
- Capture Hayati product requirements and known lessons.
- Establish domain invariants and test strategy.
- Keep this repository independent; no Hayati code, assets, keys, or data are copied.

## Phase 1 — app foundation
- React + TypeScript + Vite + Capacitor.
- Arabic/English localization with real RTL/LTR support.
- Premium design tokens, accessible components, responsive shell, navigation, light/dark themes.
- Unit test setup and CI quality gates.

## Phase 2 — trustworthy personal finance core
- Decimal-safe money and currency conversion.
- Accounts, transactions, journal entries, contacts, and statements.
- Property/commitment schedule identity and salary-cycle planning.
- Tests for accounting and duplicate prevention before UI rollout.

## Phase 3 — product modules
- Dashboard, budgets, receivables/payables, commitments, assets, goals, bills, family/life records, documents, and reports.
- Import/export and backup/restore.

## Phase 4 — optional services
- Auth and cloud sync with row-level isolation.
- AI assistant and receipt parsing behind a secure server boundary.
- Notifications and native device capabilities.

## Phase 5 — release
- Accessibility, security, regression and data migration review.
- iOS native project, device acceptance testing, and OTA pipeline.
- OTA may update web assets but cannot add native plugins or native entitlements; those require a new signed native build.

## Quality gates
- TypeScript strict mode.
- Unit and integration tests for every financial invariant.
- No secrets in source, build artifacts, or client-side variables.
- Build, lint, tests, and iOS configuration verified before any release claim.
