# Aamaly UX Foundation

This document is the implementation contract for the visual and interaction layer. It complements PRODUCT_SPEC.md and DOMAIN_RULES.md; it does not claim that unfinished modules are production-ready.

## Visual direction

Aamaly should feel like a considered personal-finance product, not a generic admin dashboard.

- **Character:** calm, confident, warm, private, and practical.
- **Core palette:** evergreen and teal for trust and primary actions; restrained brass/gold for emphasis; warm ivory for light surfaces; deep green-charcoal for dark surfaces.
- **Typography:** Cairo for Arabic-first screens, with a legible system fallback. Keep headings purposeful and body copy comfortable on phone screens.
- **Composition:** use varied page layouts based on the task. Do not force every module into the same grid of identical cards.
- **Density:** show the next useful decision first; place advanced fields behind progressive disclosure.
- **Motion:** short, subtle transitions only. Respect reduced-motion preferences.
- **Icons:** one consistent outline icon family; icons support labels rather than replacing them.

## Existing design tokens

The current global stylesheet defines semantic tokens. New screens should consume these variables instead of hard-coding independent colors:

| Token | Purpose |
| --- | --- |
| --bg | App canvas |
| --surface | Main cards and panels |
| --surface-soft | Secondary surfaces and controls |
| --ink | Primary text |
| --muted | Secondary text and metadata |
| --line | Borders and separators |
| --green / --green-deep | Primary actions and trust states |
| --teal | Focus and secondary accent |
| --gold | Restrained highlight |
| --shadow | Elevation |
| --safe-top / --safe-bottom | iOS safe-area insets |

Dark mode must override semantic tokens, not require a separate color definition for every component.

## Interaction rules

1. Every visible button must perform a real action or be clearly presented as unavailable / coming later. Decorative controls must not look actionable.
2. Every form needs labels, validation, a clear save/cancel path, and an understandable error state.
3. Empty states explain what belongs in the section and provide the next useful action.
4. Destructive actions require confirmation and must preserve an audit trail when they affect financial records.
5. Financial values always show their currency. Masking a balance must not alter the underlying value.
6. RTL/LTR must use logical CSS properties and be tested in both languages.
7. On mobile, primary actions must be reachable without precision tapping; respect safe areas and avoid content under the tab bar.
8. Keyboard focus must remain visible. Interactive targets should aim for at least 44×44 CSS px on touch layouts.
9. Persist only non-sensitive interface preferences locally. Financial and personal records require the separately designed data layer and backup model.

## Responsive acceptance checks

- **Small phone (320–390 px):** no horizontal scrolling, clipped labels, or overlapping floating controls.
- **Large phone (391–480 px):** comfortable single-column reading and thumb-friendly navigation.
- **Tablet (721–1050 px):** balanced content width and navigation that does not crowd the workspace.
- **Desktop (above 1050 px):** stable sidebar, readable content max-width, and purposeful multi-column layouts.
- **RTL and LTR:** navigation, icons, modal actions, numeric values, and date fields remain correctly aligned.
- **Light and dark:** contrast and semantic status remain understandable in both themes.
- **Accessibility:** keyboard navigation, visible focus, semantic labels, and reduced-motion support.

## Current implementation status

- App shell, responsive sidebar/mobile navigation, Arabic/English direction switching, light/dark theme, and dashboard composition exist.
- The language, theme, and hidden-dashboard-card preferences now persist locally on the device.
- The recent-entry list currently uses a local demo store. It is not the production accounting ledger.
- Several module pages are still structured placeholders. Their labels and navigation do not mean their workflows are complete.
- Prayer times are implemented as a separate module; native iOS notifications and lock-screen widgets remain separate native-work items.
- Authentication, multi-device sync, production financial persistence, validated backups, and full module workflows remain release blockers.

## Definition of done for each module

A module is complete only when all of the following are true:

- Its domain entities and invariants are documented.
- Create, view, edit, archive/delete, and search flows work where applicable.
- Data survives app restart and follows the backup/restore contract.
- Empty, loading, success, validation, and failure states are designed.
- Arabic/English, RTL/LTR, light/dark, phone/tablet/desktop are checked.
- Sensitive data is not exposed to logs or AI without explicit scope and consent.
- Domain tests cover financial or date calculations; UI tests cover critical user journeys.
- No placeholder action is presented as a completed feature.
