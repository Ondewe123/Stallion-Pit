// Explicit cadence rules from the in-app OEM references, not inferred from repair
// instructions, researched templates, or the current odometer. Match the expected
// model and source title before surfacing a rule. This never writes a schedule.
const rule = (key, reference, title, item, category, km, months) => ({ key, reference, title, item, category, km, months })

const mercedes = {
  name: 'Mercedes C180 · W202',
  note: 'WIS applies this fixed-service programme to model 202 built through May 1997 under normal use. The inspection includes an oil and filter change; it does not replace your existing oil reminders.',
  rules: [
    rule('wis-ap0020p0013a', 'WIS AP00.20-P-0013A', /inspection service every 15000 km\/annually/i, 'Inspection service', 'Service', 15000, 12),
    rule('wis-ap0020p0014a', 'WIS AP00.20-P-0014A', /maintenance service every 30 000 km\/2 years/i, 'Maintenance service', 'Service', 30000, 24),
    rule('wis-ap4200p0001csy', 'WIS AP42.00-P-0001CSY', /replacing brake fluid every 2 years/i, 'Brake fluid change', 'Brakes', null, 24),
    rule('wis-ap0020p1001csy', 'WIS AP00.20-P-1001CSY', /body panels every 2 years/i, 'Chassis and body corrosion inspection', 'Body', null, 24),
    rule('wis-ap9800p0001bsy', 'WIS AP98.00-P-0001BSY', /paint damage every 2 years/i, 'Body paintwork inspection', 'Body', null, 24),
  ],
}
const polo = {
  name: 'Volkswagen Polo 9N · BBY',
  note: 'ElsaWin gives a two-year brake-fluid interval. The other service intervals are referred to the Maintenance Booklet, which is not in the linked procedure. Unverified template defaults are not included here.',
  rules: [rule('elsa-33420387', 'ElsaWin 47.17', /changing brake fluid \(every 2 years\)/i, 'Brake fluid change', 'Brakes', null, 24)],
}
const token = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export function scheduleProfile(vehicle) {
  const make = token(vehicle?.make), model = token(vehicle?.model), year = Number(vehicle?.year)
  if (make === 'mercedes benz' && model === 'c180' && year === 1996) return mercedes
  if (make === 'volkswagen' && model === 'polo' && year === 2004 && token(vehicle?.engine_code) === 'bby') return polo
  return null
}

export function sourcedItems(profile, procedures) {
  return (profile?.rules ?? []).flatMap(rule => {
    const match = procedures.filter(p => p.id && p.job_key === rule.key && p.status !== 'archived' && rule.title.test(p.title))
    return match.length === 1 ? [{ ...rule, source: match[0] }] : []
  })
}

export function isTracked(rule, items) {
  const exact = token(rule.item)
  const aliases = exact === 'brake fluid change' ? ['brake fluid', 'replace brake fluid', 'brake fluid replacement'] : []
  return items.some(it => it.is_active !== false && [exact, ...aliases].includes(token(it.item)))
}
