import {describe, expect, it} from 'vitest'
import {capture, checkSnapshot, tables} from './snapshot.js'
const owner = '11111111-1111-4111-8111-111111111111'
const other = '22222222-2222-4222-8222-222222222222'
const veh = '33333333-3333-4333-8333-333333333333'
const backup = rows => ({
  metadata:{app:'stallion-pit',version:2,owner,counts:Object.fromEntries(tables.map(t=>[t,(rows[t]??[]).length]))},
  data:Object.fromEntries(tables.map(t=>[t,rows[t]??[]])),
})
function api(errors={},rows={}) {
  return {from(table){
    return {select(){return this},eq(){return this},order(){return this},
      range(){const data=rows[table]??[];return errors[table]?{error:errors[table]}:{data,count:data.length}}}
  }}
}

describe('account backup validation',()=>{
  it('rejects an individual row owned by a different account',()=>{
    expect(()=>checkSnapshot(backup({vehicles:[{id:veh,user_id:other}]}),owner)).toThrow(/owner/i)
  })
  it('rejects invalid odometer types even when counts match',()=>{
    expect(()=>checkSnapshot(backup({vehicles:[{id:veh,user_id:owner}],fuel_logs:[{id:other,user_id:owner,vehicle_id:veh,odometer_km:'broken'}]}),owner)).toThrow(/odometer/)
  })
  it('accepts catalogue quantities such as AR while rejecting malformed order quantities',()=>{
    expect(()=>checkSnapshot(backup({ipc_parts:[{id:veh,user_id:owner,quantity:'AR'}]}),owner)).not.toThrow()
    expect(()=>checkSnapshot(backup({order_list_items:[{id:veh,user_id:owner,quantity:'AR'}]}),owner)).toThrow(/quantity/)
  })
  it('explicitly marks an optional legacy table missing, rather than representing it as an empty table',async()=>{
    const result=await capture(api({saved_parts:{code:'PGRST205',message:'not in schema cache'}}),{id:owner})
    expect(result.metadata.unavailableTables).toEqual(['saved_parts'])
    expect(result.data).not.toHaveProperty('saved_parts')
  })
  it('preserves legacy rows when the table is readable',async()=>{
    const rows=[{id:veh,user_id:owner}]
    const result=await capture(api({}, {saved_parts:rows}), {id:owner})
    expect(result.data.saved_parts).toEqual(rows)
  })
  it('does not turn permission errors or missing required tables into successful exports',async()=>{
    await expect(capture(api({saved_parts:{code:'42501',message:'permission denied'}}),{id:owner})).rejects.toThrow(/permission denied/)
    await expect(capture(api({vehicles:{code:'PGRST205',message:'not in cache'}}),{id:owner})).rejects.toThrow(/vehicles/)
  })
})
