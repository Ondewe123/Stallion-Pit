import { expect, it } from 'vitest'
import { scheduleProfile } from './procedureSchedule'
import { findTaskCard, procedureKeys, resolveTaskCards } from './maintenanceTaskCard'

const m = { make: 'Mercedes-Benz', model: 'C180', year: 1996 }
const w = { id:'wipers', job_key:'wis-ap8235p8252ba', title:'Windshield wipers, windshield washer system - operational inspection', summary:'Doc AP82.35-P-8252BA, version 0502.', status:'draft' }
const sheet = { id:'sheet', job_key:'wis-ap0020p0013a', title:'00.20 Inspection service every 15000 km/annually', summary:'Doc AP00.20-P-0013A, version 0500.', status:'draft' }
const profile = scheduleProfile(m)

it('opens the W202 wiper job as a scope summary with the exact operational WIS revision', () => {
  const c = findTaskCard(resolveTaskCards(profile, [sheet,w]), {item:'Wipers and washers — check'})
  expect(c.task.summary.join(' ')).toMatch(/park position.*no dismantling/i)
  expect(c.worksheet).toMatchObject({id:'sheet',revision:'0500'})
  expect(c.references[0]).toMatchObject({id:'wipers',revision:'0502', code:'AP82.35-P-8252BA'})
  expect(c.references[1].id).toBeNull()
  expect(procedureKeys(profile)).toContain(w.job_key)
})

it('only wraps known matching tasks; a repair or top-up is not the inspection', () => {
  const cards = resolveTaskCards(profile, [sheet])
  expect(findTaskCard(cards, {item:'Windshield wipers and washers'})).toBeTruthy()
  expect(findTaskCard(cards, {item:'Wiper linkage rebuild'})).toBeNull()
  expect(findTaskCard(cards, {item:'Wipers and washers top-up'})).toBeNull()
})

it('does not link an ambiguous or archived operation and preserves source metadata', () => {
  const cards = resolveTaskCards(profile, [sheet,w,{...w,id:'duplicate'}])
  expect(findTaskCard(cards,{item:'Wipers and washers — check'}).references[0].id).toBeNull()
  const refreshed = resolveTaskCards(profile,[sheet,{...w,status:'archived'}])
  expect(findTaskCard(refreshed,{item:'Wipers and washers — check'}).references[0].id).toBeNull()
})

it('shows omitted WIS throttle work at the major-service cadence, not door-hinge or optional jobs', () => {
  const major = { id:'major', job_key:'wis-ap0020p0014a', title:'00.20 Maintenance service every 30 000 km/2 years' }
  const throttle = { id:'throttle', job_key:'wis-ap3010p3022z', title:'Lubricate joint areas of throttle control', summary:'Doc AP30.10-P-3022Z, version 0108.', status:'draft' }
  const cards = resolveTaskCards(profile,[major,throttle])
  const linkage = findTaskCard(cards, {item:'Throttle-control linkage — lubricate and inspect'})
  expect(linkage.rule).toMatchObject({km:30000,months:24})
  expect(linkage.references[0]).toMatchObject({id:'throttle',revision:'0108'})
  expect(linkage.task.summary.join(' ')).toMatch(/external.*not.*throttle body/i)
  expect(findTaskCard(cards, {item:'Door hinges — lubricate'})).toBeNull()
  expect(profile.conditional.some(x => /sunroof/i.test(x.item))).toBe(true)
})

it('keeps the factory programme distinct from conditional, excluded and owner work', () => {
  const labels = entries => entries.map(s => s.item).join(' | ')
  expect(profile.sourceAudit.map(s => s.title).join(' ')).toMatch(/v0500.*v0604.*sign-off/i)
  expect(labels(profile.conditional)).toMatch(/fuel filter/i)
  expect(labels(profile.excluded)).toMatch(/Automatic transmission/)
  expect(labels(profile.owner)).toMatch(/Door hinges/)
  expect(labels(profile.rules)).not.toMatch(/door hinges|automatic transmission|fuel filter/i)
})
