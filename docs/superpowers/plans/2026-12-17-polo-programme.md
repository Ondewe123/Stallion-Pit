# Polo Programme Implementation Plan

> **For agentic workers:** Verify manufacturer applicability, data preservation, and responsive behavior.

**Goal:** Give the 2004 BBY Polo a comparable manufacturer maintenance catalogue.
**Architecture:** Add a document-backed vehicle profile to the existing ProcedureSchedule. Confirm fixed cadence only where needed and leave special rows reference-only.
**Tech stack:** React, Vite, Vitest, existing Maintenance Schedule.
**Spec:** docs/superpowers/specs/2026-12-17-polo-programme.md

- [x] Test primary intervals, fixed / flexible applicability, timing-belt inspect vs replace, no duplicate brake fluid, and isolation from Mercedes.
- [x] Add VW component summaries, distinct sections and citation links; gate fixed intervals and keep existing data unchanged.
- [ ] Run full unit tests, build and phone/tablet/desktop fixture-based visual contract.
- [ ] Ship narrowly through PR with revert available.
