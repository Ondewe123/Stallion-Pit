import {it,expect} from 'vitest'
import {inspectFuel,forecasts,compareScans,suggestions,purchaseChecks,missingCost} from './intelligence'
import {capture,checkSnapshot,tables} from './snapshot'
import {totalRouteCost} from './calc/routeCost'
const fuel=[['06-07',158488,50],['06-24',159037,41.589],['07-03',159536,35.196],['08-12',160168,46.729],['11-11',162438,13.222]].map(([d,odometer_km,volume_litres],i)=>({logged_at:'2026-'+d,odometer_km,volume_litres,is_partial:i===4}))
it('flags a gap without mutating the newest-first input',()=>{
 const result=inspectFuel([...fuel].reverse())
 expect(result.reference).toBeCloseTo(7.35)
 expect(result.flags[0].delta).toBe(2270)
 expect(result.clean[0].exclude_from_economy).toBe(true)
 expect(fuel[4].exclude_from_economy).toBeUndefined()
})
it('retains normal partials and explicit exclusions',()=>{
 expect(inspectFuel(fuel.slice(0,4)).flags).toEqual([])
 expect(inspectFuel(fuel.map(x=>({...x,exclude_from_economy:true}))).reference).toBeNull()
})
it('forecasts from last reading and suppresses stale pace',()=>{
 const items=[{item:'Oil',next_due_odometer:161848}]
 expect(forecasts(fuel.slice(0,4),items,'2026-08-13')[0].due).toBe('2026-10-17')
 expect(forecasts(fuel.slice(0,4),items,'2026-12-14')[0].due).toBeUndefined()
})
it('deduplicates observations per module without inferring clearance',()=>{
 const scans=[{id:1,scanned_at:'2026-01-01'},{id:2,scanned_at:'2026-02-01'}]
 const codes=[1,1,2].map(scan_id=>({scan_id,module:'M',code:'X'}))
 expect(compareScans(scans,codes).repeated).toEqual(['M · X'])
 expect(compareScans(scans.slice(1),codes)).toBeNull()
})
it('suggests only exact code matches on the same car',()=>{
 const snags=[{title:'EPC (P1639)',vehicle_id:1}]
 const c={vehicle_id:1,code:'P1639'}
 expect(suggestions(snags,[c,c],[])[0].matches).toEqual(['P1639'])
 expect(suggestions(snags,[{...c,vehicle_id:2},{...c,code:'P163'}],[])).toEqual([])
})
it('checks stock and repeated part numbers within a vehicle',()=>{
 const p={vehicle_id:1,status:'Wanted',part_number:'ABC-123'}
 expect(purchaseChecks([p,{...p,part_number:'abc123'},{...p,vehicle_id:2}],[])).toHaveLength(1)
 expect(purchaseChecks([p,{...p,status:'In Stock'}],[])).toHaveLength(1)
})
it('distinguishes zero rates from unset rates',()=>{
 expect(missingCost(0)).toBe(false)
 expect(missingCost(null)).toBe(true)
 expect(totalRouteCost(100,{},8,200).totalCost).toBeNull()
 expect(totalRouteCost(100,{running_cost_km:0},8,200).totalCost).toBe(1600)
})
const client=(broken=false)=>({from(t){return {select(){return this},eq(column,owner){expect([column,owner]).toEqual(['user_id','me']);return this},order(){return this},range(a){
 const count=t==='vehicles'?1201:0
 return {count,data:Array.from({length:broken&&a?0:Math.min(count-a,300)},(_,i)=>({id:'v'+(i+a),user_id:'me'}))}
}}}})
it('exports through a lower server cap and checks missing tables and dangling references',async()=>{
 const file=JSON.parse(JSON.stringify(await capture(client(),{id:'me'})))
 expect(checkSnapshot(file,'me')).toHaveLength(tables.length)
 expect(file.data.vehicles).toHaveLength(1201)
 expect(()=>checkSnapshot(file,'other')).toThrow()
 file.data.snags.push({id:'s',vehicle_id:'unknown',user_id:'me'}); file.metadata.counts.snags++
 expect(()=>checkSnapshot(file,'me')).toThrow(/reference/)
 delete file.data.ipc_parts
 expect(()=>checkSnapshot(file,'me')).toThrow(/Missing/)
})
it('rejects short reads',async()=>{await expect(capture(client(true),{id:'me'})).rejects.toThrow(/Incomplete/)})
