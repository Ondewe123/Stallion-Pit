import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useVehicle } from '../contexts/VehicleContext'
import { supabase } from '../lib/supabase'
import { buildToBuy, summarize, groupForPage, countByVehicle } from '../lib/calc/toBuy'
import { DUE_SOON_KM } from '../lib/calc/maintenance'
import AddPartPanel from '../components/AddPartPanel'
import '../styles/tobuy.css'

const WANTED_SHOWN = 8
const kes = (n) => (n == null ? '—' : Math.round(n).toLocaleString('en-US'))
const qty = (q) => (q == null ? '—' : Number(q).toLocaleString('en-US'))

// Say whichever axis (km or date) made the reminder overdue / due soon.
function dueText(i) {
  const km = (n) => Math.abs(Math.round(n)).toLocaleString('en-US')
  if (i.remKm != null && i.remKm < 0) return `Overdue by ${km(i.remKm)} km`
  if (i.remDays != null && i.remDays < 0) return `Overdue by ${Math.abs(i.remDays)} days`
  if (i.remKm != null && i.remKm <= DUE_SOON_KM) return `Due in ${km(i.remKm)} km`
  if (i.remDays != null) return `Due in ${i.remDays} days`
  return 'Due soon'
}

function Heading({ title, note }) {
  return (
    <div className="tobuy-heading"><h3>{title}</h3><span aria-hidden="true" />{note && <small>{note}</small>}</div>
  )
}

function SumNote({ items }) {
  const s = summarize(items)
  if (!s.count) return null
  return <>{s.count} {s.count === 1 ? 'item' : 'items'}{s.priced ? ` · KES ${kes(s.total)}` : ''}{s.unpriced ? ` · ${s.unpriced} not priced` : ''}</>
}

function PartRows({ items, showCar, carName }) {
  return items.map(i => (
    <tr key={i.key}>
      <td className="primary tobuy-part">
        {i.name}
        {(i.brand || i.partNumber) && <div className="tobuy-sub mono">{[i.brand, i.partNumber].filter(Boolean).join(' ')}</div>}
      </td>
      {showCar && <td className="tobuy-car">{carName(i.vehicleId)}</td>}
      <td className="mono tobuy-num" data-label="Qty">{qty(i.qty)}</td>
      <td className={`mono tobuy-num${i.cost == null ? ' tobuy-unpriced' : ''}`} data-label="KES">{i.cost == null ? 'not priced' : kes(i.cost)}</td>
    </tr>
  ))
}

export default function ToBuy() {
  const { vehicles, activeVehicle, selectVehicle } = useVehicle()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [car, setCar] = useState('all')
  const [showAllWanted, setShowAllWanted] = useState(false)
  const [openJobs, setOpenJobs] = useState([])
  const [adding, setAdding] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey(k => k + 1), [])

  useEffect(() => {
    let alive = true
    ;(async () => {
      const [wo, parts, sch, fuel, svc, sn] = await Promise.all([
        supabase.from('work_orders').select('id, vehicle_id, title, status, opened_at, work_order_parts(*), work_order_schedule_items(maintenance_schedule_id)'),
        supabase.from('parts').select('id, vehicle_id, part_name, part_number, oem_number, brand, quantity, unit_cost_kes, total_cost_kes, status, work_order_id').eq('status', 'Wanted'),
        supabase.from('maintenance_schedules').select('*'),
        supabase.from('fuel_logs').select('vehicle_id, odometer_km'),
        supabase.from('service_logs').select('vehicle_id, odometer_km'),
        supabase.from('snags').select('id, vehicle_id, title, status, work_order_id, snag_ipc_parts(id, quantity_needed, ipc_parts(part_number, name))').in('status', ['Open', 'In Progress']),
      ])
      if (!alive) return
      const failed = [wo, parts, sch, fuel, svc, sn].find(r => r.error)
      if (failed) setError('Could not load everything: ' + failed.error.message)
      const odoBy = {}
      for (const r of [...(fuel.data || []), ...(svc.data || [])]) odoBy[r.vehicle_id] = Math.max(odoBy[r.vehicle_id] || 0, Number(r.odometer_km || 0))
      setOpenJobs((wo.data || []).filter(w => ['Open', 'In Progress'].includes(w.status)).map(w => ({ id: w.id, title: w.title, vehicle_id: w.vehicle_id })))
      setData(buildToBuy({ workOrders: wo.data || [], parts: parts.data || [], schedules: sch.data || [], snags: sn.data || [], odoBy }))
    })()
    return () => { alive = false }
  }, [reloadKey])

  const carName = (id) => vehicles.find(v => v.id === id)?.name || '—'
  const openOnCar = (vehicleId, path, state) => {
    const v = vehicles.find(x => x.id === vehicleId)
    if (v) selectVehicle(v)
    navigate(path, state ? { state } : undefined)
  }

  const header = (
    <div className="page-header tobuy-header">
      <div>
        <h2>To buy</h2>
        <p className="page-sub">Parts for open jobs, due reminders, snags and the wanted list · all cars</p>
      </div>
      {data && !adding && <button className="btn-primary tobuy-add-btn" onClick={() => setAdding(true)}>+ Add part</button>}
    </div>
  )
  if (!data) return <div className="page tobuy-page">{header}{error ? <div className="form-error">{error}</div> : <div className="placeholder-card"><p>Loading...</p></div>}</div>

  const counts = countByVehicle(data)
  const shown = car === 'all' ? data : data.filter(i => i.vehicleId === car)
  const groups = groupForPage(shown)
  const total = summarize(shown)
  const showCar = car === 'all'
  const wantedShown = showAllWanted ? groups.wanted : groups.wanted.slice(0, WANTED_SHOWN)
  const carsWithItems = vehicles.filter(v => counts[v.id])

  return (
    <div className="page tobuy-page">
      {header}
      {error && <div className="form-error">{error}</div>}

      {adding && (
        <AddPartPanel vehicles={vehicles} jobs={openJobs} onAdded={reload} onClose={() => setAdding(false)}
          initialVehicleId={car !== 'all' ? car : activeVehicle?.id} />
      )}

      <div className="tobuy-bar">
        <div className="tobuy-totals" aria-label="Totals">
          <div><strong>{total.count}</strong><span>to buy</span></div>
          <div><strong>{total.priced ? kes(total.total) : '—'}</strong><span>KES priced</span></div>
          <div className={total.unpriced ? 'tobuy-warn' : ''}><strong>{total.unpriced}</strong><span>not priced</span></div>
        </div>
        <div className="tobuy-cars" role="group" aria-label="Car">
          <button className={`row-btn ${car === 'all' ? 'tobuy-car-active' : ''}`} onClick={() => setCar('all')}>All cars <b>{data.length}</b></button>
          {carsWithItems.map(v => (
            <button key={v.id} className={`row-btn ${car === v.id ? 'tobuy-car-active' : ''}`} onClick={() => setCar(v.id)}>{v.name} <b>{counts[v.id]}</b></button>
          ))}
        </div>
      </div>

      {shown.length === 0 && <div className="placeholder-card"><p>Nothing to buy{car === 'all' ? '' : ` for ${carName(car)}`}. Parts appear here when you plan them on a job, a reminder comes due, or you log a part as Wanted.</p></div>}

      {groups.jobs.length > 0 && (
        <section>
          <Heading title="Jobs" note={<SumNote items={groups.jobs.flatMap(g => g.items)} />} />
          {groups.jobs.map(g => (
            <div key={g.jobId} className="tobuy-group">
              <div className="tobuy-group-head">
                <button className="tobuy-link" onClick={() => openOnCar(g.vehicleId, '/work-orders', { openJob: g.jobId })}>{g.title}</button>
                <span>{showCar ? `${carName(g.vehicleId)} · ` : ''}<SumNote items={g.items} /></span>
              </div>
              <div className="table-wrapper">
                <table className="data-table tobuy-table">
                  <thead><tr><th>Part</th><th className="tobuy-num">Qty</th><th className="tobuy-num">KES</th></tr></thead>
                  <tbody><PartRows items={g.items} showCar={false} carName={carName} /></tbody>
                </table>
              </div>
            </div>
          ))}
        </section>
      )}

      {groups.due.length > 0 && (
        <section>
          <Heading title="Due reminders" note={`${groups.due.length} due · parts as listed on the reminder`} />
          <div className="table-wrapper">
            <table className="data-table tobuy-table">
              <thead><tr><th>Reminder</th>{showCar && <th>Car</th>}<th>Parts to buy</th><th>When</th></tr></thead>
              <tbody>
                {groups.due.map(i => (
                  <tr key={i.key}>
                    <td className="primary tobuy-part">
                      <button className="tobuy-link" onClick={() => openOnCar(i.vehicleId, '/maintenance')}>{i.name}</button>
                    </td>
                    {showCar && <td className="tobuy-car">{carName(i.vehicleId)}</td>}
                    <td className={`tobuy-detail${i.detail ? '' : ' tobuy-unpriced'}`}>{i.detail || 'No parts listed yet. Add them on the reminder.'}</td>
                    <td className="tobuy-when"><span className={`badge ${i.status === 'overdue' ? 'badge-red' : 'badge-amber'}`}>{dueText(i)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {groups.snags.length > 0 && (
        <section>
          <Heading title="Snags without a job" note={<SumNote items={groups.snags.flatMap(g => g.items)} />} />
          {groups.snags.map(g => (
            <div key={g.snagId} className="tobuy-group">
              <div className="tobuy-group-head">
                <button className="tobuy-link" onClick={() => openOnCar(g.vehicleId, '/snags')}>{g.title}</button>
                <span>{showCar ? `${carName(g.vehicleId)} · ` : ''}<SumNote items={g.items} /></span>
              </div>
              <div className="table-wrapper">
                <table className="data-table tobuy-table">
                  <thead><tr><th>Part</th><th className="tobuy-num">Qty</th><th className="tobuy-num">KES</th></tr></thead>
                  <tbody><PartRows items={g.items} showCar={false} carName={carName} /></tbody>
                </table>
              </div>
            </div>
          ))}
        </section>
      )}

      {groups.wanted.length > 0 && (
        <section>
          <Heading title="Wanted list" note={<>not tied to a job · <SumNote items={groups.wanted} /></>} />
          <div className="table-wrapper">
            <table className="data-table tobuy-table">
              <thead><tr><th>Part</th>{showCar && <th>Car</th>}<th className="tobuy-num">Qty</th><th className="tobuy-num">KES</th></tr></thead>
              <tbody><PartRows items={wantedShown} showCar={showCar} carName={carName} /></tbody>
            </table>
          </div>
          {groups.wanted.length > WANTED_SHOWN && (
            <button className="row-btn tobuy-more" onClick={() => setShowAllWanted(s => !s)}>
              {showAllWanted ? 'Show fewer' : `Show all ${groups.wanted.length} (${groups.wanted.length - WANTED_SHOWN} more)`}
            </button>
          )}
        </section>
      )}
    </div>
  )
}
