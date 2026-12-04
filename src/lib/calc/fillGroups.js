const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

// Groups fills by calendar month, keeping the incoming order (newest first).
export function groupFillsByMonth(logs) {
  const groups = []
  const byKey = new Map()
  for (const log of logs || []) {
    const [y, m] = String(log.logged_at || '').split('-')
    const key = y && m ? `${y}-${m}` : 'unknown'
    let g = byKey.get(key)
    if (!g) {
      g = { key, label: key === 'unknown' ? 'No date' : `${MON[Number(m) - 1] || m} ${y}`, logs: [], cost: 0, litres: 0 }
      byKey.set(key, g)
      groups.push(g)
    }
    g.logs.push(log)
    g.cost += Number(log.total_cost_kes) || 0
    g.litres += Number(log.volume_litres) || 0
  }
  return groups
}

// Groups month groups by year (newest first), with year totals.
export function groupFillsByYear(logs) {
  const years = []
  const byYear = new Map()
  for (const m of groupFillsByMonth(logs)) {
    const year = m.key === 'unknown' ? 'No date' : m.key.slice(0, 4)
    let y = byYear.get(year)
    if (!y) { y = { key: year, label: year, months: [], count: 0, cost: 0, litres: 0 }; byYear.set(year, y); years.push(y) }
    y.months.push(m)
    y.count += m.logs.length
    y.cost += m.cost
    y.litres += m.litres
  }
  return years
}
