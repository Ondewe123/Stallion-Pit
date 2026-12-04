// Open-snag ordering for the dashboard: most severe first, then oldest first.
// Pure, no React/Supabase.

const SEVERITY_RANK = { Critical: 0, High: 1, Medium: 2, Low: 3 }

const rank = s => SEVERITY_RANK[s?.severity] ?? 4

export function sortSnagsBySeverity(snags) {
  return [...(snags || [])].sort((a, b) =>
    rank(a) - rank(b) || String(a.reported_at || '').localeCompare(String(b.reported_at || '')))
}
