// "01 Engine" first, then by module name; codes in report order.
export function groupCodesByModule(codes) {
  const map = new Map()
  for (const c of codes) {
    const key = c.module || 'Other'
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(c)
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([module, list]) => ({ module, codes: list }))
}
