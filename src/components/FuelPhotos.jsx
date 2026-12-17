import { useRef, useState, useEffect } from 'react'
import { addFuelPhoto, matchFuelPhotos, photoUrl, fixFuelPhoto, logPhotoWithPayment, deleteFuelPhoto } from '../lib/fuelPhotos'
import { paymentChoices } from '../lib/calc/fuelPhotoMeta'

const eat = (iso) => iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'time unknown'
const kes = (n) => Math.round(Number(n) || 0).toLocaleString()

// "Add photos" (pick many from the gallery) and "Take photo" (camera). Uploads each
// photo for the active car, then runs the 5-minute matching once.
export function PhotoButtons({ vehicle, onDone }) {
  const pick = useRef(null), snap = useRef(null)
  const [busy, setBusy] = useState(null)
  const [result, setResult] = useState(null)
  const run = async (files) => {
    const list = [...(files || [])]
    if (!list.length) return
    setResult(null)
    const notes = []; let added = 0, dup = 0
    for (let i = 0; i < list.length; i++) {
      setBusy(`Reading photo ${i + 1} of ${list.length}…`)
      const r = await addFuelPhoto(list[i], vehicle.id)
      if (r.status === 'added') added++
      if (r.status === 'duplicate') dup++
      if (r.message) notes.push(r.message)
    }
    setBusy('Matching with Fin payments…')
    const m = await matchFuelPhotos()
    if (m.error) notes.push('Matching failed: ' + m.error)
    setBusy(null)
    setResult({ text: `${added} added${dup ? `, ${dup} already uploaded` : ''} · ${m.logged} ${m.logged === 1 ? 'fill' : 'fills'} logged from Fin`, notes })
    onDone?.()
  }
  return (
    <div className="photo-bar">
      <input ref={pick} type="file" accept="image/*" multiple hidden onChange={e => { run(e.target.files); e.target.value = '' }} />
      <input ref={snap} type="file" accept="image/*" capture="environment" hidden onChange={e => { run(e.target.files); e.target.value = '' }} />
      <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => snap.current?.click()}>Take odometer photo</button>
      <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => pick.current?.click()}>Add photos</button>
      {busy && <span className="photo-bar-status">{busy}</span>}
      {result && !busy && <span className="photo-bar-status">{result.text}</span>}
      {result?.notes?.length > 0 && !busy && <ul className="photo-bar-notes">{result.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
    </div>
  )
}

function Thumb({ path }) {
  const [url, setUrl] = useState(null)
  useEffect(() => { let alive = true; photoUrl(path).then(u => { if (alive) setUrl(u) }); return () => { alive = false } }, [path])
  return url
    ? <a className="photo-thumb" href={url} target="_blank" rel="noreferrer"><img src={url} alt="Odometer photo" loading="lazy" /></a>
    : <span className="photo-thumb" aria-hidden="true" />
}

const STATUS = {
  new: ['Reading…', 'badge'],
  waiting_payment: ['Waiting for Fin payment', 'badge badge-amber'],
  check: ['Check this', 'badge badge-red'],
}

// Photos not yet turned into a fill: readings waiting for their Fin payment, and the
// unclear ones (unreadable, odd reading, several payments) for the person to settle.
export function PhotoList({ photos, waitingRows, onChanged }) {
  const [edit, setEdit] = useState({})
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [confirmDel, setConfirmDel] = useState(null)
  if (!photos.length) return null
  const act = async (id, fn) => {
    setBusy(id); setError(null)
    const msg = await fn()
    if (msg) setError(msg)
    else await matchFuelPhotos()
    setBusy(null); onChanged?.()
  }
  const checks = photos.filter(p => p.status === 'check').length
  return (
    <section className="photo-list" aria-label="Odometer photos">
      <div className="fuel-section-heading"><h3>Odometer photos</h3><span aria-hidden="true" /><small>{photos.length} not logged yet{checks ? ` · ${checks} to check` : ''}</small></div>
      {error && <div className="form-error">{error}</div>}
      {photos.map(p => {
        const [label, cls] = STATUS[p.status] || STATUS.new
        const choices = p.status === 'check' ? paymentChoices(p, waitingRows) : []
        const val = edit[p.id] ?? (p.odometer_km != null ? String(p.odometer_km) : '')
        return (
          <div key={p.id} className={`photo-row photo-row-${p.status}`}>
            <Thumb path={p.storage_path} />
            <div className="photo-body">
              <div className="photo-line">
                <strong>{p.odometer_km != null ? `${Number(p.odometer_km).toLocaleString()} km` : 'No reading'}</strong>
                <span>{eat(p.taken_at)}{p.time_source && p.time_source !== 'exif' ? ` (time from ${p.time_source === 'camera' ? 'camera' : p.time_source === 'manual' ? 'you' : 'file'})` : ''}</span>
                <span className={cls}>{label}</span>
              </div>
              {(p.status_note || p.read_note) && <div className="photo-note">{p.status_note || p.read_note}</div>}
              {p.status === 'check' && (
                <div className="photo-actions">
                  <input type="number" inputMode="numeric" placeholder="km" value={val}
                    onChange={e => setEdit(s => ({ ...s, [p.id]: e.target.value }))} />
                  <button className="row-btn" disabled={busy === p.id || !val}
                    onClick={() => act(p.id, () => fixFuelPhoto(p.id, { odometer_km: Number(val) }))}>Save reading</button>
                  {p.odometer_km != null && choices.map(c => (
                    <button key={c.transaction_id} className="row-btn" disabled={busy === p.id}
                      onClick={() => act(p.id, () => logPhotoWithPayment(p.id, c.transaction_id))}>
                      Use KES {kes(c.total_cost_kes)} · {eat(c.occurred_at)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {confirmDel === p.id
              ? <span className="photo-del"><button className="row-btn row-btn-danger" disabled={busy === p.id} onClick={() => { setConfirmDel(null); act(p.id, () => deleteFuelPhoto(p)) }}>Confirm</button> <button className="row-btn" onClick={() => setConfirmDel(null)}>Cancel</button></span>
              : <button className="row-btn row-btn-danger photo-del" onClick={() => setConfirmDel(p.id)}>Delete</button>}
          </div>
        )
      })}
    </section>
  )
}
