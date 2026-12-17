import {inspectFuel} from '../lib/intelligence'
import {FuelNotice} from '../components/Review'
import { useState, useEffect, useCallback } from 'react'
import { useLocation } from 'react-router-dom'
import { useSubView } from '../lib/useSubView'
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts'
import { useVehicle } from '../contexts/VehicleContext'
import { supabase } from '../lib/supabase'
import { correctedConsumption, economyTotals, rolling, num, withDerived, GAP_HINT_DAYS } from '../lib/calc/consumption'
import { economyFigures, economyZone, ECONOMY_SCALE } from '../lib/calc/economyBands'
import { groupFillsByYear } from '../lib/calc/fillGroups'
import { fuelUsedByVehicle, fuelPeriods } from '../lib/calc/fuelUsage'
import { splitPayments, pendingFills, foldPending, sumPending } from '../lib/calc/finFuel'
import { fetchFinFuel, setNotFuel } from '../lib/finFuelData'
import { listFuelPhotos, matchFuelPhotos } from '../lib/fuelPhotos'
import { PhotoButtons, PhotoList } from '../components/FuelPhotos'
import '../styles/fuel.css'
import { cleanFuelLog } from '../lib/fuelForm'
import { useChartTheme } from '../lib/chartTheme'
import { localMonthsAgo, localToday } from '../lib/dates'

const TREND_RANGES = [{ k: '3', mo: 3 }, { k: '6', mo: 6 }, { k: '12', mo: 12 }, { k: 'All', mo: null }]
const round2 = (n) => Math.round(n * 100) / 100

const EMPTY_FORM = {
  odometer_km: '',
  volume_litres: '',
  total_cost_kes: '',
  price_per_litre_kes: '',
  is_partial: true,
  station: '',
  fuel_grade: '',
  has_additive: false,
  additive_name: '',
  driving_mode: 'Normal',
  notes: '',
  exclude_from_economy: false,
}

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const pct = (v) => `${((Math.min(ECONOMY_SCALE.max, Math.max(ECONOMY_SCALE.min, v)) - ECONOMY_SCALE.min) / (ECONOMY_SCALE.max - ECONOMY_SCALE.min)) * 100}%`

// Rolling consumption on the car's factory bands, plus running-cost tiles.
function FuelSummary({ logs, usedRows, vehicle, uncertain }) {
  const value = uncertain ? null : correctedConsumption(logs, 10)
  const figures = economyFigures(vehicle)
  const zone = economyZone(value, figures)
  const econ = economyTotals(logs, 10)
  const kesPerKm = !uncertain && econ.distance > 0 && econ.cost > 0 ? econ.cost / econ.distance : null
  const periods = fuelPeriods(new Date())
  const used = fuelUsedByVehicle(usedRows || logs, [vehicle], new Date())[0]
  const cityEnd = figures?.city ?? ECONOMY_SCALE.max
  return (
    <section className="fuel-summary" aria-label="Fuel consumption and cost">
      <div className="fuel-band-panel">
        <div className="fuel-band-head">
          <strong>{value != null ? value.toFixed(2) : '—'}</strong>
          <span>L/100 km · rolling 10</span>
          {zone && <em className={`speedo-zone speedo-zone-${zone}`}>{zone}</em>}
        </div>
        {figures && (
          <>
            <div className="fuel-band" aria-hidden="true">
              <i className="fuel-band-green" style={{ width: pct(figures.combined) }} />
              <i className="fuel-band-amber" style={{ width: `calc(${pct(cityEnd)} - ${pct(figures.combined)})` }} />
              {figures.city && <i className="fuel-band-red" />}
              {figures.owners && <b className="fuel-band-owners" style={{ left: pct(figures.owners[0]), width: `calc(${pct(figures.owners[1])} - ${pct(figures.owners[0])})` }} />}
              {value != null && <u className="fuel-band-mark" style={{ left: pct(value) }} />}
            </div>
            <div className="fuel-band-scale">
              <span style={{ left: 0 }}>{ECONOMY_SCALE.min}</span>
              <span style={{ left: pct(figures.combined) }}>{figures.combined} combined</span>
              {figures.city && <span style={{ left: pct(figures.city) }}>{figures.city} city</span>}
              <span style={{ left: '100%' }}>{ECONOMY_SCALE.max}</span>
            </div>
            {figures.owners && <p className="fuel-band-owners-note"><i aria-hidden="true" />Blue line: what real owners get, {figures.owners[0]}–{figures.owners[1]}</p>}
          </>
        )}
      </div>
      <div className="fuel-tiles">
        <div><strong className="fuel-tile-accent">{kesPerKm != null ? kesPerKm.toFixed(1) : '—'}</strong><span>KES / km</span></div>
        <div><strong>{used ? `${used.lastMonth.litres.toFixed(1)} L` : '—'}</strong><span>{periods.lastMonthLabel}</span></div>
        <div><strong>{used ? used.lastMonth.kes.toLocaleString() : '—'}</strong><span>KES · {periods.lastMonthLabel}</span></div>
      </div>
    </section>
  )
}

// Phone list: one stamped card per fill, tap to show details and actions.
function FillCards({ logs, derivedById, onEdit, onDelete, deleteConfirm, setDeleteConfirm }) {
  const [open, setOpen] = useState(null)
  const years = groupFillsByYear(logs)
  const [openKeys, setOpenKeys] = useState(() => new Set(years.length ? [years[0].key, years[0].months[0].key] : []))
  const toggle = key => setOpenKeys(prev => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  })
  const summary = (n, cost, litres) => `${n} ${n === 1 ? 'fill' : 'fills'} · KES ${Math.round(cost).toLocaleString()} · ${litres.toFixed(1)} L`
  return (
    <div className="fill-cards">
      {years.map(y => {
        const yearOpen = openKeys.has(y.key)
        return (
          <section key={y.key} className="fill-year">
            <button className="fill-group-head fill-year-head" aria-expanded={yearOpen} onClick={() => toggle(y.key)}>
              <span className="fill-group-name">{y.label}</span>
              <span className="fill-group-sum">{summary(y.count, y.cost, y.litres)}</span>
              <span className={`fill-group-chev${yearOpen ? ' open' : ''}`} aria-hidden="true">›</span>
            </button>
            {yearOpen && y.months.map(g => {
        const monthOpen = openKeys.has(g.key)
        return (
          <section key={g.key} className="fill-month">
            <button className="fill-group-head fill-month-head" aria-expanded={monthOpen} onClick={() => toggle(g.key)}>
              <span className="fill-group-name">{g.label.split(' ')[0]}</span>
              <span className="fill-group-sum">{summary(g.logs.length, g.cost, g.litres)}</span>
              <span className={`fill-group-chev${monthOpen ? ' open' : ''}`} aria-hidden="true">›</span>
            </button>
            {monthOpen && g.logs.map(log => {
        const d = derivedById.get(log.id) || {}
        const [, m, day] = String(log.logged_at || '').split('-')
        const isOpen = open === log.id
        return (
          <div key={log.id} className={`fill-card${d.excluded ? ' fill-card-excluded' : ''}`}>
            <button className="fill-card-main" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : log.id)}>
              <span className="fill-date"><b>{day || '—'}</b><small>{MON[Number(m) - 1] || ''}</small></span>
              <span className="fill-body">
                <span className="fill-line">
                  <strong>KES {Number(log.total_cost_kes).toLocaleString()}</strong>
                  <span>{Number(log.volume_litres).toFixed(2)} L</span>
                  <em className={log.is_partial ? 'fill-tag-partial' : 'fill-tag-full'}>{log.is_partial ? 'Partial' : 'Full'}</em>
                </span>
                <span className="fill-meta">
                  {d.kmSince != null ? `${Number(d.kmSince).toLocaleString()} km since last fill` : 'First entry'}
                  {d.segmentL100 != null && ` · ${d.segmentL100.toFixed(1)} L/100 km tank to tank`}
                  {d.excluded && ' · excluded'}
                </span>
              </span>
            </button>
            {isOpen && (
              <div className="fill-detail">
                <span>Odometer {Number(log.odometer_km).toLocaleString()} km{log.derived_price_per_litre ? ` · KES ${Number(log.derived_price_per_litre).toFixed(2)}/L` : ''}{log.station ? ` · ${log.station}` : ''}</span>
                <div className="row-actions">
                  <button className="row-btn" onClick={() => onEdit(log)}>Edit</button>
                  {deleteConfirm === log.id ? (
                    <>
                      <button className="row-btn row-btn-danger" onClick={() => onDelete(log.id)}>Confirm</button>
                      <button className="row-btn" onClick={() => setDeleteConfirm(null)}>Cancel</button>
                    </>
                  ) : (
                    <button className="row-btn row-btn-danger" onClick={() => setDeleteConfirm(log.id)}>Delete</button>
                  )}
                </div>
              </div>
            )}
          </div>
        )
      })}
          </section>
        )
      })}
          </section>
        )
      })}
    </div>
  )
}

const shortDate = (iso) => { const [, m, d] = String(iso || '').split('-'); return { d: d || '—', m: MON[Number(m) - 1] || '' } }
const kes = (n) => Math.round(Number(n) || 0).toLocaleString()

// Fin fuel payments that no fill accounts for yet. Waiting rows are counted; older
// unmatched payments are listed for checking only.
function NotFuelButton({ id, busy, onMark }) {
  return <button className="row-btn" disabled={busy === id} onClick={() => onMark(id, true)} title="Filed under fuel in Fin by mistake: stop counting it here">Not fuel</button>
}

function WaitingPayments({ rows, older, notFuel, busy, onMark }) {
  if (!rows.length && !older.length && !notFuel.length) return null
  const sum = sumPending(rows)
  return (
    <section className="fin-waiting" aria-label="Fuel payments waiting for a photo">
      {rows.length > 0 && (
        <>
          <div className="fuel-section-heading"><h3>Waiting for photo</h3><span aria-hidden="true" /><small>{sum.count} from Fin · KES {kes(sum.kes)} · ~{sum.litres.toFixed(1)} L</small></div>
          <p className="fin-waiting-note">Paid in Fin, no odometer reading yet. Counted in fuel used now; counted in KES/km and L/100 km once the next reading is logged.</p>
          <div className="fill-cards fin-waiting-cards">
            {rows.map(r => {
              const dt = shortDate(r.logged_at)
              return (
                <div key={r.id} className="fill-card fill-card-pending">
                  <div className="fill-card-main">
                    <span className="fill-date"><b>{dt.d}</b><small>{dt.m}</small></span>
                    <span className="fill-body">
                      <span className="fill-line">
                        <strong>KES {kes(r.total_cost_kes)}</strong>
                        <span>{r.litres_known ? `~${r.volume_litres.toFixed(2)} L` : 'litres unknown'}</span>
                        <em className="fill-tag-waiting">No photo</em>
                      </span>
                      <span className="fill-meta">{r.station || 'Station not in Fin'}{r.price_per_litre_kes ? ` · at KES ${r.price_per_litre_kes.toFixed(2)}/L` : ''}</span>
                    </span>
                  </div>
                  <div className="fill-detail"><span>{r.mpesa_ref || ''}</span><NotFuelButton id={r.transaction_id} busy={busy} onMark={onMark} /></div>
                </div>
              )
            })}
          </div>
          <div className="table-wrapper fuel-desktop-only">
            <table className="data-table fin-waiting-table">
              <thead><tr><th>Date</th><th>Total (KES)</th><th>Est. volume (L)</th><th>KES/L used</th><th>Station (Fin)</th><th>M-Pesa ref</th><th></th></tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id}>
                    <td className="mono">{r.logged_at}</td>
                    <td className="mono">{kes(r.total_cost_kes)}</td>
                    <td className="mono">{r.litres_known ? r.volume_litres.toFixed(3) : '—'}</td>
                    <td className="mono">{r.price_per_litre_kes ? r.price_per_litre_kes.toFixed(2) : 'no price'}</td>
                    <td style={{ fontSize: 12 }}>{r.station || '—'}</td>
                    <td className="mono" style={{ fontSize: 12 }}>{r.mpesa_ref || '—'}</td>
                    <td><NotFuelButton id={r.transaction_id} busy={busy} onMark={onMark} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {older.length > 0 && (
        <details className="fin-older">
          <summary>{older.length} older Fin fuel {older.length === 1 ? 'payment' : 'payments'} not in the log · not counted</summary>
          <ul>
            {older.map(p => (
              <li key={p.transaction_id}><span className="mono">{p.paid_on}</span> <span className="mono">KES {kes(p.amount_kes)}</span> <span>{p.payee || '—'}</span> <NotFuelButton id={p.transaction_id} busy={busy} onMark={onMark} /></li>
            ))}
          </ul>
        </details>
      )}
      {notFuel.length > 0 && (
        <details className="fin-older">
          <summary>{notFuel.length} Fin {notFuel.length === 1 ? 'payment' : 'payments'} marked not fuel · not counted</summary>
          <ul>
            {notFuel.map(p => (
              <li key={p.transaction_id}><span className="mono">{p.paid_on}</span> <span className="mono">KES {kes(p.amount_kes)}</span> <span>{p.payee || '—'}</span> <button className="row-btn" disabled={busy === p.transaction_id} onClick={() => onMark(p.transaction_id, false)}>Undo</button></li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

function ConsumptionBadge({ logs }) {
  const [window, setWindow] = useState(10)
  const windows = [5, 10, 20, 'All']

  const getConsumption = (w) => {
    const size = w === 'All' ? logs.length : w
    return correctedConsumption(logs, size)
  }

  const current = getConsumption(window)

  return (
    <div className="consumption-card">
      <div className="consumption-header">
        <div>
          <div className="card-label">Historical estimate · L/100km</div>
          <div className="consumption-value">
            {current ? current.toFixed(2) : '—'}
            {current && <span className="consumption-unit"> L/100km</span>}
          </div>
          <div className="card-sub">
            {window === 'All' ? `All ${logs.length} fills` : `Last ${window} fills`} · eligible intervals
          </div>
        </div>
        <div className="consumption-windows">
          {windows.map(w => (
            <button
              key={w}
              className={`window-btn ${window === w ? 'window-btn-active' : ''}`}
              onClick={() => setWindow(w)}
            >
              {w === 'All' ? 'All' : `${w}`}
            </button>
          ))}
        </div>
      </div>

      <div className="consumption-stats">
        {[5, 10, 20].map(w => {
          const val = getConsumption(w)
          return (
            <div key={w} className="consumption-stat">
              <div className="consumption-stat-label">Last {w}</div>
              <div className="consumption-stat-value">{val ? val.toFixed(2) : '—'}</div>
            </div>
          )
        })}
        <div className="consumption-stat">
          <div className="consumption-stat-label">All time</div>
          <div className="consumption-stat-value">
            {getConsumption('All') ? getConsumption('All').toFixed(2) : '—'}
          </div>
        </div>
      </div>
    </div>
  )
}

// L/100km over time — rolling 3-fill corrected economy, range-filtered to recent months.
// `logs` arrive newest-first; rolling() needs oldest-first, so we sort a copy ascending.
function ConsumptionTrend({ logs }) {
  const [range, setRange] = useState(TREND_RANGES[1]) // default: last 6 months
  const chart = useChartTheme()
  const asc = [...logs].sort((a, b) => num(a.odometer_km) - num(b.odometer_km))
  const cutoff = range.mo
    ? localMonthsAgo(range.mo)
    : '0000-01-01'
  const series = rolling(asc, 3, (dist, vol) => (vol > 0 ? round2((vol / dist) * 100) : null))
    .filter(p => p.date && p.date >= cutoff)

  return (
    <div className="card" style={{ padding: 16, marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
        <div>
          <div className="card-label">Consumption Trend</div>
          <div className="card-sub">L/100km · rolling 3-fill corrected</div>
        </div>
        <div className="consumption-windows">
          {TREND_RANGES.map(r => (
            <button key={r.k} className={`window-btn ${range.k === r.k ? 'window-btn-active' : ''}`}
              onClick={() => setRange(r)}>{r.k === 'All' ? 'All' : `${r.k}mo`}</button>
          ))}
        </div>
      </div>
      {series.length < 2 ? (
        <div style={{ height: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-faint)' }}>
          Not enough fills in this range
        </div>
      ) : (
        <div style={{ height: 220, width: '100%' }}>
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <LineChart data={series} margin={{ top: 6, right: 12, bottom: 0, left: -8 }}>
              <CartesianGrid stroke={chart.grid} vertical={false} />
              <XAxis dataKey="date" tick={chart.axis} minTickGap={40} tickLine={false} axisLine={{ stroke: chart.grid }} />
              <YAxis tick={chart.axis} tickLine={false} axisLine={false} width={40} domain={['auto', 'auto']} />
              <Tooltip contentStyle={chart.tooltip.contentStyle} labelStyle={chart.tooltip.labelStyle} />
              <Line type="monotone" dataKey="value" name="L/100km" stroke={chart.series[1]} strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

function FuelForm({ initial = EMPTY_FORM, onSave, onCancel, saving, lastOdometer }) {
  const [form, setForm] = useState(() => {
    const base = { ...EMPTY_FORM, logged_at: localToday(), ...initial }
    // If editing a record that doesn't have price_per_litre_kes, but has total_cost_kes and volume_litres,
    // pre-calculate it for initial display.
    if (!base.price_per_litre_kes && base.volume_litres && base.total_cost_kes) {
      const ppl = parseFloat(base.total_cost_kes) / parseFloat(base.volume_litres)
      if (!isNaN(ppl)) {
        base.price_per_litre_kes = ppl.toFixed(2)
      }
    }
    return base
  })

  const [showDetails, setShowDetails] = useState(() => {
    // Expand secondary details by default if editing an entry that already has values in them
    return !!(initial.station || initial.fuel_grade || initial.has_additive || initial.notes)
  })

  const set = (field, value) => setForm(f => ({ ...f, [field]: value }))

  // Auto-calculate volume_litres when price_per_litre_kes and total_cost_kes are filled
  useEffect(() => {
    const cost = parseFloat(form.total_cost_kes)
    const price = parseFloat(form.price_per_litre_kes)
    if (!isNaN(cost) && !isNaN(price) && price > 0) {
      const vol = cost / price
      const formatted = vol.toFixed(3)
      if (form.volume_litres !== formatted) {
        set('volume_litres', formatted)
      }
    } else {
      if (form.volume_litres !== '') {
        set('volume_litres', '')
      }
    }
  }, [form.total_cost_kes, form.price_per_litre_kes])

  const handleSubmit = (e) => {
    e.preventDefault()
    onSave(form)
  }

  return (
    <form onSubmit={handleSubmit} className="fuel-form">
      {/* Primary fields — optimised for mobile entry */}
      <div className="form-row-2">
        <div className="form-group">
          <label>Date *</label>
          <input type="date" value={form.logged_at}
            onChange={e => set('logged_at', e.target.value)} required />
        </div>
        <div className="form-group">
          <label>Odometer (km) *</label>
          <input type="number" value={form.odometer_km}
            onChange={e => set('odometer_km', e.target.value)}
            placeholder={lastOdometer ? `Last: ${lastOdometer.toLocaleString()}` : 'e.g. 280450'}
            required />
        </div>
      </div>

      <div className="form-row-2">
        <div className="form-group">
          <label>Price / Litre (KES) *</label>
          <input type="number" step="0.01" value={form.price_per_litre_kes}
            onChange={e => set('price_per_litre_kes', e.target.value)}
            placeholder="e.g. 200.50" required />
        </div>
        <div className="form-group">
          <label>Total Cost (KES) *</label>
          <input type="number" step="0.01" value={form.total_cost_kes}
            onChange={e => set('total_cost_kes', e.target.value)}
            placeholder="e.g. 7000" required />
        </div>
      </div>

      <div className="form-group">
        <label>Volume (Litres) — Auto-calculated</label>
        <input type="number" step="0.001" value={form.volume_litres} readOnly required
          placeholder="Calculated from Cost and Price/Litre"
          style={{ background: 'var(--surface)', color: 'var(--accent)', fontWeight: '500', cursor: 'not-allowed' }} />
      </div>

      <div className="form-row-2">
        <div className="form-group">
          <label>Fill Type</label>
          <div className="toggle-group">
            <button type="button"
              className={`toggle-btn ${form.is_partial ? 'toggle-btn-active' : ''}`}
              onClick={() => set('is_partial', true)}>
              Partial
            </button>
            <button type="button"
              className={`toggle-btn ${!form.is_partial ? 'toggle-btn-active' : ''}`}
              onClick={() => set('is_partial', false)}>
              Full Tank
            </button>
          </div>
        </div>
        <div className="form-group">
          <label>Driving Mode</label>
          <select value={form.driving_mode} onChange={e => set('driving_mode', e.target.value)}>
            <option>Normal</option>
            <option>City</option>
            <option>Highway</option>
            <option>Mixed</option>
          </select>
        </div>
      </div>

      <div className="form-group">
        <label>Additive Used</label>
        <div className="toggle-group">
          <button type="button"
            className={`toggle-btn ${!form.has_additive ? 'toggle-btn-active' : ''}`}
            onClick={() => set('has_additive', false)}>No</button>
          <button type="button"
            className={`toggle-btn ${form.has_additive ? 'toggle-btn-active' : ''}`}
            onClick={() => set('has_additive', true)}>Yes</button>
        </div>
      </div>

      <div className="form-group">
        <label>Economy calculation</label>
        <div className="toggle-group">
          <button type="button"
            className={`toggle-btn ${!form.exclude_from_economy ? 'toggle-btn-active' : ''}`}
            onClick={() => set('exclude_from_economy', false)}>Include</button>
          <button type="button"
            className={`toggle-btn ${form.exclude_from_economy ? 'toggle-btn-active' : ''}`}
            onClick={() => set('exclude_from_economy', true)}>Exclude (gap / bad data)</button>
        </div>
        <div className="card-sub" style={{ marginTop: 6 }}>
          Excluded fills break the economy chain — skipped in per-row, badge, trend and analysis.
        </div>
      </div>

      {/* Toggle Button for Secondary Fields */}
      <div style={{ margin: '8px 0 20px' }}>
        <button
          type="button"
          className="btn-secondary"
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            padding: '10px',
            fontWeight: '500',
            fontSize: '12px',
            letterSpacing: '1.5px',
            textTransform: 'uppercase',
            fontFamily: 'var(--font-mono)'
          }}
          onClick={() => setShowDetails(!showDetails)}
        >
          {showDetails ? 'Hide Extra Fields ▲' : 'Show Extra Fields (Station, Grade, Notes) ▼'}
        </button>
      </div>

      {showDetails && (
        <div className="secondary-fields" style={{
          background: 'rgba(255, 255, 255, 0.02)',
          border: '1px solid var(--border)',
          borderRadius: '4px',
          padding: '16px',
          marginBottom: '20px'
        }}>
          <div className="form-row-2">
            <div className="form-group">
              <label>Station</label>
              <input value={form.station} onChange={e => set('station', e.target.value)}
                placeholder="e.g. Shell Westlands" />
            </div>
            <div className="form-group">
              <label>Fuel Grade</label>
              <input value={form.fuel_grade} onChange={e => set('fuel_grade', e.target.value)}
                placeholder="e.g. 91 RON, V-Power" />
            </div>
          </div>

          {form.has_additive && (
            <div className="form-group">
              <label>Additive Name</label>
              <input value={form.additive_name} onChange={e => set('additive_name', e.target.value)}
                placeholder="e.g. LIQUI MOLY Injection Cleaner" />
            </div>
          )}

          <div className="form-group">
            <label>Notes</label>
            <textarea value={form.notes} onChange={e => set('notes', e.target.value)}
              placeholder="Any notes about this fill-up..." rows={2} style={{ resize: 'vertical' }} />
          </div>
        </div>
      )}

      <div className="form-actions">
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="btn-primary"
          style={{ width: 'auto', padding: '10px 28px' }} disabled={saving}>
          {saving ? 'Saving...' : 'Save Fill-up'}
        </button>
      </div>
    </form>
  )
}

export default function FuelLog() {
  const { activeVehicle } = useVehicle()
  const [logs, setLogs] = useState([])
  const [fin, setFin] = useState({ payments: [], prices: [] })
  const [photos, setPhotos] = useState([])
  const [loading, setLoading] = useState(true)
  const location = useLocation()
  const [subView, setView] = useSubView('list')   // list | add | edit
  // Opened from the dashboard's Log fuel button: this history entry becomes the form,
  // so Cancel, Save and Back all return to the dashboard.
  const openAdd = Boolean(location.state?.add)
  useEffect(() => {
    if (openAdd) setView('add', { replace: true })
  }, [openAdd, setView])
  const view = openAdd ? 'add' : subView
  const [selected, setSelected] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [listError, setListError] = useState(null) // list-view actions (delete / mark done)
  const [deleteConfirm, setDeleteConfirm] = useState(null)

  const fetchLogs = useCallback(async () => {
    if (!activeVehicle) return
    setLoading(true)
    // Retry matching first: a Fin payment may have arrived since the photo was added.
    await matchFuelPhotos()
    const [fresh, finData, pics] = await Promise.all([
      supabase.from('fuel_logs').select('*').eq('vehicle_id', activeVehicle.id).order('odometer_km', { ascending: false }),
      fetchFinFuel(),
      listFuelPhotos(activeVehicle.id),
    ])
    setLogs(fresh.data || [])
    setFin(finData)
    setPhotos(pics)
    setLoading(false)
  }, [activeVehicle])

  useEffect(() => { fetchLogs() }, [fetchLogs])

  const clean = (form) => cleanFuelLog(form, activeVehicle.id)

  const handleAdd = async (form) => {
    setSaving(true); setError(null)
    const { error } = await supabase.from('fuel_logs').insert([clean(form)])
    if (error) { setError(error.message); setSaving(false); return }
    await fetchLogs(); setSaving(false); setView('list')
  }

  const handleEdit = async (form) => {
    setSaving(true); setError(null)
    const { error } = await supabase
      .from('fuel_logs').update(clean(form)).eq('id', selected.id)
    if (error) { setError(error.message); setSaving(false); return }
    await fetchLogs(); setSaving(false); setView('list')
  }

  const handleDelete = async (id) => {
    setListError(null)
    const { error: e } = await supabase.from('fuel_logs').delete().eq('id', id)
    setDeleteConfirm(null)
    if (e) setListError('Could not delete fill-up: ' + e.message)
    await fetchLogs()
  }

  const [finBusy, setFinBusy] = useState(null)
  const markNotFuel = async (transactionId, notFuel) => {
    setListError(null); setFinBusy(transactionId)
    const msg = await setNotFuel(transactionId, notFuel)
    if (msg) setListError('Could not update the Fin payment: ' + msg)
    setFin(await fetchFinFuel()); setFinBusy(null)
  }

  const lastOdometer = logs[0]?.odometer_km || null

  // Per-row distance/economy is derived fresh from the sorted logs on every render, so it
  // stays correct after deletes/edits/reorders (the stored km_since_last trigger did not).
  const {clean:checked, flags} = inspectFuel(logs)
  const derivedById = new Map(
    withDerived([...checked].sort((a, b) => num(a.odometer_km) - num(b.odometer_km))).map(d => [d.id, d])
  )
  const latest = logs[0] ? derivedById.get(logs[0].id) : null

  // Fin fuel payments with no fill yet: counted in fuel used now, and in the
  // distance maths once a later odometer reading closes their interval.
  const { waiting, older, notFuel } = splitPayments(fin.payments, activeVehicle)
  const waitingRows = pendingFills(waiting, fin.prices)
  const { logs: econLogs } = foldPending(checked, waitingRows)

  if (!activeVehicle) return (
    <div className="page">
      <div className="page-header"><h2>Fuel Log</h2></div>
      <div className="placeholder-card"><span>⛽</span><p>Select a vehicle to view fuel logs</p></div>
    </div>
  )

  if (view === 'add') return (
    <div className="page">
      <div className="page-header">
        <h2>Log Fill-up</h2>
        <p className="page-sub">{activeVehicle.name} · {activeVehicle.year} {activeVehicle.make} {activeVehicle.model}</p>
      </div>
      {error && <div className="form-error">{error}</div>}
      <PhotoButtons vehicle={activeVehicle} onDone={async () => { await fetchLogs(); setView('list') }} />
      <p className="fin-waiting-note">Snap the odometer at the pump and the fill is logged from your Fin payment. Or type it in below.</p>
      <FuelForm onSave={handleAdd} onCancel={() => setView('list')} saving={saving} lastOdometer={lastOdometer} />
    </div>
  )

  if (view === 'edit' && selected) return (
    <div className="page">
      <div className="page-header">
        <h2>Edit Fill-up</h2>
        <p className="page-sub">{selected.logged_at} · {Number(selected.odometer_km).toLocaleString()} km</p>
      </div>
      {error && <div className="form-error">{error}</div>}
      <FuelForm
        initial={{ ...selected, logged_at: selected.logged_at?.split('T')[0] || selected.logged_at }}
        onSave={handleEdit}
        onCancel={() => setView('list')}
        saving={saving}
        lastOdometer={lastOdometer}
      />
    </div>
  )

  return (
    <div className="page">
      <div className="page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div>
          <h2>Fuel Log</h2>
          <p className="page-sub">{activeVehicle.name} · {activeVehicle.year} {activeVehicle.make} {activeVehicle.model}</p>
        </div>
        <button className="btn-primary fuel-log-btn" onClick={() => setView('add')}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M4 21h10M14 10h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3" /><path d="M7 7h4" /></svg>
          Log fuel
        </button>
      </div>
      {listError && <div className="form-error">{listError}</div>}
      <PhotoButtons vehicle={activeVehicle} onDone={fetchLogs} />

      {logs.length >= 2 && <><FuelNotice rows={logs}/><FuelSummary uncertain={flags.some(f=>logs.slice(0,10).includes(f.row))} logs={econLogs} usedRows={[...checked, ...waitingRows]} vehicle={activeVehicle} /></>}
      {logs.length >= 2 && logs.slice(0, 10).every(l => l.is_partial) && (
        <p className="fuel-partial-note">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></svg>
          Your last {Math.min(logs.length, 10)} fills are all partial, so per-fill consumption isn't meaningful. The rolling figure above adds up litres and distance across the fills.
        </p>
      )}

      {/* Consumption summary */}
      {logs.length >= 2 && <div className="fuel-desktop-only"><ConsumptionBadge logs={econLogs} /></div>}

      {/* Consumption trend chart */}
      {logs.length >= 4 && <ConsumptionTrend logs={econLogs} />}

      {/* Quick stats */}
      {logs.length > 0 && (
        <div className="fuel-stats-grid fuel-desktop-only">
          <div className="card">
            <div className="card-label">Last Fill</div>
            <div className="card-value">
              {Number(logs[0].total_cost_kes).toLocaleString()} <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>KES</span>
            </div>
            <div className="card-sub">{logs[0].logged_at} · {Number(logs[0].volume_litres).toFixed(2)}L</div>
          </div>
          <div className="card">
            <div className="card-label">Last Price / Litre</div>
            <div className="card-value">
              {logs[0].derived_price_per_litre
                ? `KES ${Number(logs[0].derived_price_per_litre).toFixed(2)}`
                : '—'}
            </div>
            <div className="card-sub">{logs[0].station || 'Station not recorded'}</div>
          </div>
          <div className="card">
            <div className="card-label">Current Odometer</div>
            <div className="card-value">{Number(logs[0].odometer_km).toLocaleString()} <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>km</span></div>
            <div className="card-sub">
              {latest?.kmSince ? `+${Number(latest.kmSince).toLocaleString()} km since last fill` : 'First entry'}
            </div>
          </div>
          <div className="card">
            <div className="card-label">Total Entries</div>
            <div className="card-value">{logs.length}</div>
            <div className="card-sub">
              {logs.length > 0 ? `${logs[logs.length - 1].logged_at} → ${logs[0].logged_at}` : ''}
            </div>
          </div>
        </div>
      )}

      <PhotoList photos={photos} waitingRows={waitingRows} onChanged={fetchLogs} />
      <WaitingPayments rows={waitingRows} older={older} notFuel={notFuel} busy={finBusy} onMark={markNotFuel} />

      {/* Log table */}
      {loading ? (
        <div className="placeholder-card"><p>Loading...</p></div>
      ) : logs.length === 0 ? (
        <div className="placeholder-card">
          <span>⛽</span>
          <p>No fuel logs yet — log your first fill-up</p>
        </div>
      ) : (
        <>
        <div className="fuel-section-heading"><h3>Fills</h3><span aria-hidden="true" /><small>{logs.length} logged</small></div>
        <FillCards key={activeVehicle.id} logs={logs} derivedById={derivedById}
          onEdit={(log) => { setSelected(log); setView('edit') }} onDelete={handleDelete}
          deleteConfirm={deleteConfirm} setDeleteConfirm={setDeleteConfirm} />
        <div className="table-wrapper fuel-desktop-only">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Odometer</th>
                <th>Km Since</th>
                <th>Volume (L)</th>
                <th>Per-fill</th>
                <th>Seg</th>
                <th>Total (KES)</th>
                <th>KES/L</th>
                <th>Type</th>
                <th>Station</th>
                <th>Mode</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {logs.map(log => {
                const d = derivedById.get(log.id) || {}
                return (
                <tr key={log.id} style={d.excluded ? { opacity: 0.5 } : undefined}>
                  <td className="mono">{log.logged_at}</td>
                  <td className="mono primary">{Number(log.odometer_km).toLocaleString()}</td>
                  <td className="mono">
                    {d.kmSince != null ? `+${Number(d.kmSince).toLocaleString()}` : '—'}
                    {d.daysSince != null && d.daysSince > GAP_HINT_DAYS && (
                      <span style={{ color: 'var(--warning-strong)', fontSize: 11 }}> · {d.daysSince}d ⚠</span>
                    )}
                  </td>
                  <td className="mono">{Number(log.volume_litres).toFixed(3)}</td>
                  <td className="mono">{d.perFillL100 != null ? `${d.perFillL100.toFixed(1)}${log.is_partial ? '~' : ''}` : '—'}</td>
                  <td className="mono">{d.segmentL100 != null ? d.segmentL100.toFixed(1) : '—'}</td>
                  <td className="mono">{Number(log.total_cost_kes).toLocaleString()}</td>
                  <td className="mono">{log.derived_price_per_litre ? Number(log.derived_price_per_litre).toFixed(2) : '—'}</td>
                  <td>
                    <span className={`badge ${log.is_partial ? 'badge-amber' : 'badge-green'}`}>
                      {log.is_partial ? 'Partial' : 'Full'}
                    </span>
                    {d.excluded && <span className="badge" style={{ marginLeft: 4 }}>{log.exclude_from_economy ? 'excluded' : 'review gap'}</span>}
                  </td>
                  <td style={{ color: 'var(--text-faint)', fontSize: 12 }}>{log.station || '—'}</td>
                  <td style={{ color: 'var(--text-faint)', fontSize: 12 }}>{log.driving_mode || '—'}</td>
                  <td>
                    <div className="row-actions">
                      <button className="row-btn" onClick={() => { setSelected(log); setView('edit') }}>Edit</button>
                      {deleteConfirm === log.id ? (
                        <>
                          <button className="row-btn row-btn-danger" onClick={() => handleDelete(log.id)}>Confirm</button>
                          <button className="row-btn" onClick={() => setDeleteConfirm(null)}>Cancel</button>
                        </>
                      ) : (
                        <button className="row-btn row-btn-danger" onClick={() => setDeleteConfirm(log.id)}>Delete</button>
                      )}
                    </div>
                  </td>
                </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  )
}
