const day = 86400000
const date = t => Number.isFinite(t) && Math.abs(t)<=8640000000000000 ? new Date(t).toISOString().slice(0,10) : null
const norm = x => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g,'')
export const missingCost = x => x == null || String(x).trim() === '' || !Number.isFinite(+x)

// All flags are transient. Keep cash totals, recorded distance and source rows intact.
export function inspectFuel(rows) {
  const sorted = rows.filter(r=>r.logged_at).sort((a,b) => a.logged_at.localeCompare(b.logged_at) || a.odometer_km-b.odometer_km)
  let anchor = null, litres = 0, km = 0, volume = 0, last = null
  const flags = []
  for (const [i,r] of sorted.entries()) {
    const prev = sorted[i-1]
    if (r.exclude_from_economy) { anchor = null; litres = 0; continue }
    if (prev && !prev.exclude_from_economy) {
      const delta = r.odometer_km - prev.odometer_km
      const baseline = km ? 100*volume/km : null
      const rate = 100*r.volume_litres/delta
      if (delta < 0 || !(+r.volume_litres > 0) ||
          (delta > 800 && rate < (baseline ? Math.min(4,baseline*.45) : 2)) ||
          (delta > 0 && rate < 2 && Date.parse(r.logged_at)-Date.parse(prev.logged_at)>90*day)) {
        flags.push({row:r, delta, from:prev.logged_at})
        anchor = null; litres = 0
      }
    }
    if (anchor) litres += +r.volume_litres
    if (r.is_partial === false) {
      if (anchor && r.odometer_km > anchor.odometer_km) {
        km += r.odometer_km-anchor.odometer_km
        volume += litres
        last = r.logged_at
      }
      anchor = r; litres = 0
    }
  }
  const blocked = new Set(flags.map(f=>f.row))
  return {flags, last, reference:km ? 100*volume/km : null,
    clean:rows.map(r=>blocked.has(r) ? {...r,exclude_from_economy:true} : r)}
}

export function forecasts(rows, schedules, today) {
  const log = rows.filter(x=>x.logged_at && +x.odometer_km>0 && x.logged_at<=today)
    .sort((a,b)=>a.logged_at.localeCompare(b.logged_at)||a.odometer_km-b.odometer_km)
  const end = log.at(-1)
  const window = log.filter(x=>Date.parse(end.logged_at)-Date.parse(x.logged_at)<=90*day)
  const span = end && (Date.parse(end.logged_at)-Date.parse(window[0].logged_at))/day
  const pace = span>=21 && window.length>=3 && Date.parse(today)-Date.parse(end.logged_at)<=45*day &&
    window.every((x,i)=>!i || x.odometer_km>=window[i-1].odometer_km)
    ? (end.odometer_km-window[0].odometer_km)/span : 0
  return schedules.filter(s=>s.is_active!==false).map(s=>{
    const left = end && s.next_due_odometer!=null ? s.next_due_odometer-end.odometer_km : null
    const eta = pace>0 && left>0 ? date(Date.parse(end.logged_at)+Math.ceil(left/pace)*day) : null
    const due = [eta,s.next_due_date].filter(Boolean).sort()[0]
    return {item:s.item,left,due,estimated:!!eta && due===eta,asOf:end?.logged_at,pace}
  }).sort((a,b)=>Number(b.left!=null && b.left<0)-Number(a.left!=null && a.left<0) ||
    (a.due||'9999').localeCompare(b.due||'9999'))
}

// Compare observations only. Absence never proves clearance.
export function compareScans(scans,codes) {
  const [latest,prior] = [...scans].sort((a,b)=>b.scanned_at.localeCompare(a.scanned_at))
  if (!prior) return null
  const keys = scan => new Set(codes.filter(c=>c.scan_id===scan.id && c.vehicle_id===scan.vehicle_id)
    .map(c=>[c.module||'Unknown',c.code].join(' · ')))
  if (latest.vehicle_id!==prior.vehicle_id) return null
  const a=keys(latest), b=keys(prior)
  return {latest,prior,repeated:[...a].filter(k=>b.has(k)),recent:[...a].filter(k=>!b.has(k)),earlier:[...b].filter(k=>!a.has(k))}
}

export function suggestions(snags,codes,faults) {
  return snags.flatMap(s=>{
    const words = new Set((s.title+' '+(s.description||'')).toUpperCase().match(/[A-Z0-9]+/g))
    const matches = [...new Set(codes.filter(c=>c.vehicle_id===s.vehicle_id && !c.snag_id &&
      words.has(String(c.code).toUpperCase())).map(c=>c.code))]
    const linked = faults.filter(f=>f.vehicle_id===s.vehicle_id && f.snag_id===s.id)
    return matches.length || linked.length ? [{title:s.title,matches,linked}] : []
  })
}

export function purchaseChecks(parts,orders,schedules=[]) {
  const demand = parts.filter(p=>p.status==='Wanted').map(p=>({...p,source:'wish list'}))
  for(const o of orders.filter(o=>['Open','In Progress'].includes(o.status))) {
    for(const p of o.work_order_parts||[]) if(p.status==='Planned' && !p.parts_id)
      demand.push({...p,vehicle_id:o.vehicle_id,source:o.title})
  }
  for(const s of schedules) demand.push({vehicle_id:s.vehicle_id,part_name:s.item,source:'schedule'})
  const stock=parts.filter(p=>['Purchased','In Stock'].includes(p.status))
  const alerts=[]
  for(const [i,p] of demand.entries()) {
    const pn=norm(p.part_number||p.oem_number)
    const same=q=>p.vehicle_id===q.vehicle_id && !!pn && pn===norm(q.part_number||q.oem_number)
    const duplicate=demand.slice(0,i).find(same)
    if(duplicate) alerts.push([p.part_number||p.oem_number,'Repeated demand',duplicate.source+' / '+p.source])
    for(const q of stock.filter(q=>q.vehicle_id===p.vehicle_id)) {
      const name=norm(p.part_name)
      if(same(q) || (name.length>=6 && norm(q.part_name).startsWith(name)))
        alerts.push([q.part_name,same(q)?'Stock number match':'Possible stock match',p.source+' · verify fit and quantity'])
    }
  }
  return alerts
}
