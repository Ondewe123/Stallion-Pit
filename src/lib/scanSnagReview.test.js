import { expect, it } from 'vitest'
import { scanSnagRecurrences, recurrencePatch, verifyObservation } from './scanSnagReview'
const snag={id:'snag',vehicle_id:'car',title:'ABS fault',status:'Resolved',resolved_at:'2026-12-10',resolution_note:'Repaired and tested.'}
const sessions=[
  {id:'old',vehicle_id:'car',scanned_at:'2026-12-07T00:00:00Z'},
  {id:'new',vehicle_id:'car',scanned_at:'2026-12-11T00:00:00Z'},
]
const old={id:'row1',vehicle_id:'car',scan_id:'old',snag_id:'snag',module:'03 Brakes / ABS',code:'00778'}
const recent={id:'row2',vehicle_id:'car',scan_id:'new',module:'03 ABS',code:'00778'}
const review=(codes=[old,recent],scans=sessions,snags=[snag])=>scanSnagRecurrences('car',snags,scans,codes)

it('requires linked earlier evidence and presents one exact same-address recurrence',()=>{
 const rows=review()
 expect(rows).toHaveLength(1)
 expect(rows[0]).toMatchObject({snag,observation:recent,scan:sessions[1],scanDay:'2026-12-11'})
 expect(review([old,recent,{...recent,id:'dup'}])).toHaveLength(1)
 expect(review([{...old,snag_id:null},recent])).toEqual([])
})
it('does not suggest on absence, a text-similar code, different module, missing module, unproven source or cleared code',()=>{
 for(const row of [{...recent,code:'00779'},{...recent,module:'44 Steering'},{...recent,module:'Other'},{...recent,module:null},{...recent,scan_id:null},{...recent,cleared:true},{...recent,snag_id:'other'}]){
  expect(review([old,row])).toEqual([])
 }
 expect(review([old])).toEqual([])
})
it('does not reopen open rows, a different vehicle, pre-closure or same local day',()=>{
 expect(review([old,recent],sessions,[{...snag,status:'Open'}])).toEqual([])
 expect(review([old,{...recent,vehicle_id:'other'}])).toEqual([])
 expect(review([old,recent],[sessions[0],{...sessions[1],scanned_at:'2026-12-09T21:10:00Z'}])).toEqual([])
})
it('does not guess which of two snags an unlinked recurrence belongs to',()=>{
 const another={...snag,id:'other'}
 const both=[old,{...old,id:'prior2',snag_id:'other'}]
 expect(review([...both,recent],sessions,[snag,another])).toEqual([])
 expect(review([...both,{...recent,snag_id:'snag'}],sessions,[snag,another])).toHaveLength(1)
})
it('records the evidence and existing resolution without silently changing DTCs',()=>{
 const [row]=review()
 expect(verifyObservation(row,recent,sessions[1])).toBe(true)
 expect(verifyObservation(row,{...recent,module:'15 Airbag'},sessions[1])).toBe(false)
 expect(recurrencePatch(row)).toMatchObject({status:'Open',resolved_at:null})
 expect(recurrencePatch(row).resolution_note).toMatch(/Repaired and tested\.[\s\S]*2026-12-10[\s\S]*00778[\s\S]*2026-12-11/)
})
