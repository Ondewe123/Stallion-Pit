import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { isTracked, scheduleProfile } from '../lib/calc/procedureSchedule'
import { findTaskCard, procedureKeys, resolveTaskCards } from '../lib/calc/maintenanceTaskCard'
import MaintenanceTaskCard from './MaintenanceTaskCard'

export function useProcedureSchedule(vehicle) {
  const profile = scheduleProfile(vehicle)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!profile) return
    let alive = true
    const query = async () => {
      try {
        const { data, error } = await supabase.from('procedures').select('id,job_key,title,summary,status')
          .eq('vehicle_id', vehicle.id).in('job_key', procedureKeys(profile))
        if (alive) setResult(error ? { error: true } : { rows: data || [] })
      } catch {
        if (alive) setResult({ error: true })
      }
    }
    query()
    return () => { alive = false }
  }, [profile, vehicle?.id])
  return { profile, result, cards: resolveTaskCards(profile, result?.rows ?? []) }
}

export default function ProcedureSchedule({ reference, items, onTrack, onTrackSelected, loading, trackerUnavailable, saving }) {
  const { profile, result, cards } = reference
  const [picked, setPicked] = useState([])

  if (!profile) return null
  const rows = cards.map(card => card.rule)
  const untracked = rows.filter(rule => !isTracked(rule, items))
  const selected = untracked.filter(rule => picked.includes(rule.item))
  const canSelect = !!onTrackSelected && !trackerUnavailable && !loading
  const confirmSelection = async () => {
    if (!canSelect || saving || !selected.length) return
    if (await onTrackSelected(selected)) setPicked([])
  }
  const controls = () => (
    <div className="maintenance-pick-controls">
      <button className="row-btn" type="button" disabled={saving || !selected.length} onClick={confirmSelection}>
        {saving ? 'Adding…' : `Track selected${selected.length ? ` (${selected.length})` : ''}`}
      </button>
      {selected.length > 0 && <button className="row-btn" type="button" disabled={saving} onClick={() => setPicked([])}>Clear selection</button>}
    </div>
  )
  return (
    <details className="card maintenance-source-fold" aria-labelledby="procedure-schedule-title">
      <summary id="procedure-schedule-title">Component jobs from Procedures{rows.length > 0 && ` · ${rows.length}`}</summary>
      <p className="page-sub" style={{ marginBottom: 12 }}>{profile.note}</p>
      {!result ? <p>Checking the vehicle’s procedures…</p> : result.error ? (
        <p>Could not load the source procedures. Your tracked reminders are unchanged.</p>
      ) : !rows.length ? (
        <p>No matching interval source was found. No reminder was added.</p>
      ) : (
        <>
          {canSelect && untracked.length > 0 && <div className="maintenance-pick-toolbar">
            {controls()}<small>Tick the jobs to track. Set a due date or mileage after adding.</small>
          </div>}
          <div className="table-wrapper">
          <table className="data-table">
            <thead><tr><th>Component job</th><th>Category</th><th>Interval</th><th>Source</th><th>Reminder</th></tr></thead>
            <tbody>
              {rows.map(rule => (
                <tr key={rule.item}>
                  <td className="primary">
                    <div className="maintenance-pick-job">
                      {onTrackSelected && <span className="maintenance-pick-box">
                        {!isTracked(rule, items) && <label>
                          <input type="checkbox" aria-label={`Select ${rule.item} to track`}
                            checked={picked.includes(rule.item)} disabled={!canSelect || saving}
                            onChange={event => {
                              const checked = event.target.checked
                              setPicked(previous => checked ? [...previous, rule.item] : previous.filter(item => item !== rule.item))
                            }} />
                        </label>}
                      </span>}
                      <MaintenanceTaskCard label={rule.item} card={findTaskCard(cards, rule)} />
                    </div>
                  </td>
                  <td>{rule.category}</td>
                  <td>{[rule.km && `${rule.km.toLocaleString()} km`, rule.months && `${rule.months} months`].filter(Boolean).join(' or ')}</td>
                  <td><Link to="/procedures" state={{ viewStack: [`p:${rule.source.id}`] }}>{rule.reference}</Link></td>
                  <td>{loading ? 'Checking…' : trackerUnavailable ? 'Unavailable' : isTracked(rule, items) ? 'Tracked' : (
                    <button type="button" className="row-btn" onClick={() => onTrack(rule)}>Track</button>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length < profile.rules.length && <p className="page-sub">A source is missing or has changed; its interval is not shown.</p>}
          </div>
          {canSelect && selected.length > 0 && controls()}
        </>
      )}
      {profile.sourceAudit && (
        <details className="maintenance-coverage-fold">
          <summary>Mercedes programme and source coverage</summary>
          <ul>{profile.sourceAudit.map(entry => (
            <li key={entry.title}>{entry.href ? <a href={entry.href} target="_blank" rel="noreferrer">{entry.title}</a> : <strong>{entry.title}</strong>}
              <br />{entry.detail}</li>
          ))}</ul>
        </details>
      )}
      {[['Mercedes tasks: verify equipment, conditions or cadence', profile.conditional],
        ['Mercedes worksheet entries not adopted for this car', profile.excluded],
        ['Owner preventive maintenance (not a factory interval)', profile.owner]].map(([label, entries]) => entries?.length > 0 && (
        <details key={label} className="maintenance-coverage-fold">
          <summary>{label} · {entries.length}</summary>
          <ul>{entries.map(entry => (
            <li key={entry.item}><strong>{entry.item}</strong>{entry.basis && <small> ({entry.basis})</small>}<br />{entry.condition}{entry.href && <> <a href={entry.href} target="_blank" rel="noreferrer">Mercedes PMS reference</a></>}</li>
          ))}</ul>
        </details>
      ))}
    </details>
  )
}
