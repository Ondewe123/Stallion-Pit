import { sourcedItems } from './procedureSchedule'

// Short operational summaries, not a substitute for the exact manufacturer
// method, limits or vehicle applicability. The worksheet determines cadence.
const card = (summary, refs = [], aliases = []) => ({ summary: Array.isArray(summary) ? summary : [summary], refs, aliases })
const CARDS = {
  'Engine oil and filter — replace': card('Replace engine oil and filter. Use the procedure and the oil specification applicable to this engine; the service is not just a fluid-level check.', ['AP18.00-P-0101AA'], ['Engine Oil','Oil Filter','Engine Oil & Filter']),
  'Horn — function check': card('Operate the horn and verify it works. Troubleshooting or replacement is a separate job.'),
  'Exterior lights and signals — check': card('Operate the front and rear lights, headlamp flasher, indicators and hazards; identify any failed function.'),
  'Instrument and interior lights — check': card('Check the indicator lamps, symbol illumination and interior lights for operation.'),
  'Wipers and washers — check': card([
    'Operate the washers and check spray coverage and aim. Check wiper park position and arm setting; rear equipment only if fitted.',
    'Verify washer delivery and wiper operation; headlamp or rear equipment only where fitted. Blade condition and reservoir level have their own checks.',
    'This is an operational and visual check. No dismantling or regreasing is scheduled; record faults and address them separately.',
  ], ['AP82.35-P-8252BA','AP82.30-P-8253G','AP82.35-P-8210Z'], ['Windshield wipers and washers','Wipers and washers']),
  'Wiper blades — inspect': card('Inspect blade condition and secure mounting. Use the wear indicator if fitted; replace a defective blade as a separate job.', ['AP82.30-P-8253G']),
  'Washer reservoir level — check': card('Check the washer reservoir and correct the level with the specified washer fluid. This is not the spray pattern and park-position test.', ['AP82.35-P-8210Z']),
  'Tyre condition and tread — inspect': card('Inspect the tyres for damage and cracking. Measure and record tread depth across each tyre.', ['AP40.10-P-4051Z']),
  'Tyre pressures including spare — check': card('Check pressures, including the spare, against the vehicle’s applicable pressures; correct where needed.'),
  'Coolant protection and level — check': card('Check coolant level and protective concentration. Correct if necessary and investigate unexplained loss; this is not a coolant change.', ['AP20.00-P-2010Z']),
  'Brake fluid level — check': card('Check the reservoir level. Investigate abnormal loss separately; this check does not replace the scheduled fluid change.', ['AP42.10-P-4210Z']),
  'Bonnet lock and safety catch — inspect': card('Check the bonnet lock and secondary safety catch for correct operation. Use the model 202 inspection, not the lubrication instruction for other models.', ['AP88.40-P-8851BA']),
  'Throttle-control linkage — lubricate and inspect': card([
    'Lubricate the external throttle-control joints and check for free movement, secure seating and wear.',
    'Use the M111 procedure and specified lubricant. This is not a throttle body overhaul or internal greasing.',
  ], ['AP30.10-P-3022Z'], ['Throttle Linkage Lubrication','Throttle Linkage']),
  'Headlamp aim and range control — check': card('Check headlamp aim using the applicable lamp and build-date procedure. Check the range-adjustment function where applicable; the separate range-control line excludes xenon.', ['AP82.10-P-8260A']),
  'Wheel rotation — assess and rotate if appropriate': card('Assess wheel and tyre configuration and rotate only if needed and permitted. The WIS instruction excludes mixed-size arrangements from rotation.', ['AP40.10-P-4050Z'], ['Tyre Rotation','Tire Rotation']),
  'Brake performance — test': card('Use the applicable brake test stand procedure and record readings for the front, rear and parking brakes.', ['AP42.00-P-4290BA']),
  'Brake pads — inspect': card('Inspect and measure lining thickness against the applicable wear limit. Record readings and raise a repair if below limit.'),
  'Brake discs — inspect': card('Inspect disc condition. Use the applicable wear limits or measuring procedure if a check is needed; do not infer replacement from the interval alone.'),
  'Seat belts and buckles — inspect': card('Inspect belts and buckles for external damage and check their operation.', ['AP91.40-P-9150Z']),
  'Cabin dust filter — replace': card('Replace the heater/ventilation dust filter using the applicable equipment and access arrangement.', ['AP83.00-P-8381EA'], ['Cabin Filter','Cabin Air Filter','Pollen Filter']),
  'Fuel filter — replace': card('Replace the petrol fuel filter for the M111 PMS/PEC application. Follow WIS for safe fuel-system handling and check the connections for leaks after reassembly.', ['AP47.20-P-0780DB'], ['Fuel Filter', 'Fuel Filter Replacement']),
  'Air-conditioning refrigerant level — check': card('Check refrigerant level using the W202 code 580 (TAC) procedure. Refrigerant loss is a separate leak diagnosis; do not treat this as a scheduled recharge.', ['AP83.30-P-8312DA']),
  'Underbody and engine bay — check for leaks and damage': card('Visually inspect accessible components for leaks or damage. Record findings; diagnosis and repair are separate.', ['AP00.20-P-0053BA']),
  'Front axle joints and boots — inspect': card('Inspect front axle joints for play and rubber boots for damage according to the source procedure.', ['AP33.20-P-3353BA']),
  'Steering linkage and boots — inspect': card('Check the applicable track rod/linkage joints for play and inspect their boots.', ['AP46.00-P-4653BA']),
  'Propeller shaft flexible joints — inspect': card('Check the flexible couplings for damage or deformation. Replacement is a separate job.', ['AP41.10-P-4152Z']),
  'Steering fastenings — check': card('Check the steering mounting fasteners per the applicable WIS torque instruction; use the source values, not a generic torque.', ['AP46.20-P-4671BA']),
  'Power steering fluid level — check': card('Check and correct power steering fluid level using the source procedure. Investigate leakage separately.', ['AP46.00-P-4611BA']),
  'Auxiliary drive belt — inspect': card('Inspect the visible belt for wear. Replacement is a separate job; this task is not a periodic belt change.'),
  'Spark plugs — replace': card('Replace the spark plugs using the engine-specific procedure. Record actual mileage; existing owner-set intervals remain separate from the WIS worksheet.', ['AP15.10-P-1580CA'], ['Spark Plugs','Spark Plug Replacement']),
  'Coolant — replace': card('Replace coolant at the engine-specific interval. Verify the M111 cooling system method and approved fluid before work; the detailed procedure is not assumed from this worksheet.', [], ['Coolant Change','Coolant Replacement']),
  'Brake fluid change': card('Replace brake fluid, not just top up. Verify the applicable brake-system procedure before work.', [], ['Brake Fluid','Brake Fluid Replacement','Replace Brake Fluid']),
  'Chassis and body corrosion inspection': card('Inspect visible chassis and load-bearing body areas for corrosion and damage. Record any defect separately.', ['AP00.20-P-0090BA']),
  'Body paintwork inspection': card('Inspect exterior paintwork for damage and record any findings. Repairs are separate.', ['AP98.00-P-9850BA']),
}
const wisKey = ref => 'wis-' + ref.toLowerCase().replace(/[^a-z0-9]/g, '')
const taskKey = label => String(label ?? '').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()

export function procedureKeys(profile) {
  return [...new Set((profile?.rules || []).flatMap(rule => [rule.key, ...(CARDS[rule.item]?.refs || []).map(wisKey)]))]
}

const sourceInfo = (source, code) => ({
  id: source?.id ?? null,
  code,
  revision: source?.summary?.match(/\bversion\s+([A-Z0-9]+(?:\.[A-Z0-9]+)*)/i)?.[1] ?? null,
})

export function resolveTaskCards(profile, procedures) {
  const linked = sourcedItems(profile, procedures).map(rule => {
    const task = CARDS[rule.item]
    if (!task) return null
    const references = task.refs.map(code => {
      const matches = procedures.filter(p => p.id && p.job_key === wisKey(code) && p.status !== 'archived')
      return sourceInfo(matches.length === 1 ? matches[0] : null, code)
    })
    return { rule, task, references, worksheet: sourceInfo(rule.source, rule.reference) }
  }).filter(Boolean)
  const catalogue = profile?.documentRules || []
  const matched = new Map(linked.map(card => [card.rule.item, card]))
  if (!catalogue.length) return linked
  return catalogue.map(rule => {
    const imported = matched.get(rule.item)
    if (imported) return {
      ...imported,
      task: rule.task,
      references: [imported.worksheet],
      worksheet: rule.source,
    }
    return { rule, task: rule.task, references: rule.method ? [rule.method] : [], worksheet: rule.source }
  })
}

export function findTaskCard(cards, item) {
  const label = taskKey(item?.item)
  const matches = cards.filter(c => [c.rule.item, ...c.task.aliases].some(name => taskKey(name) === label))
  return matches.length === 1 ? matches[0] : null
}
