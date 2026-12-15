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
  note: 'Mercedes fixed-service programme for W202 through May 1997. The 15,000 km / 12-month and 30,000 km / 24-month worksheets are the basis; tasks common to both are listed at the shorter interval. Existing owner intervals are not overwritten.',
  sourceAudit: [
    { title: '15,000 km inspection · AP00.20-P-0013A v0500', href: 'https://emdi.app/en/documents/ap0020p0013a', detail: 'Electrical tests, wipers/washer, wheels and spare, oil and filter, coolant protection, brake fluid level, bonnet catch check, blade condition and applicable battery check. Equipment-dependent checks and other series’ rows are classified separately.' },
    { title: '30,000 km maintenance · AP00.20-P-0014A v0604', href: 'https://emdi.app/en/documents/ap0020p0014a', detail: 'Adds brake stand test, restraints, HVAC filter, bodywork, wheel/brake checks, underside and chassis, steering/driveline, power steering, throttle linkage, auxiliary belt, spark plugs and lighting aim. Age-, fuel-, equipment- and usage-dependent items appear below, not in bulk tracking.' },
    { title: 'Service record and sign-off · AP00.20-P-0000-07A v0101', detail: 'Record the actual completion and defects per operation, sign the work and enter the next date. A later revision, optional service or corrective job must not silently sign off prior operations.' },
    { title: 'Model and programme applicability', href: 'https://emdi.app/en/series/202/topics/0/0/20', detail: 'This C180 is recorded as a 1996 petrol RWD sedan, five-speed manual. The library is indexed to 202.018/M111.920; the vehicle’s actual engine code is not populated. Later ASSYST and alternative Economy sheets are not mixed into the fixed programme.' },
  ],
  conditional: [
    { item: 'Battery electrolyte level', basis: '15,000 km / 12 months · AP00.20-P-0013A', condition: 'W202 boot-mounted battery. Only if the battery has serviceable cells. Never open a sealed battery.' },
    { item: 'Sliding or tilting sunroof guides', basis: '60 months · AP77.20-P-0001ESY / AP77.20-P-7730BA', condition: 'Clean and lubricate only if the applicable sliding or tilting roof is fitted.' },
    { item: 'Telescopic antenna mast', basis: '30,000 km / 24 months · AP00.20-P-0014A', condition: 'Clean the mast only if the retractable type is fitted.' },
    { item: 'Headlamp washers and wiper rubbers', basis: 'Inspection and major worksheets · AP82.15-P-8252BA', condition: 'Only if fitted. Code 600 is recorded absent; check if retrofitted. Headlamp wiper rubbers are inspected only where fitted.' },
    { item: 'Rear wiper and washer system', basis: 'Inspection and major worksheets · AP82.35-P-8252BA / AP82.35-P-8210Z', condition: 'Only if fitted. Not assumed on this sedan.' },
    { item: 'Detachable towing coupling — lubricate, operate and clean', basis: 'Major worksheet · AP31.11-P-3121BA/BB and AP31.11-P-3130Z/ZB', condition: 'Only if that removable, automatically locking coupling is fitted. Choose the version with or without bumper filler; clean if needed.' },
    { item: 'Air-conditioning refrigerant level', basis: '30,000 km / 24 months · AP83.30-P-8312DA', condition: 'Only for the W202 climate-control variants and build dates named in WIS. An A/C option alone does not verify the variant. Investigate refrigerant loss separately, not a routine recharge.' },
    { item: 'Fuel filter replacement', basis: '90,000 km / 48 months · AP47.20-P-0780DB', condition: 'The engine 111 line is for HFM/PEC. Confirm the injection system and engine code before adopting it.' },
    { item: 'Idle, exhaust gas and lambda control check', basis: 'At each major service where applicable · AP07.51-P-0750A', condition: 'WIS restricts the line by injection and catalyst/emissions configuration. Verify the actual system before use.' },
    { item: 'Engine air-cleaner element replacement', basis: 'Printed in the 90,000 km / 4-year block · AP00.20-P-0014A', condition: 'No engine qualifier or method appears on that row. Verify against the engine/market service booklet before treating that interval as definitive. Preserve the existing owner air-filter interval.' },
    { item: 'Flexible propeller-shaft couplings and steering fasteners', basis: 'AP41.10-P-4152Z and AP46.20-P-4671BA · AP00.20-P-0014A', condition: 'Both jobs are in the underside section. The available worksheet places them after the 60,000 km heading without a separate interval. Confirm the original layout/service booklet before choosing their recurrence rather than guessing 30,000 or 60,000 km.' },
    { item: 'Severe use: extra engine oil service', basis: 'AP00.20-P-0000-05A · example interim 7,500 km', condition: 'Mercedes describes an extra oil-only change for mostly short cold trips, or mostly lower-gear heavy-load operation. Keep the normal oil/filter service and do not impose the example on all vehicles.' },
    { item: 'Severe use: air cleaner, brake pads and battery', basis: 'AP00.20-P-0000-05A', condition: 'Extreme dust: inspect and clean or replace the air element as a separate job. Below 10,000 km/year: WIS adds pad cleaning and checks dust caps and piston movement. High heat: check serviceable battery fluid more often.' },
    { item: 'Independent repair jobs', basis: 'Inspection and major worksheets; separate repair orders', condition: 'Wiper replacement, leaks, low fluid, damaged steering or tyres are findings to record and rectify as needed, not automatic replacement rows.' },
  ],
  excluded: [
    { item: 'Automatic transmission oil and filter', basis: '60,000 km row · AP00.20-P-0014A', condition: 'This car is recorded as a five-speed manual. The automatic row does not apply; 722.6 is also expressly excluded by that row.' },
    { item: '4MATIC engine-stop release and level-control/ASD/ADS fluid', basis: 'AP00.20-P-0013A / AP00.20-P-0014A', condition: 'Not part of base RWD servicing; only reconsider if that specific additional system is present.' },
    { item: 'Inspection-service indicator reset', basis: 'Both fixed worksheets identify model 170.', condition: 'Do not transfer that row to this W202. Keep the fixed programme’s maintenance tag/service record.' },
    { item: 'Bonnet hinge and lock lubrication line', basis: 'AP88.40-P-8821BA · both worksheets', condition: 'Explicitly excludes model 202. For this W202, use the separate bonnet lock/safety-catch inspection.' },
    { item: 'Other models’ items', basis: 'AP00.20-P-0013A / AP00.20-P-0014A', condition: 'Exclude 124/129 parking-brake adjustments and cable checks; model 124 special-tool support joints; model 129 roadster latch; coupe/convertible backrest locks; 140/210 additional charcoal or recirculation filters; other-series cabin filters and battery placements.' },
    { item: 'Diesel and non-M111 interval branches', basis: 'AP00.20-P-0014A', condition: 'Exclude diesel fuel filter and prefilter rows, other engine spark-plug methods and the 15-year/250,000 km coolant line for the other listed engines. The engine-111 W202 coolant line is three years.' },
    { item: 'Later/alternative service programmes', basis: 'AP00.20-P-0000A; AP00.20-P-0000-04C; AP00.20-P-0000-15A', condition: 'Later ASSYST starts June 1997 for model 202; Economy is an alternative programme, not extra rows. Taxi service and model-124 initial 1,000–5,000 km service are not assumed.' },
  ],
  owner: [
    { item: 'Door hinges and check straps', condition: 'No fixed W202 OEM interval verified. Inspect noise, binding and wear as owner upkeep.' },
    { item: 'Power-steering fluid exchange', condition: 'A baseline change can be recorded as owner preventive work. It is not the WIS level check or a Mercedes-mandated interval.' },
  ],
  rules: [
    inspect('Engine oil and filter — replace', 'Engine'),
    inspect('Horn — function check', 'Electrical'),
    inspect('Exterior lights and signals — check', 'Electrical'),
    inspect('Instrument and interior lights — check', 'Electrical'),
    inspect('Wipers and washers — check', 'Visibility'),
    inspect('Wiper blades — inspect', 'Visibility'),
    inspect('Washer reservoir level — check', 'Visibility'),
    inspect('Tyre condition and tread — inspect', 'Wheels'),
    inspect('Tyre pressures including spare — check', 'Wheels'),
    inspect('Coolant protection and level — check', 'Cooling'),
    inspect('Brake fluid level — check', 'Brakes'),
    inspect('Bonnet lock and safety catch — inspect', 'Body'),
    major('Throttle-control linkage — lubricate and inspect', 'Engine'),
    major('Headlamp aim and range control — check', 'Visibility'),
    major('Wheel rotation — assess and rotate if appropriate', 'Wheels'),
    major('Brake performance — test', 'Brakes'),
    major('Brake pads — inspect', 'Brakes'),
    major('Brake discs — inspect', 'Brakes'),
    major('Seat belts and buckles — inspect', 'Interior'),
    major('Cabin dust filter — replace', 'Cabin'),
    major('Underbody and engine bay — check for leaks and damage', 'Body'),
    major('Front axle joints and boots — inspect', 'Suspension'),
    major('Steering linkage and boots — inspect', 'Steering'),
    major('Power steering fluid level — check', 'Steering'),
    major('Auxiliary drive belt — inspect', 'Engine'),
    major('Spark plugs — replace', 'Engine'),
    task(maintenance, 'Coolant — replace', 'Cooling', null, 36),
    task(['wis-ap4200p0001csy', 'WIS AP42.00-P-0001CSY', /replacing brake fluid every 2 years/i], 'Brake fluid change', 'Brakes', null, 24),
    task(['wis-ap0020p1001csy', 'WIS AP00.20-P-1001CSY', /body panels every 2 years/i], 'Chassis and body corrosion inspection', 'Body', null, 24),
    task(['wis-ap9800p0001bsy', 'WIS AP98.00-P-0001BSY', /paint damage every 2 years/i], 'Body paintwork inspection', 'Body', null, 24),
  ],
}
const fuelFilter = 'Fuel filter — replace'
const acLevel = 'Air-conditioning refrigerant level — check'
const mercVariants = new Map()
function mercedesEquipmentProfile(vehicle) {
  const engine = String(vehicle.engine_code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const chassis = String(vehicle.vin ?? '').trim().toUpperCase()
  // 202.018/M111.920 is documented under WIS group 07.52 (PMS/PEC).
  // The 1996 C180 in this garage is owner-confirmed PMS; its ADB202018
  // model prefix also identifies the matching regional chassis with blank engine_code.
  const pms = engine === 'M111920' || engine === '111920' ||
    (!engine && /^[A-Z0-9]{3}202018[A-Z0-9]{8}$/.test(chassis) && chassis.startsWith('ADB'))
  const tac = Array.isArray(vehicle.option_codes) && vehicle.option_codes.includes('580') &&
    !vehicle.option_codes.includes('581')
  if (!pms && !tac) return merc
  const key = Number(pms) * 2 + Number(tac)
  if (!mercVariants.has(key)) {
    const resolved = new Set([
      ...(pms ? ['Fuel filter replacement', 'Idle, exhaust gas and lambda control check'] : []),
      ...(tac ? ['Air-conditioning refrigerant level'] : []),
    ])
    mercVariants.set(key, {
      ...merc,
      note: merc.note + (pms ? ' Injection: PMS (PEC).' : '') + (tac ? ' Air conditioning: code 580 (TAC).' : ''),
      rules: [
        ...merc.rules,
        ...(pms ? [task(maintenance, fuelFilter, 'Engine', 90000, 48)] : []),
        ...(tac ? [major(acLevel, 'Cabin')] : []),
      ],
      conditional: [
        ...merc.conditional.filter(entry => !resolved.has(entry.item)),
        ...(pms ? [{
          item: 'Idle, exhaust gas and lambda control — verify applicability',
          basis: 'AP00.20-P-0014A · where applicable at major service',
          condition: 'PMS is confirmed, but the worksheet’s KE or no-three-way-catalyst condition still matters. Confirm the catalyst/sensor equipment before scheduling. AP07.51-P-0750A is the HFM method and must not be used as a PMS adjustment instruction. This is a check, not a timed oxygen-sensor replacement; diagnose and replace a failed sensor only if fitted.',
          href: 'https://emdi.app/en/series/202/topics/1/7/52',
        }] : []),
      ],
    })
  }
  return mercVariants.get(key)
}
const polo = {
  name: 'Volkswagen Polo 9N · BBY',
  note: 'ElsaWin gives the brake-fluid interval. The other service intervals are referred to the Maintenance Booklet, which is not in the linked procedure.',
  rules: [task(['elsa-33420387', 'ElsaWin 47.17', /changing brake fluid \(every 2 years\)/i], 'Brake fluid change', 'Brakes', null, 24)],
}
const token = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export function scheduleProfile(vehicle) {
  const make = token(vehicle?.make), model = token(vehicle?.model), year = Number(vehicle?.year)
  if (make === 'mercedes benz' && model === 'c180' && year === 1996) return mercedesEquipmentProfile(vehicle)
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
    'fuel filter replace': ['fuel filter', 'fuel filter replacement', 'replace fuel filter'],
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
