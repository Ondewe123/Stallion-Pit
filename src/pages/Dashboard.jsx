import {inspectFuel} from '../lib/intelligence'
import Review,{FuelNotice} from '../components/Review'
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useVehicle } from '../contexts/VehicleContext'
import { supabase } from '../lib/supabase'
import { evaluate as evalMaint } from '../lib/calc/maintenance'
import { correctedConsumption as consumption, economyTotals } from '../lib/calc/consumption'
import { economyFigures } from '../lib/calc/economyBands'
import Speedometer from '../components/Gauges/Speedometer'
import { sortSnagsBySeverity } from '../lib/calc/snags'
import { jobToBuySummary } from '../lib/calc/toBuy'
import { boughtFromParts } from '../lib/calc/buyPart'
import { kmThisMonth, avgKmPerMonth } from '../lib/calc/distance'
import { odometerReading } from '../lib/calc/odometerReading'
import { fuelUsedByVehicle, fuelPeriods } from '../lib/calc/fuelUsage'
import { splitPayments, pendingFills, foldPending, photoReminder } from '../lib/calc/finFuel'
import { fetchFinFuel } from '../lib/finFuelData'
import '../styles/dashboard.css'

const kes = (n) => Number(n || 0).toLocaleString()
const ACTIVE_SNAG = ['Open', 'In Progress']
// A reminder's parts text can be long (codes, alternatives); the job card shows its first sentence.
const firstLine = (t) => String(t).split(/\.\s/)[0]
const SNAGS_SHOWN = 5

// "3 wk", "18 mo", "6 yr" since a YYYY-MM-DD date.
function age(dateStr, now = new Date()) {
  if (!dateStr) return ''
  const days = Math.floor((now - new Date(String(dateStr).slice(0, 10) + 'T00:00:00')) / 86400000)
  if (days < 14) return `${Math.max(days, 0)} d`
  if (days < 60) return `${Math.round(days / 7)} wk`
  if (days < 730) return `${Math.round(days / 30.4)} mo`
  return `${Math.floor(days / 365)} yr`
}
const SEVERITY_STAMP = { Critical: 'stamp-critical', High: 'stamp-high', Medium: 'stamp-medium', Low: 'stamp-low' }

export default function Dashboard() {
  const { vehicles, activeVehicle } = useVehicle()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [odoLog, setOdoLog] = useState(null)
  const [clock, setClock] = useState(() => new Date())
  const avId = activeVehicle?.id

  useEffect(() => {
    // Keep the count accurate when a dashboard remains open overnight.
    const timer = setInterval(() => {
      const now = new Date()
      setClock(prior => now.toDateString() === prior.toDateString() ? prior : now)
    }, 30_000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!avId) return
    let alive = true
    // Fetch one dated reading per source, scoped to the active vehicle so
    // the fleet history query's row limit cannot hide the newest reading.
    const sources = [
      ['fuel_logs', 'logged_at'], ['service_logs', 'serviced_at'], ['dtc_scans', 'scanned_at'],
    ]
    Promise.all(sources.map(([table, dateColumn]) => supabase.from(table)
      .select(`odometer_km,${dateColumn}`)
      .eq('vehicle_id', avId).gt('odometer_km', 0)
      .order(dateColumn, { ascending: false }).order('odometer_km', { ascending: false }).limit(1)))
      .then(results => {
        if (alive) setOdoLog({ id: avId, available: !results.some(r => r.error), rows: results.flatMap((r, i) => (r.data || []).map(row => ({ odometer_km: row.odometer_km, date: row[sources[i][1]] }))) })
      })
      .catch(() => {
        if (alive) setOdoLog({ id: avId, available: false, rows: [] })
      })
    return () => { alive = false }
  }, [avId])

  useEffect(() => {
    let alive = true
    ;(async () => {
      const [fuel, svc, parts, snags, maint, jobs, codes, scans, faults, fin, photos] = await Promise.all([
        supabase.from('fuel_logs').select('vehicle_id, is_partial, logged_at, odometer_km, volume_litres, total_cost_kes, exclude_from_economy'),
        supabase.from('service_logs').select('vehicle_id, serviced_at, odometer_km, total_cost_kes, category'),
        supabase.from('parts').select('vehicle_id, part_number, oem_number, purchased_at, total_cost_kes, part_name, status, notes'),
        supabase.from('snags').select('id, safety_impact, description, vehicle_id, reported_at, title, severity, status, work_order_id'),
        supabase.from('maintenance_schedules').select('*'),
        supabase.from('work_orders').select('id, vehicle_id, title, status, work_order_parts(*)'),
        supabase.from('dtc_codes').select('vehicle_id,module,code,scan_id,snag_id'),
        supabase.from('dtc_scans').select('vehicle_id,id,scanned_at'),
        supabase.from('known_faults').select('vehicle_id,snag_id,title'),
        fetchFinFuel(),
        supabase.from('fuel_photos').select('vehicle_id, status, fuel_log_id').is('fuel_log_id', null),
      ])
      if (!alive) return
      setData({
        incomplete: [fuel,svc,parts,snags,maint,jobs,codes,scans,faults].some(r=>r.error),
        codes: codes.data || [], scans: scans.data || [], faults: faults.data || [],
        fuel: fuel.data || [],
        fin,
        photos: photos.data || [],
        svc: svc.data || [],
        parts: parts.data || [],
        snags: snags.data || [],
        maint: maint.data || [],
        jobs: jobs.data || [],
      })
    })()
    return () => { alive = false }
  }, [])

  if (!data) return (
    <div className="page dashboard-page">
      <div className="dashboard-titlebar">
        <div>
          <h2>Dashboard</h2>
          <p className="page-sub">Fleet overview and alerts</p>
        </div>
      </div>
      <div className="placeholder-card"><p>Loading...</p></div>
    </div>
  )

  const odoBy = {}
  for (const f of data.fuel) odoBy[f.vehicle_id] = Math.max(odoBy[f.vehicle_id] || 0, Number(f.odometer_km || 0))
  for (const s of data.svc) odoBy[s.vehicle_id] = Math.max(odoBy[s.vehicle_id] || 0, Number(s.odometer_km || 0))

  const today = new Date(); today.setHours(0, 0, 0, 0)
  const pad = (n) => String(n).padStart(2, '0')
  const ymd = (dt) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`
  const monthStart = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-01`
  const since30 = new Date(today); since30.setDate(today.getDate() - 30)
  const since30Str = ymd(since30)
  const mtd = (d) => d && d >= monthStart
  const in30 = (d) => d && d >= since30Str

  const fleetOpenSnags = data.snags.filter(n => ACTIVE_SNAG.includes(n.status)).length
  const fleetOverdue = data.maint.filter(m => evalMaint(m, odoBy[m.vehicle_id]).status === 'overdue').length

  // Fin fuel payments with no fill yet count as fuel bought (see FuelLog).
  const finPending = (vehicles || []).flatMap(v => pendingFills(splitPayments(data.fin.payments, v).waiting, data.fin.prices))
  const fuelUsed = fuelUsedByVehicle([...data.fuel, ...finPending], vehicles, new Date())
  const periods = fuelPeriods(new Date())

  const av = activeVehicle
  const fuelDesc = data.fuel.filter(f => f.vehicle_id === avId)
    .sort((a, b) => Number(b.odometer_km) - Number(a.odometer_km))
  const avSvc = data.svc.filter(s => s.vehicle_id === avId)
  const avParts = data.parts.filter(p => p.vehicle_id === avId)
  const avSnags = data.snags.filter(n => n.vehicle_id === avId)
  const avMaint = data.maint
    .filter(m => m.vehicle_id === avId)
    .map(m => ({ ...m, ...evalMaint(m, odoBy[avId]) }))

  const currentOdoLog = odoLog?.id === avId ? odoLog : null
  const currentOdo = odometerReading(currentOdoLog?.rows || [], clock)
  const odoReadings = [
    ...fuelDesc.map(f => ({ odometer_km: f.odometer_km, date: f.logged_at })),
    ...avSvc.map(s => ({ odometer_km: s.odometer_km, date: s.serviced_at })),
  ]
  const kmMonth = kmThisMonth(odoReadings)
  const avgKmMonth = avgKmPerMonth(odoReadings)
  const check = inspectFuel(fuelDesc)
  const avPending = finPending.filter(p => p.vehicle_id === avId)
  const photoNote = av ? photoReminder(splitPayments(data.fin.payments, av).waiting, data.photos.filter(p => p.vehicle_id === avId)) : null
  const econLogs = foldPending(check.clean, avPending).logs
  const lkm = check.flags.some(f=>fuelDesc.slice(0,10).includes(f.row)) ? null : consumption(econLogs, 10)
  const econ = economyTotals(econLogs, 10)
  const kesPerKm = lkm!=null && econ.distance > 0 && econ.cost > 0 ? econ.cost / econ.distance : null
  const figures = economyFigures(av)
  const avFuel = fuelUsed.find(v => v.id === avId)
  const openSnags = sortSnagsBySeverity(avSnags.filter(n => ACTIVE_SNAG.includes(n.status)))
  const hiddenSnags = Math.max(0, openSnags.length - SNAGS_SHOWN)
  const boughtDue = boughtFromParts(data.parts, data.maint).due
  const overdue = avMaint.filter(m => m.status === 'overdue')
  const dueSoon = avMaint.filter(m => m.status === 'soon')
  const nextDue = [...avMaint]
    .filter(m => m.remKm != null && m.status !== 'overdue')
    .sort((a, b) => a.remKm - b.remKm)[0]

  const jobById = Object.fromEntries(data.jobs.map(j => [j.id, j]))
  const jobSummaryFor = (snag) => (snag.work_order_id ? jobToBuySummary(jobById[snag.work_order_id]) : null)

  const total = (arr, f) => arr.filter(f).reduce((s, x) => s + Number(x.total_cost_kes || 0), 0)
  const spend = {
    fuel: { mtd: total([...fuelDesc, ...avPending], f => mtd(f.logged_at)), d30: total([...fuelDesc, ...avPending], f => in30(f.logged_at)) },
    service: { mtd: total(avSvc, s => mtd(s.serviced_at)), d30: total(avSvc, s => in30(s.serviced_at)) },
    parts: { mtd: total(avParts, p => mtd(p.purchased_at)), d30: total(avParts, p => in30(p.purchased_at)) },
  }
  const spendTotal = {
    mtd: spend.fuel.mtd + spend.service.mtd + spend.parts.mtd,
    d30: spend.fuel.d30 + spend.service.d30 + spend.parts.d30,
  }


  return (
    <div className="page dashboard-page">
      <div className="dashboard-titlebar">
        <div>
          <h2>{av ? av.name : 'Dashboard'}</h2>
          <p className="page-sub">{av ? [av.year, av.make, av.model].filter(Boolean).join(' ') : 'Fleet overview and alerts'}</p>
        </div>
        <div className="dashboard-fleet-summary" aria-label="Fleet status">
          <div className="dashboard-fleet-stat">
            <span>Vehicles</span>
            <strong>{vehicles.length}</strong>
          </div>
          <button className="dashboard-fleet-stat dashboard-fleet-action" onClick={() => navigate('/snags')}>
            <span>Open snags</span>
            <strong className={fleetOpenSnags ? 'dashboard-danger' : ''}>{fleetOpenSnags}</strong>
          </button>
          <button className="dashboard-fleet-stat dashboard-fleet-action" onClick={() => navigate('/maintenance')}>
            <span>Overdue</span>
            <strong className={fleetOverdue ? 'dashboard-danger' : ''}>{fleetOverdue}</strong>
          </button>
        </div>
      </div>

      {!av ? (
        <>
          {vehicles.length > 0 && (
            <section className="dashboard-section">
              <div className="dashboard-section-heading">
                <div>
                  <h3>Fuel used · per car</h3>
                  <span>{periods.lastMonthLabel} vs {periods.thisMonthLabel}</span>
                </div>
              </div>
              <div className="table-wrapper dashboard-table-shell">
                <table className="data-table dashboard-table">
                  <thead>
                    <tr>
                      <th>Vehicle</th>
                      <th>Last month ({periods.lastMonthLabel})</th>
                      <th>This month ({periods.thisMonthLabel})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fuelUsed.map(v => (
                      <tr key={v.id} onClick={() => navigate('/fuel')}>
                        <td className="primary">{v.name}</td>
                        <td className="mono">{v.lastMonth.litres.toFixed(1)} L <span className="dashboard-faint">· KES {kes(v.lastMonth.kes)}</span></td>
                        <td className="mono">{v.thisMonth.litres.toFixed(1)} L <span className="dashboard-faint">· KES {kes(v.thisMonth.kes)}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          <div className="placeholder-card"><span>◈</span><p>Select a vehicle for its dashboard</p></div>
        </>
      ) : (
        <>
          <FuelNotice rows={fuelDesc}/>
          <Review data={data} id={avId} today={ymd(today)} open={ACTIVE_SNAG} photoNote={photoNote}/>
          <div className="dash-grid">
            <section className="dash-cluster" aria-label="Fuel and running cost">
              <Speedometer value={lkm} figures={figures} basis={`last ${Math.min(fuelDesc.length, 10)} fills`} />
              <div className="dash-tiles">
                <button className="dash-tile" onClick={() => navigate('/fuel')}>
                  <strong className="dash-tile-accent">{kesPerKm != null ? kesPerKm.toFixed(1) : '—'}</strong>
                  <span>KES per km</span>
                </button>
                <div className="dash-tile">
                  <strong>{currentOdo ? currentOdo.km.toLocaleString() : '—'}</strong>
                  <span>Odometer km</span>
                  {currentOdo ? (
                    <small className="dash-odometer-date">
                      <time dateTime={currentOdo.date}>{currentOdo.dateLabel}</time>
                      {' · '}{currentOdo.daysAgo < 0 ? 'future date' : `${currentOdo.daysAgo} ${currentOdo.daysAgo === 1 ? 'day' : 'days'} ago`}
                      {!currentOdoLog.available && <><br />Some logs unavailable</>}
                    </small>
                  ) : (
                    <small className="dash-odometer-date">{!currentOdoLog ? 'Checking logs…' : currentOdoLog.available ? 'No dated reading' : 'Reading unavailable'}</small>
                  )}
                </div>
                <div className="dash-tile">
                  <strong>{kmMonth != null ? Math.round(kmMonth).toLocaleString() : '—'}</strong>
                  <span>{avgKmMonth != null ? `km this month · avg ${Math.round(avgKmMonth).toLocaleString()}` : 'km this month'}</span>
                </div>
              </div>
              <button className="btn-primary dash-log-fuel" onClick={() => navigate('/fuel', { state: { add: true } })}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M4 21h10M14 10h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3" /><path d="M7 7h4" /></svg>
                Log fuel
              </button>
            </section>

            <section className="dash-jobs" aria-label="Job board">
              <div className="dash-rule-heading">
                <h3>Job board</h3>
                <span aria-hidden="true" />
                <small>{overdue.length} overdue · {openSnags.length} open</small>
              </div>
              <div className="dash-job-list">
                {overdue.map(m => (
                  <button key={`o-${m.id}`} className="job-card" onClick={() => navigate('/maintenance')}>
                    <span className="stamp stamp-overdue"><i className="warn-dot pulse" />Overdue</span>
                    <span className="job-card-body">
                      <span className="job-card-title">{m.item}</span>
                      <span className="job-card-meta">Overdue by {Math.abs(Math.round(m.remKm)).toLocaleString()} km</span>
                      {m.parts_needed && <span className="job-card-meta job-card-tobuy">{boughtDue.has(m.id) ? 'Parts bought' : `To buy: ${firstLine(m.parts_needed)}`}</span>}
                    </span>
                  </button>
                ))}
                {dueSoon.map(m => (
                  <button key={`s-${m.id}`} className="job-card" onClick={() => navigate('/maintenance')}>
                    <span className="stamp stamp-medium">Due soon</span>
                    <span className="job-card-body">
                      <span className="job-card-title">{m.item}</span>
                      <span className="job-card-meta">{m.remKm != null ? `In ${Math.round(m.remKm).toLocaleString()} km` : 'Due soon'}</span>
                      {m.parts_needed && <span className="job-card-meta job-card-tobuy">{boughtDue.has(m.id) ? 'Parts bought' : `To buy: ${firstLine(m.parts_needed)}`}</span>}
                    </span>
                  </button>
                ))}
                {openSnags.slice(0, SNAGS_SHOWN).map(n => (
                  <button key={`n-${n.vehicle_id}-${n.title}`} className="job-card" onClick={() => navigate('/snags')}>
                    <span className={`stamp ${SEVERITY_STAMP[n.severity] || 'stamp-low'}`}>
                      {['Critical', 'High'].includes(n.severity) && <i className="warn-dot pulse" />}
                      {n.severity === 'Medium' ? 'Med' : n.severity || 'Snag'}
                    </span>
                    <span className="job-card-body">
                      <span className="job-card-title">{n.title}</span>
                      <span className="job-card-meta">{n.status} · {age(n.reported_at)}</span>
                      {jobSummaryFor(n) && <span className="job-card-meta job-card-tobuy">{jobSummaryFor(n)}</span>}
                    </span>
                  </button>
                ))}
                {!overdue.length && !dueSoon.length && !openSnags.length && (
                  <p className="dash-empty">Nothing open. Log a snag when something needs fixing.</p>
                )}
                {hiddenSnags > 0 && (
                  <button className="dash-see-all" onClick={() => navigate('/snags')}>See all {openSnags.length} jobs ({hiddenSnags} more) →</button>
                )}
              </div>

              <div className="dash-pair">
                <button className="dash-card" onClick={() => navigate('/maintenance')}>
                  <span>Next due</span>
                  <strong>{nextDue ? nextDue.item : '—'}</strong>
                  <small>{nextDue ? `in ${nextDue.remKm.toLocaleString()} km` : 'nothing scheduled'}</small>
                </button>
                <button className="dash-card" onClick={() => navigate('/fuel')}>
                  <span>Fuel · {periods.lastMonthLabel}</span>
                  <strong>{avFuel ? `${avFuel.lastMonth.litres.toFixed(1)} L` : '—'}</strong>
                  <small>{avFuel ? `KES ${kes(avFuel.lastMonth.kes)} · ${periods.thisMonthLabel} ${kes(avFuel.thisMonth.kes)}` : ''}</small>
                </button>
              </div>
            </section>
          </div>

          <div className="dashboard-secondary-grid">
            {vehicles.length > 0 && (
              <section className="dashboard-section">
                <div className="dashboard-section-heading">
                  <div>
                    <h3>Fuel used · per car</h3>
                    <span>{periods.lastMonthLabel} vs {periods.thisMonthLabel}</span>
                  </div>
                </div>
                <div className="table-wrapper dashboard-table-shell">
                  <table className="data-table dashboard-table">
                    <thead>
                      <tr>
                        <th>Vehicle</th>
                        <th>Last month</th>
                        <th>This month</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fuelUsed.map(v => (
                        <tr key={v.id} onClick={() => navigate('/fuel')}>
                          <td className="primary">{v.name}</td>
                          <td className="mono">{v.lastMonth.litres.toFixed(1)} L <span className="dashboard-faint">· KES {kes(v.lastMonth.kes)}</span></td>
                          <td className="mono">{v.thisMonth.litres.toFixed(1)} L <span className="dashboard-faint">· KES {kes(v.thisMonth.kes)}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <section className="dashboard-section">
              <div className="dashboard-section-heading">
                <div>
                  <h3>Recorded spend · month to date</h3>
                  <span>with last 30 days comparison</span>
                </div>
              </div>
              <div className="dashboard-spend-list">
                {[
                  { label: 'Fuel', s: spend.fuel },
                  { label: 'Service', s: spend.service, hideIfZero: true },
                  { label: 'Parts', s: spend.parts, hideIfZero: true },
                  { label: 'Total', s: spendTotal, onlyWithOthers: true },
                ].filter(({ s, hideIfZero, onlyWithOthers }) => {
                  if (hideIfZero) return s.mtd !== 0 || s.d30 !== 0
                  if (onlyWithOthers) return [spend.service, spend.parts].some(x => x.mtd !== 0 || x.d30 !== 0)
                  return true
                }).map(({ label, s }) => (
                  <div className="dashboard-spend-row" key={label}>
                    <span>{label}</span>
                    <strong>KES {kes(s.mtd)}</strong>
                    <small>30d {kes(s.d30)}</small>
                  </div>
                ))}
              </div>
            </section>
          </div>

        </>
      )}
    </div>
  )
}
