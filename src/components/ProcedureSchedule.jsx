import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { isTracked, scheduleProfile, sourcedItems } from '../lib/calc/procedureSchedule'

export default function ProcedureSchedule({ vehicle, items, onTrack, loading, trackerUnavailable }) {
  const profile = scheduleProfile(vehicle)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!profile) return
    let alive = true
    const query = async () => {
      try {
        const { data, error } = await supabase.from('procedures').select('id,job_key,title,status')
          .eq('vehicle_id', vehicle.id).in('job_key', profile.rules.map(r => r.key))
        if (alive) setResult(error ? { error: true } : { rows: data || [] })
      } catch {
        if (alive) setResult({ error: true })
      }
    }
    query()
    return () => { alive = false }
  }, [profile, vehicle.id])

  if (!profile) return null
  const rows = sourcedItems(profile, result?.rows ?? [])
  return (
    <section className="card" aria-labelledby="procedure-schedule-title" style={{ marginBottom: 16 }}>
      <h3 id="procedure-schedule-title" style={{ margin: '0 0 6px' }}>Service intervals from Procedures</h3>
      <p className="page-sub" style={{ marginBottom: 12 }}>{profile.note}</p>
      {!result ? <p>Checking the vehicle’s procedures…</p> : result.error ? (
        <p>Could not load the source procedures. Your tracked reminders are unchanged.</p>
      ) : !rows.length ? (
        <p>No matching interval source was found. No reminder was added.</p>
      ) : (
        <div className="table-wrapper">
          <table className="data-table">
            <thead><tr><th>Service</th><th>Interval</th><th>Source</th><th>Reminder</th></tr></thead>
            <tbody>
              {rows.map(rule => (
                <tr key={rule.key}>
                  <td className="primary">{rule.item}</td>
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
      )}
    </section>
  )
}
