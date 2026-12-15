# Stallion Pit agent instructions

Stallion Pit is operational vehicle-maintenance software. Preserve business logic, calculations, Supabase behavior, authorization, routing, and data semantics unless a task explicitly changes them.

For material UI creation, redesign, responsive-layout work, dashboard/table/form refactors, or requests to reduce wasted space, load and follow the repo-local `ui-engineering` skill before editing UI.

Primary UI objective: dense, legible operational software. Optimize task throughput, exception visibility, and useful information per viewport before decorative whitespace.

For UI changes:
1. Inspect existing patterns and global CSS first.
2. Preserve current behavior unless change is explicitly requested.
3. Prefer structural improvements over cosmetic churn.
4. Validate at 1440×900 first, then 1024×768 and 390×844 where relevant.
5. Keep significant UI experiments off `main` until reviewed.

## Design release check (required)
- Work from an established neighbour, not a new design. Use Parts Log for lists, stock actions and forms; Maintenance Schedule for due tables and disclosure rows; Dashboard for summary-only exceptions.
- Reuse shared markup before creating page CSS: `.page > .page-header h2`, `.page-sub`, `.card`, `.form-group`, `.data-table`, `.btn-primary`, and `.row-btn`. Reuse the theme tokens in `src/index.css`. New CSS should be limited to layout or genuine exceptions such as paper labels.
- Before any UI change goes to production, run `npm run ui:contract` on a fixture build, review the before/after at 1440×900, 1024×768 and 390×844, and record the reference screen and result in the PR. A green build or fixture without a browser is not visual sign-off. Fix any mismatch or explicitly agree an exception before merge.
- Do not use live customer data or commit screenshots/credentials. Check the user’s actual workflow, not only an empty page; preserve storage, business rules and auth during styling changes.
