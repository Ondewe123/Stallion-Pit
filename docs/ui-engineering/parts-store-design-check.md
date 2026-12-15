# Parts Store design check

- Reference: Parts Log for header, title scale, fields, cards and buttons;
  Maintenance Schedule for compact work rows. Use the shared page-header h2
  and page-sub: Barlow Condensed display, Inter text, and DM Mono for aligned
  numbers. Keep amber primary and neutral secondary controls.
- Cause: Parts Store had a standalone h1 and fluid font size, bypassing the
  existing display face, size, casing and separator. Form labels and box codes
  also had page-local styles rather than shared components.
- Correction: Parts Store and individual boxes use the same shared title and
  field styles. Only box layouts and the printed QR label need custom CSS.
  Auth, stock behavior and Parts Log are unchanged.
- Audit scope: Parts Log (reference), Parts Store and box detail, Maintenance
  Schedule, Dashboard, Backup, Analysis, DTC Log, Fuel Log, Procedures, Routes,
  Snags, live Work Orders. The unmerged Work Order preview was not shipped. Routes
  was rendered without a Maps key; this does not verify the interactive map.
- Run npm run ui:contract after building against the synthetic fixture host
  https://stallion-fixture.invalid with a nonsecret placeholder public API key.
  It captures three sizes without a real account, compares Parts Store title
  styles to Parts Log, checks page overflow, opens a sample QR label and take-out
  form, and checks the default Spark Plugs disclosure. Review screenshots before
  merging; an automated pass is not a substitute for inspecting new UI states.
