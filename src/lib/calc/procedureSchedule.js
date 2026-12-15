// Individual operations transcribed from the in-app OEM worksheets. Use the
// shorter inspection cadence for repeated items. Leave equipment-specific
// additions out unless their applicability and interval are known.
const inspection = ['wis-ap0020p0013a', 'WIS AP00.20-P-0013A', /inspection service every 15000 km\/annually/i]
const maintenance = ['wis-ap0020p0014a', 'WIS AP00.20-P-0014A', /maintenance service every 30 000 km\/2 years/i]
const task = ([key, reference, title], item, category, km, months) => ({ key, reference, title, item, category, km, months })
const inspect = (item, category) => task(inspection, item, category, 15000, 12)
const major = (item, category) => task(maintenance, item, category, 30000, 24)
const merc = {
  name: 'Mercedes C180 · W202',
  note: 'Component jobs from the WIS worksheets for this model under normal use. Repeated checks use the shorter interval. Existing reminders keep their own intervals; equipment-specific jobs are not assumed.',
  rules: [
    inspect('Engine oil and filter — replace', 'Engine'),
    inspect('Horn — function check', 'Electrical'),
    inspect('Exterior lights and signals — check', 'Electrical'),
    inspect('Instrument and interior lights — check', 'Electrical'),
    inspect('Wipers and washers — check', 'Visibility'),
    inspect('Tyre condition and tread — inspect', 'Wheels'),
    inspect('Tyre pressures including spare — check', 'Wheels'),
    inspect('Coolant protection and level — check', 'Cooling'),
    inspect('Brake fluid level — check', 'Brakes'),
    inspect('Bonnet lock and safety catch — inspect', 'Body'),
    major('Brake performance — test', 'Brakes'),
    major('Brake pads — inspect', 'Brakes'),
    major('Brake discs — inspect', 'Brakes'),
    major('Seat belts and buckles — inspect', 'Interior'),
    major('Cabin dust filter — replace', 'Cabin'),
    major('Underbody and engine bay — check for leaks and damage', 'Body'),
    major('Front axle joints and boots — inspect', 'Suspension'),
    major('Steering linkage and boots — inspect', 'Steering'),
    major('Propeller shaft flexible joints — inspect', 'Driveline'),
    major('Steering fastenings — check', 'Steering'),
    major('Power steering fluid level — check', 'Steering'),
    major('Auxiliary drive belt — inspect', 'Engine'),
    major('Spark plugs — replace', 'Engine'),
    task(maintenance, 'Coolant — replace', 'Cooling', null, 36),
    task(['wis-ap4200p0001csy', 'WIS AP42.00-P-0001CSY', /replacing brake fluid every 2 years/i], 'Brake fluid change', 'Brakes', null, 24),
    task(['wis-ap0020p1001csy', 'WIS AP00.20-P-1001CSY', /body panels every 2 years/i], 'Chassis and body corrosion inspection', 'Body', null, 24),
    task(['wis-ap9800p0001bsy', 'WIS AP98.00-P-0001BSY', /paint damage every 2 years/i], 'Body paintwork inspection', 'Body', null, 24),
  ],
}
const polo = {
  name: 'Volkswagen Polo 9N · BBY',
  note: 'ElsaWin gives the brake-fluid interval. The other service intervals are referred to the Maintenance Booklet, which is not in the linked procedure.',
  rules: [task(['elsa-33420387', 'ElsaWin 47.17', /changing brake fluid \(every 2 years\)/i], 'Brake fluid change', 'Brakes', null, 24)],
}
const token = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export function scheduleProfile(vehicle) {
  const make = token(vehicle?.make), model = token(vehicle?.model), year = Number(vehicle?.year)
  if (make === 'mercedes benz' && model === 'c180' && year === 1996) return merc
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
  const norm = token(rule.item)
  const names = new Set(items.filter(it => it.is_active !== false).map(it => token(it.item)))
  if (names.has(norm)) return true
  if (norm === 'engine oil and filter replace') return names.has('engine oil filter') ||
    names.has('engine oil and filter') || (names.has('engine oil') && names.has('oil filter'))
  const aliases = {
    'brake fluid change': ['brake fluid', 'replace brake fluid', 'brake fluid replacement'],
    'spark plugs replace': ['spark plugs', 'spark plug replacement', 'replace spark plugs'],
    'cabin dust filter replace': ['cabin filter', 'cabin air filter', 'pollen filter'],
    'coolant replace': ['coolant change', 'coolant replacement', 'replace coolant'],
  }
  return (aliases[norm] ?? []).some(v => names.has(v))
}

export function maintenanceCategory(item) {
  if (item.category?.trim()) return item.category
  const name = token(item.item)
  if (/^(spark plugs|tappets|engine oil|oil filter|timing chain|timing tensioner)( |$)/.test(name)) return 'Engine'
  if (/^air filter( |$)/.test(name)) return 'Filters'
  if (/^brake( |$)/.test(name)) return 'Brakes'
  return '—'
}

export function linkedMaintenanceOrders(item) {
  return (item.work_order_schedule_items ?? []).map(link => link.work_orders)
    .filter(wo => wo?.id && wo.vehicle_id === item.vehicle_id)
    .filter((wo, i, all) => all.findIndex(w => w.id === wo.id) === i)
}
