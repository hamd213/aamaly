# Prayer Family Membership RLS Hardening — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prevent an authenticated member from changing protected membership identity or authority fields while preserving self-service privacy/profile edits and the existing join/leave flows.

**Architecture:** Keep row ownership enforced by the existing RLS policy, and add least-privilege column grants for `prayer_family_members`. Authenticated clients retain SELECT, INSERT, and DELETE access subject to RLS, but UPDATE is limited to `display_name` and `privacy_level`; `group_id`, `user_id`, `role`, `consent_given`, and `joined_at` are not client-updatable. Add database-level regression tests that exercise both permitted and forbidden operations under the `authenticated` role.

**Tech Stack:** Supabase PostgreSQL 17, SQL migrations, pgTAP, Supabase CLI.

**Spec:** GitHub issue #50 (audit finding: family prayer membership RLS); `docs/DOMAIN_RULES.md` rule 17 (sensitive family content is private by default).

## Global Constraints

- Scope is limited to the family prayer membership authorization finding.
- Do not change production schema or apply migrations to the active Supabase project without separate explicit approval.
- Do not modify unrelated prayer tables, application UI, or membership flows.
- Do not run CircleCI, GitHub Actions, or any paid/usage-consuming build.
- Preserve the existing explicit-consent join flow and local-first behavior.
- Generate migration filenames with `supabase migration new`; do not hand-invent migration timestamps.
- Keep all changes on `main`, consistent with the repository workflow preference; do not create or merge a branch unless requested.

## Review Focus

- A member cannot promote their own `role` from `member` to `owner`.
- A member cannot move their membership to another `group_id` or change `user_id`.
- A member cannot rewrite `consent_given` or `joined_at`.
- A member can still update their own `display_name` and `privacy_level`.
- One authenticated user cannot update another user's membership; group creation, invite-code joining, and leaving continue to work.

---

### Task 1: Add database regression tests

**Files:**
- Create: `supabase/tests/prayer_family_members_rls.test.sql`

**Interfaces:**
- Consumes: tables and policies created by `202611280001_create_prayer_family_tables.sql`.
- Produces: repeatable pgTAP coverage for allowed and denied membership updates.

- [ ] **Step 1: Write the failing regression tests**
  - Assert authenticated has UPDATE privilege on `display_name` and `privacy_level`.
  - Assert authenticated does not have UPDATE privilege on `group_id`, `user_id`, `role`, `consent_given`, or `joined_at`.
  - Under authenticated test identities, prove an own-row privacy/profile update succeeds and attempts to mutate protected columns fail.
  - Prove a user cannot update another member's row.
  - Prove the existing owner insert and invite-code join flows still create the expected membership role and consent state.

- [ ] **Step 2: Run the test against the current migration and verify RED**
  - Run: `supabase test db`
  - Expected: the protected-column privilege/behavior assertions fail against the current table-wide UPDATE access.

### Task 2: Apply least-privilege column grants

**Files:**
- Create: a new migration generated with `supabase migration new harden_prayer_family_member_updates`

**Interfaces:**
- Consumes: `public.prayer_family_members` and its existing RLS policies.
- Produces: authenticated UPDATE access limited to `display_name` and `privacy_level`.

- [ ] **Step 1: Revoke broad client privileges**
  - Revoke table-level privileges from `PUBLIC`, `anon`, and `authenticated` on `public.prayer_family_members`.
  - Re-grant `SELECT`, `INSERT`, and `DELETE` to `authenticated`; keep these operations governed by the existing RLS policies.
  - Grant column-level UPDATE only on `display_name` and `privacy_level` to `authenticated`.
  - Do not change service-role privileges.

- [ ] **Step 2: Run the focused regression tests and verify GREEN**
  - Run: `supabase test db`
  - Expected: permitted self-updates pass; attempts to change protected columns fail with insufficient privilege; other users' rows remain inaccessible for update.

- [ ] **Step 3: Run the complete database test suite**
  - Run: `supabase test db`
  - Expected: all database tests pass with no unexpected failures.

### Task 3: Review and hand off

- [ ] Inspect the final migration diff and confirm it contains only the intended table grants.
- [ ] Verify the migration order places the hardening migration after the family prayer table creation migration.
- [ ] Record test output and update issue #50 with the verified result.
- [ ] Stop before applying the migration to the active Supabase project; production application requires a separate explicit approval.

## Execution Notes

At the time this plan was prepared, the connected active Supabase project `aamaly` did not contain the `prayer_family_*` tables, its migration history did not include the family-prayer migration, and pgTAP was not installed there. Therefore the finding is confirmed in the repository migration, but it is not confirmed as an exploitable policy in the active database. Run the regression suite in a local/isolated Supabase database first. Do not install pgTAP or apply the family migration to production merely to run these tests.
