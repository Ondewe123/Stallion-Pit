import { expect, it } from 'vitest'
import { scheduleProfile, isTracked } from './procedureSchedule'
import { resolveTaskCards } from './maintenanceTaskCard'
const car = {make:'Volkswagen',model:'Polo',year:2004,engine_code:'BBY'}
const brakeDoc = {id:'real-elsa',job_key:'elsa-33420387',title:'47.17 Changing brake fluid (every 2 years)'}
const cards=(v=car, docs=[])=>resolveTaskCards(scheduleProfile(v),docs)
it('shows VW intervals and task methods without importing or fabricating any procedure records',()=>{
  const all=cards()
  const get=item=>all.find(c=>c.rule.item===item)
  expect(all.length).toBeGreaterThanOrEqual(25)
  expect(get('Engine oil and filter — replace').rule).toMatchObject({km:15000,months:12,fixed:true})
  expect(get('Door check straps — lubricate').rule).toMatchObject({km:30000,months:24,fixed:true})
  expect(get('Spark plugs — replace').rule).toMatchObject({km:60000,months:48})
  expect(get('Cabin dust filter — replace').rule).toMatchObject({km:30000,months:24})
  expect(get('Engine air filter — replace').rule).toMatchObject({km:60000,months:48})
  expect(get('Wipers and washers — check').worksheet.href).toBeTruthy()
  expect(get('Wipers and washers — check').task.summary.join(' ')).toMatch(/spray/i)
  expect(get('Spark plugs — replace').references.every(ref=>!/^AP/.test(ref.code))).toBe(true)
})
it('keeps timing belt inspection reference-only and does not import another engine replacement cadence',()=>{
  const all=cards()
  const timing=all.find(c=>c.rule.item==='Timing belts — inspect')
  expect(timing.rule).toMatchObject({referenceOnly:true,intervalLabel:'First at 90,000 km; every 30,000 km thereafter'})
  expect(all.some(c=>/timing.*replace|^Fuel filter|^Coolant — replace/i.test(c.rule.item))).toBe(false)
  expect(scheduleProfile({...car,engine_code:'BKY'})).toBeNull()
})
it('uses the in-app Elsa procedure when present without duplicating brake fluid',()=>{
  for(const docs of [[],[brakeDoc]]){
    const rows=cards(car,docs).filter(c=>c.rule.item==='Brake fluid change')
    expect(rows.length).toBe(1)
    expect(rows[0].rule).toMatchObject({months:24,km:null})
    expect(rows[0].worksheet.href).toBeTruthy()
    expect(rows[0].references[0].id).toBe(docs.length?'real-elsa':null)
  }
})
it('distinguishes confirmed fixed PR codes, LongLife and unknown without overwriting existing rows',()=>{
  expect(scheduleProfile(car).fixedMode).toBe('unknown')
  expect(scheduleProfile({...car,option_codes:['QG2']}).fixedMode).toBe('fixed')
  expect(scheduleProfile({...car,option_codes:['QG1']}).fixedMode).toBe('longlife')
  const oil=cards().find(c=>c.rule.item==='Engine oil and filter — replace')
  expect(isTracked(oil.rule,[{item:'Engine Oil & Filter',time_interval_months:6}])).toBe(true)
  const air=cards().find(c=>c.rule.item==='Engine air filter — replace')
  expect(isTracked(air.rule,[{item:'Air Filter',time_interval_months:6}])).toBe(true)
})
