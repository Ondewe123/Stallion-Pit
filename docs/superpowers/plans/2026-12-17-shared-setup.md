# Shared Setup Production Implementation Plan

> **For agentic workers:** Verify matching, owner-scoped reads, mobile navigation and deployment independently.

**Goal:** Connect the approved preview to real open runs.
**Architecture:** Pure matching and normalization, a read-only repository query and shared card. Use the existing runner links and avoid carrying state across run changes.
**Tech stack:** React, Vite, Supabase client, Vitest, Playwright.
**Spec:** docs/superpowers/specs/2026-12-17-shared-setup-design.md

- [x] Pin conservative matching and target-step rules with unit tests.
- [x] Load open runs with existing owner-only policies; preserve all storage and lifecycle behavior.
- [x] Test real entry points in an isolated fixture, compare native styles at 1440×900, 1024×768 and 390×844.
- [ ] Ship only this branch after checks; confirm production and record the prior release as the rollback target.

Release scope: no Supabase migration, credentials, fixture data, or signed-in data access. Rollback is a revert of this PR only, or a Vercel rollback to the previous known-good deployment if main has not gained additional work. No data reversal is needed.
