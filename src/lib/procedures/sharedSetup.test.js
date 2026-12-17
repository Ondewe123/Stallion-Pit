import { expect, it } from 'vitest'
import { planSetup, runCandidate, sharedSetup } from './sharedSetup'

const polo = { id:'reading', vehicle:'polo', tools:['ThinkDiag'], access:['front left wheel off'] }
const step = (step_no,text,rest={}) => ({step_no,step_text_snapshot:text,...rest})
const run = (id, rest={}) => ({
  id, vehicle_id:'polo', procedure_id:'plan-'+id, status:'planned',
  procedures:{id:'plan-'+id,vehicle_id:'polo',title:id,tools:['OBD-II scanner']},
  procedure_run_steps:[step(1,'Wait until warm.'),step(3,'Record the OBD live data.')],
  ...rest,
})
it('defaults to same car, sorts real dates, excludes current run and finished runs',()=>{
  const candidates=[run('later',{work_order_id:'l',work_orders:{id:'l',vehicle_id:'polo',status:'Open',target_date:'2026-12-22'}}),run('reading'),run('closed',{status:'done'}),run('early',{work_order_id:'e',work_orders:{id:'e',vehicle_id:'polo',status:'In Progress',target_date:'2026-12-18'}})].map(r=>runCandidate(r)).filter(Boolean)
  expect(sharedSetup(polo,candidates).map(x=>[x.id,x.reasons,x.stepNumber])).toEqual([['early',['OBD scanner'],3],['later',['OBD scanner'],3]])
})
it('recognizes exact prep instructions without inferring opposite side, blanket or conditional work',()=>{
  expect(planSetup([],[
    step(1,'Remove the left front wheel.'),
    step(2,'If needed, remove the front right wheel.'),
    step(3,'Do not remove the right rear wheel.'),
    step(4,'Remove both front wheels.'),
    step(5,'Remove the front right wheel speed sensor.'),
  ]).access).toEqual(['front left wheel off'])
})
it('recognizes explicit scanner requirements but ignores mere notes or scanner disconnection',()=>{
  expect(planSetup([], [step(1,'Use a diagnostic scan tool to record faults.')]).tools).toEqual(['obd scanner'])
  expect(planSetup([], [step(1,'Disconnect the OBD scanner.'),step(2,'Do not connect the OBD scanner.')]).tools).toEqual([])
})
it('never suggests a run on a closed parent, with incompatible vehicle IDs, or already locally finished',()=>{
  expect(runCandidate(run('closed',{snag_id:'s',snags:{id:'s',vehicle_id:'polo',status:'Resolved'}}))).toBeNull()
  expect(runCandidate(run('wrong',{vehicle_id:'other'}))).toBeNull()
  expect(runCandidate(run('same'),[{kind:'finish', status:'done'}])).toBeNull()
})
it('ignores all-ticked runs and uses the earliest unfinished matching step',()=>{
  const a=run('later')
  expect(runCandidate(a,[{kind:'step',step_no:3,done_at:'2026-12-17',skipped:false,client_updated_at:'2026-12-17T07:00:00Z'}]).stepNumber).toBe(1)
  expect(runCandidate(a,[{kind:'step',step_no:3,done_at:'2026-12-17',skipped:false,client_updated_at:'2026-12-17T07:00:00Z'},{kind:'step',step_no:1,skipped:true,done_at:null,client_updated_at:'2026-12-17T07:00:00Z'}])).toBeNull()
})
it('scanner mode includes other cars only for scanner work, and deduplicates',()=>{
  const otherVar=run('benz',{vehicle_id:'benz',procedure_id:'benz-plan',procedures:{id:'benz-plan',vehicle_id:'benz',title:'C180 scan',tools:['OBD scanner']}})
  const otherAccess=run('h',{vehicle_id:'benz',procedure_id:'h-plan',procedures:{id:'h-plan',vehicle_id:'benz',title:'C180 hose',tools:[]},procedure_run_steps:[step(1,'Remove the left front wheel.')]})
  const candidates=[runCandidate(otherVar),runCandidate(otherAccess),runCandidate(otherVar)]
  expect(sharedSetup(polo,candidates)).toEqual([])
  expect(sharedSetup(polo,candidates,'scanner').map(x=>x.id)).toEqual(['benz'])
})
it('shows access reason and jumps to the access-related step',()=>{
  const task=runCandidate(run('hose',{procedures:{vehicle_id:'polo',title:'Hose',tools:[]},procedure_run_steps:[step(1,'Confirm the car is secured.'),step(2,'Remove the front-left wheel.')]}))
  expect(sharedSetup(polo,[task]).map(x=>[x.reasons,x.stepNumber])).toEqual([[['Front-left wheel off'],2]])
})
