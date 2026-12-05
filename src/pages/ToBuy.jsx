import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useVehicle } from '../contexts/VehicleContext'
import { supabase } from '../lib/supabase'
import { buildToBuy, summarize, groupForPage, countByVehicle, toBuyOnly } from '../lib/calc/toBuy'
import { DUE_SOON_KM } from '../lib/calc/maintenance'
import AddPartPanel from '../components/AddPartPanel'
import { buyDefaults, buildBuyWrites, boughtFromParts } from '../lib/calc/buyPart'
import '../styles/tobuy.css'

const WISH_SHOWN = 8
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

const todayStr = () => new Date().toLocaleDateString('en-CA')

// Inline "Bought" form: how many, KES each, shop, date (and the part name for a reminder).
function BuyForm({ item, cols, shops, onDone, onCancel }) {
  const [f, setF] = useState(() => ({ ...buyDefaults(item), date: todayStr() }))
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }))
  const save = async (e) => {
    e.preventDefault()
    let w
    try { w = buildBuyWrites(item, f, todayStr()) } catch (x) { return setErr(x.message) }
    setBusy(true); setErr(null)
    try {
      if (w.updatePart) {
        const { error } = await supabase.from('parts').update(w.updatePart.patch).eq('id', w.updatePart.id)
        if (error) throw error
      }
      if (w.insertPart) {
        const { data, error } = await supabase.from('parts').insert([w.insertPart]).select('id').single()
        if (error) throw error
        if (w.updateWoPart) {
          const { error: e2 } = await supabase.from('work_order_parts').update({ ...w.updateWoPart.patch, parts_id: data.id }).eq('id', w.updateWoPart.id)
          if (e2) throw e2
        }
      }
      onDone()
    } catch (x) {
      setErr('Could not save: ' + (x?.message || x)); setBusy(false)
    }
  }
  return (
    <tr className="tobuy-buy-row">
      <td colSpan={cols}>
        <form className="tobuy-buy" onSubmit={save}>
          {item.source === 'due' && (
            <label className="tobuy-buy-name">Part<input value={f.name} onChange={set('name')} required /></label>
          )}
          <label>Qty<input type="number" min="0" step="any" inputMode="decimal" value={f.qty} onChange={set('qty')} required /></label>
          <label>KES each<input type="number" min="0" step="any" inputMode="decimal" value={f.unitKes ?? ''} onChange={set('unitKes')} placeholder="price" /></label>
          <label>Shop<input list="tobuy-shops" value={f.shop} onChange={set('shop')} placeholder="where" /></label>
          <label>Date<input type="date" value={f.date} onChange={set('date')} required /></label>
          <div className="tobuy-buy-actions">
            <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save as bought'}</button>
          </div>
          {err && <div className="form-error">{err}</div>}
          <datalist id="tobuy-shops">{shops.map(x => <option key={x} value={x} />)}</datalist>
        </form>
      </td>
    </tr>
  )
}

function BuyButton({ item, buying, onBuy }) {
  return (
    <td className="tobuy-act">
      {buying !== item.key && <button className="row-btn tobuy-bought-btn" onClick={() => onBuy(item.key)}>Bought</button>}
    </td>
  )
}

// Wish list row: not to buy until it is on a job, so it offers "Add to job" instead of Bought.
function WishRow({ item, showCar, carName, jobs, onLinked, onNewJob }) {
  const carJobs = jobs.filter(j => j.vehicle_id === item.vehicleId)
  const [jobId, setJobId] = useState(carJobs[0]?.id || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const link = async () => {
    if (!jobId) return
    setBusy(true); setErr(null)
    const { error } = await supabase.from('parts').update({ work_order_id: jobId }).eq('id', item.partId)
    if (error) { setErr(error.message); setBusy(false); return }
    onLinked(item.name, carJobs.find(j => j.id === jobId)?.title)
  }
  return (
    <tr>
      <td className="primary tobuy-part">
        {item.name}
        {(item.brand || item.partNumber) && <div className="tobuy-sub mono">{[item.brand, item.partNumber].filter(Boolean).join(' ')}</div>}
        {err && <div className="form-error">{err}</div>}
      </td>
      {showCar && <td className="tobuy-car">{carName(item.vehicleId)}</td>}
      <td className="mono tobuy-num" data-label="Qty">{qty(item.qty)}</td>
      <td className="tobuy-wish-act">
        {carJobs.length ? (
          <span className="tobuy-wish-link">
            <select value={jobId} onChange={e => setJobId(e.target.value)} aria-label={`Job for ${item.name}`}>
              {carJobs.map(j => <option key={j.id} value={j.id}>{j.title}</option>)}
            </select>
            <button className="row-btn" onClick={link} disabled={busy}>{busy ? 'Adding…' : 'Add to job'}</button>
          </span>
        ) : (
          <button className="row-btn" onClick={() => onNewJob(item.vehicleId)}>No open job · create one</button>
        )}
      </td>
    </tr>
  )
}

function PartRows({ items, showCar, carName, buy }) {
  const cols = showCar ? 5 : 4
  return items.map(i => [
    <tr key={i.key}>
      <td className="primary tobuy-part">
        {i.name}
        {(i.brand || i.partNumber) && <div className="tobuy-sub mono">{[i.brand, i.partNumber].filter(Boolean).join(' ')}</div>}
      </td>
      {showCar && <td className="tobuy-car">{carName(i.vehicleId)}</td>}
      <td className="mono tobuy-num" data-label="Qty">{qty(i.qty)}</td>
      <td className={`mono tobuy-num${i.cost == null ? ' tobuy-unpriced' : ''}`} data-label="KES">{i.cost == null ? 'not priced' : kes(i.cost)}</td>
      <BuyButton item={i} buying={buy.key} onBuy={buy.start} />
    </tr>,
    buy.key === i.key && <BuyForm key={`${i.key}-buy`} item={i} cols={cols} shops={buy.shops} onDone={buy.done} onCancel={buy.cancel} />,
  ])
}

export default function ToBuy() {
  const { vehicles, activeVehicle, selectVehicle } = useVehicle()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [car, setCar] = useState('all')
  const [showAllWish, setShowAllWish] = useState(false)
  const [openJobs, setOpenJobs] = useState([])
  const [adding, setAdding] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey(k => k + 1), [])
  const [buyingKey, setBuyingKey] = useState(null)
  const [shops, setShops] = useState([])
  const [justBought, setJustBought] = useState(null)

  useEffect(() => {
    let alive = true
    ;(async () => {
      const [wo, parts, sch, fuel, svc, sn, got] = await Promise.all([
        supabase.from('work_orders').select('id, vehicle_id, title, status, opened_at, work_order_parts(*), work_order_schedule_items(maintenance_schedule_id)'),
        supabase.from('parts').select('id, vehicle_id, part_name, part_number, oem_number, brand, quantity, unit_cost_kes, total_cost_kes, status, work_order_id').eq('status', 'Wanted'),
        supabase.from('maintenance_schedules').select('*'),
        supabase.from('fuel_logs').select('vehicle_id, odometer_km'),
        supabase.from('service_logs').select('vehicle_id, odometer_km'),
        supabase.from('snags').select('id, vehicle_id, title, status, work_order_id, snag_ipc_parts(id, quantity_needed, ipc_parts(part_number, name))').in('status', ['Open', 'In Progress']),
        supabase.from('parts').select('status, notes, purchased_at, supplier').in('status', ['Purchased', 'In Stock', 'Fitted']).order('purchased_at', { ascending: false }).limit(500),
      ])
      if (!alive) return
      const failed = [wo, parts, sch, fuel, svc, sn, got].find(r => r.error)
      if (failed) setError('Could not load everything: ' + failed.error.message)
      const odoBy = {}
      for (const r of [...(fuel.data || []), ...(svc.data || [])]) odoBy[r.vehicle_id] = Math.max(odoBy[r.vehicle_id] || 0, Number(r.odometer_km || 0))
      setOpenJobs((wo.data || []).filter(w => ['Open', 'In Progress'].includes(w.status)).map(w => ({ id: w.id, title: w.title, vehicle_id: w.vehicle_id })))
      setShops([...new Set((got.data || []).map(p => p.supplier?.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)))
      const bought = boughtFromParts(got.data || [], sch.data || [])
      setData(buildToBuy({ workOrders: wo.data || [], parts: parts.data || [], schedules: sch.data || [], snags: sn.data || [], odoBy, bought }))
    })()
    return () => { alive = false }
  }, [reloadKey])

  const carName = (id) => vehicles.find(v => v.id === id)?.name || '—'
  const buy = {
    key: buyingKey, shops,
    start: (key) => { setBuyingKey(key); setJustBought(null) },
    cancel: () => setBuyingKey(null),
    done: () => { setJustBought(`${data.find(i => i.key === buyingKey)?.name || 'Part'} saved as bought. It is in the Parts log as Purchased.`); setBuyingKey(null); reload() },
  }
  const openOnCar = (vehicleId, path, state) => {
    const v = vehicles.find(x => x.id === vehicleId)
    if (v) selectVehicle(v)
    navigate(path, state ? { state } : undefined)
  }

  const header = (
    <div className="page-header tobuy-header">
      <div>
        <h2>To buy</h2>
        <p className="page-sub">Parts for open jobs, due reminders and snags · all cars · the wish list waits until a part is on a job</p>
      </div>
      {data && !adding && <button className="btn-primary tobuy-add-btn" onClick={() => setAdding(true)}>+ Add part</button>}
    </div>
  )
  if (!data) return <div className="page tobuy-page">{header}{error ? <div className="form-error">{error}</div> : <div className="placeholder-card"><p>Loading...</p></div>}</div>

  const buyAll = toBuyOnly(data)
  const counts = countByVehicle(buyAll)
  const wishCounts = countByVehicle(data.filter(i => i.source === 'wish'))
  const shown = car === 'all' ? data : data.filter(i => i.vehicleId === car)
  const groups = groupForPage(shown)
  const buyShown = toBuyOnly(shown)
  const total = summarize(buyShown)
  const showCar = car === 'all'
  const wishShown = showAllWish ? groups.wish : groups.wish.slice(0, WISH_SHOWN)
  const carsWithItems = vehicles.filter(v => counts[v.id] || wishCounts[v.id])
  const onLinked = (name, title) => { setJustBought(`${name} added to job "${title}". It is now on the To buy list.`); reload() }
  const onNewJob = (vehicleId) => openOnCar(vehicleId, '/work-orders')

  return (
    <div className="page tobuy-page">
      {header}
      {error && <div className="form-error">{error}</div>}
      {justBought && <div className="tobuy-flash" role="status">{justBought}</div>}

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
          <button className={`row-btn ${car === 'all' ? 'tobuy-car-active' : ''}`} onClick={() => setCar('all')}>All cars <b>{buyAll.length}</b></button>
          {carsWithItems.map(v => (
            <button key={v.id} className={`row-btn ${car === v.id ? 'tobuy-car-active' : ''}`} onClick={() => setCar(v.id)}>{v.name} <b>{counts[v.id] || 0}</b></button>
          ))}
        </div>
      </div>

      {buyShown.length === 0 && <div className="placeholder-card"><p>Nothing to buy{car === 'all' ? '' : ` for ${carName(car)}`}. Parts appear here when you plan them on a job, a reminder comes due, or a snag lists IPC parts.{groups.wish.length ? ' Wish list parts appear once you add them to a job.' : ''}</p></div>}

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
                  <thead><tr><th>Part</th><th className="tobuy-num">Qty</th><th className="tobuy-num">KES</th><th className="tobuy-act"><span className="sr-only">Bought</span></th></tr></thead>
                  <tbody><PartRows items={g.items} showCar={false} carName={carName} buy={buy} /></tbody>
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
              <thead><tr><th>Reminder</th>{showCar && <th>Car</th>}<th>Parts to buy</th><th>When</th><th className="tobuy-act"><span className="sr-only">Bought</span></th></tr></thead>
              <tbody>
                {groups.due.map(i => [
                  <tr key={i.key}>
                    <td className="primary tobuy-part">
                      <button className="tobuy-link" onClick={() => openOnCar(i.vehicleId, '/maintenance')}>{i.name}</button>
                    </td>
                    {showCar && <td className="tobuy-car">{carName(i.vehicleId)}</td>}
                    <td className={`tobuy-detail${i.detail ? '' : ' tobuy-unpriced'}`}>{i.detail || 'No parts listed yet. Add them on the reminder.'}</td>
                    <td className="tobuy-when"><span className={`badge ${i.status === 'overdue' ? 'badge-red' : 'badge-amber'}`}>{dueText(i)}</span></td>
                    <BuyButton item={i} buying={buy.key} onBuy={buy.start} />
                  </tr>,
                  buy.key === i.key && <BuyForm key={`${i.key}-buy`} item={i} cols={showCar ? 5 : 4} shops={shops} onDone={buy.done} onCancel={buy.cancel} />,
                ])}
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
                  <thead><tr><th>Part</th><th className="tobuy-num">Qty</th><th className="tobuy-num">KES</th><th className="tobuy-act"><span className="sr-only">Bought</span></th></tr></thead>
                  <tbody><PartRows items={g.items} showCar={false} carName={carName} buy={buy} /></tbody>
                </table>
              </div>
            </div>
          ))}
        </section>
      )}

      {groups.wish.length > 0 && (
        <section className="tobuy-wish">
          <Heading title="Wish list" note={`${groups.wish.length} not on a job · not counted above`} />
          <p className="tobuy-wish-note">Not to buy yet. Add a part to a job and it moves up to the job's list, with a Bought button.</p>
          <div className="table-wrapper">
            <table className="data-table tobuy-table">
              <thead><tr><th>Part</th>{showCar && <th>Car</th>}<th className="tobuy-num">Qty</th><th className="tobuy-act">Job</th></tr></thead>
              <tbody>{wishShown.map(i => <WishRow key={i.key} item={i} showCar={showCar} carName={carName} jobs={openJobs} onLinked={onLinked} onNewJob={onNewJob} />)}</tbody>
            </table>
          </div>
          {groups.wish.length > WISH_SHOWN && (
            <button className="row-btn tobuy-more" onClick={() => setShowAllWish(s => !s)}>
              {showAllWish ? 'Show fewer' : `Show all ${groups.wish.length} (${groups.wish.length - WISH_SHOWN} more)`}
            </button>
          )}
        </section>
      )}
    </div>
  )
}
