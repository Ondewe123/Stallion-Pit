import { BACKUP_TABLES, buildBackup, validateBackup } from './backup.js'

// Present on some installations but absent from the checked-in migrations.
export const legacyTables = ['saved_parts','saved_part_prices','order_lists','order_list_items']
const numericFields = new Set(['odometer_km','next_due_odometer','km_since_last','volume_litres',
  'total_cost_kes','derived_price_per_litre','distance_km','duration_min','origin_lat','origin_lng',
  'destination_lat','destination_lng','price_kes','price_source_amount'])
export const tables = [...BACKUP_TABLES, 'ipc_catalogs','ipc_diagrams','ipc_parts','known_faults',
  'snag_ipc_parts','dtc_scans','dtc_library','saved_routes','user_settings',...legacyTables]

const parents = {
  vehicle_id:'vehicles', snag_id:'snags', work_order_id:'work_orders', service_log_id:'service_logs',
  scan_id:'dtc_scans', ipc_part_id:'ipc_parts', diagram_id:'ipc_diagrams', catalog_id:'ipc_catalogs',
  parts_id:'parts', part_id:'parts', parts_log_id:'parts', saved_part_id:'saved_parts',
  order_list_id:'order_lists',chosen_price_id:'saved_part_prices',maintenance_schedule_id:'maintenance_schedules',
  procedure_id:'procedures', run_id:'procedure_runs', template_item_id:'template_items',template_id:'maintenance_templates'
}
export function checkSnapshot(file, owner) {
  const issue=validateBackup(file)
  if(issue) throw Error(issue)
  const {metadata:m,data}=file
  if(m.version!==2 || !owner || m.owner!==owner) throw Error('Expected a version 2 export for this account.')
  const unavailable = m.unavailableTables ?? []
  if (!Array.isArray(unavailable) || new Set(unavailable).size !== unavailable.length ||
      unavailable.some(t => !legacyTables.includes(t) || Object.hasOwn(data,t) || Object.hasOwn(m.counts ?? {},t)))
    throw Error('Invalid list of unavailable tables.')
  const included=tables.filter(t=>!unavailable.includes(t))
  const ids={}
  for(const t of included) {
    const rows=data[t]
    if(!Array.isArray(rows) || m.counts?.[t]!==rows.length) throw Error('Missing table or count mismatch in '+t)
    ids[t]=new Set()
    for(const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row) || row.user_id !== owner)
        throw Error('Invalid record owner in '+t)
      for (const [field,value] of Object.entries(row))
        if ((numericFields.has(field) || (t==='order_list_items' && field==='quantity')) && value != null && !Number.isFinite(value))
          throw Error('Invalid number in '+t+'.'+field)
      const id=t==='user_settings'?row.key:row.id
      if(!id || ids[t].has(id)) throw Error('Missing or duplicate identifier in '+t)
      ids[t].add(id)
    }
  }
  for(const t of included) for(const row of data[t]) {
    for(const key of Object.keys(row)) {
      const target=parents[key]
      if(target && row[key]!=null && !ids[target]?.has(row[key])) throw Error('Broken reference in '+t+'.'+key)
    }
    for(const [key,target] of [['ipc_part_ids','ipc_parts'],['procedure_ids','procedures']])
      if(Array.isArray(row[key]) && row[key].some(id=>!ids[target]?.has(id))) throw Error('Broken reference in '+t+'.'+key)
  }
  return included.map(table=>({table,count:data[table].length}))
}

export async function capture(client,user,progress=()=>{}) {
  const file=buildBackup({},{exported_at:new Date().toISOString(),owner_email:user.email})
  const counts={}, unavailableTables=[]
  Object.assign(file.metadata,{version:2,owner:user.id,counts,unavailableTables})
  for(const t of tables) {
    const rows=file.data[t]=[]
    do {
      progress(t,rows.length)
      const {data,error,count}=await client.from(t).select('*',{count:'exact'})
        .eq('user_id',user.id).order(t==='user_settings'?'key':'id').range(rows.length,rows.length+499)
      if (error && !rows.length && counts[t] == null && legacyTables.includes(t) &&
          ['42P01','PGRST205'].includes(error.code)) {
        delete file.data[t]
        unavailableTables.push(t)
        break
      }
      if(error) throw Error(t+' — '+error.message)
      if(!Number.isInteger(count) || (counts[t]!=null && counts[t]!==count) || (!data?.length && count>rows.length))
        throw Error('Incomplete or changing table — '+t)
      counts[t]=count
      rows.push(...data)
    } while(rows.length<counts[t])
  }
  checkSnapshot(file,user.id)
  return file
}
