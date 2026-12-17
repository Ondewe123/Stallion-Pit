import SharedSetup from '../components/SharedSetup'
import { planSetup } from '../lib/procedures/sharedSetup'
import { useVehicle } from '../contexts/VehicleContext'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { canGoBack, useBack } from '../lib/useSubView'
import RefText from '../components/RefText'
import WisText from '../components/WisText'
import { isDuplicateCaution, isWisProcedure } from '../lib/procedures/wisText'
import { useRefIndex } from '../lib/useRefIndex'
import { decodeFocus, describeFocus, focusStepNumbers, procedureChapter } from '../lib/manualRefs'
import { getRun, sendQueueEntry } from '../lib/procedures/api'
import { runProgress } from '../lib/procedures/progress'
import { runCacheKey as cacheKey } from '../lib/snagsCache'
import { drainQueue, enqueue, isNetworkError, isNewer, mergeServerAndQueue, readQueue, safeStorage } from '../lib/procedures/tickQueue'

const RETRY_MS = 30000
const msg = e => e?.message || String(e)

function StepCard({ row, failedError, isCurrent, onSave, finished, busy, refs, wis = false }) {
  const detail = {
    caution: row.caution_snapshot,
    torque_nm: row.torque_nm_snapshot,
    torque_item: row.torque_item_snapshot,
    measure_label: row.measure_label_snapshot,
    branch_note: row.branch_note_snapshot,
    source_detail: row.source_detail_snapshot,
    verify: row.verify_snapshot,
  }
  const [measured, setMeasured] = useState(row.measured_value || '')
  const [note, setNote] = useState(row.note || '')
  const done = Boolean(row.done_at) && !row.skipped
  const state = failedError ? 'failed' : row.syncState

  const save = (patch) => onSave(row.step_no, {
    done_at: row.done_at, skipped: row.skipped, measured_value: measured.trim() || null, note: note.trim() || null, ...patch,
  })

  return (
    <div id={`step-${row.step_no}`} className={`run-step ${done ? 'run-step-done' : ''} ${row.skipped ? 'run-step-skipped' : ''} ${isCurrent ? 'run-step-current' : ''} ${refs.focused ? 'is-ref-focus' : ''}`}>
      <div className="run-step-head">
        <span className="run-step-no">{row.step_no}</span>
        <span className="run-sync" title={failedError || ''}>
          {state === 'waiting' && '⏳ waiting to send'}
          {state === 'saved' && (row.done_at || row.skipped) && '✓ saved'}
          {state === 'failed' && '⚠ not sent yet'}
        </span>
      </div>
      {detail?.branch_note && <RefText as="div" className="proc-branch" text={detail.branch_note} {...refs.props} />}
      {wis
        ? <WisText className="run-step-text" text={row.step_text_snapshot} {...refs.props} />
        : <RefText as="div" className="run-step-text" text={row.step_text_snapshot} {...refs.props} />}
      {detail?.caution && !(wis && isDuplicateCaution(detail.caution, row.step_text_snapshot)) && <div className="proc-caution">⚠ <RefText text={detail.caution} {...refs.props} /></div>}
      <div className="proc-meta">
        {detail?.torque_nm != null && <span className="proc-torque">{Number(detail.torque_nm)} Nm{detail.torque_item ? ` · ${detail.torque_item}` : ''}</span>}
        {detail?.verify && <span className="badge badge-amber">verify</span>}
        {detail?.source_detail && <RefText className="proc-source" text={detail.source_detail} {...refs.props} ctx={{ ...refs.props.ctx, isSource: true }} />}
      </div>
      {failedError && <div className="run-error">Not sent: {failedError}. It stays on this phone and retries automatically.</div>}
      {!finished && (
        <>
          {detail?.measure_label && (
            <div className="form-group run-input">
              <label>{detail.measure_label}</label>
              <input inputMode="decimal" value={measured} onChange={e => setMeasured(e.target.value)} />
            </div>
          )}
          <div className="form-group run-input">
            <label>Note</label>
            <input value={note} onChange={e => setNote(e.target.value)} placeholder="Optional" />
          </div>
          <div className="run-actions">
            {!done && !row.skipped && <>
              <button className="run-btn run-btn-done" disabled={busy} onClick={() => save({ done_at: new Date().toISOString(), skipped: false })}>Done</button>
              <button className="run-btn" disabled={busy} onClick={() => save({ done_at: null, skipped: true })}>Skip</button>
            </>}
            {(done || row.skipped) && <>
              <button className="run-btn" disabled={busy} onClick={() => save({})}>Save note</button>
              <button className="run-btn" disabled={busy} onClick={() => save({ done_at: null, skipped: false })}>Undo</button>
            </>}
          </div>
        </>
      )}
      {finished && (row.measured_value || row.note) && (
        <div className="proc-source">{row.measured_value ? `${detail.measure_label || 'Value'}: ${row.measured_value}` : ''} {row.note || ''}</div>
      )}
    </div>
  )
}

export default function ProcedureRun() {
  const { runId } = useParams()
  return <ProcedureRunForId key={runId} runId={runId} />
}

function ProcedureRunForId({ runId }) {
  const { vehicles } = useVehicle()
  const location = useLocation()
  const goBack = useBack('/snags')
  const storage = useMemo(() => safeStorage(typeof window !== 'undefined' ? window : undefined), [])
  const [run, setRun] = useState(null)
  const hasRun = useRef(false)
  const [sendingDirect, setSendingDirect] = useState(false)
  const [offlineCopy, setOfflineCopy] = useState(false)
  const [loadError, setLoadError] = useState(null)
  const [queue, setQueue] = useState(() => readQueue(storage, runId))
  const [failed, setFailed] = useState({})
  const [actionError, setActionError] = useState(null)
  const [outcome, setOutcome] = useState('')
  const [confirmFinish, setConfirmFinish] = useState(false)
  const draining = useRef(false)
  const drainAgain = useRef(false)

  const load = useCallback(async () => {
    try {
      const { data, error } = await getRun(runId)
      if (error) throw error
      setRun(data); hasRun.current = true; setOfflineCopy(false); setLoadError(null)
      storage.set(cacheKey(runId), JSON.stringify({ run: data }))
    } catch (e) {
      // Already showing the run: keep what is on screen rather than an older cached copy.
      if (hasRun.current) { setOfflineCopy(true); return }
      const cached = storage.get(cacheKey(runId))
      if (cached) {
        try {
          const parsed = JSON.parse(cached)
          if (parsed.run) { setRun(parsed.run); hasRun.current = true; setOfflineCopy(true); return }
        } catch { /* fall through */ }
      }
      setLoadError(msg(e))
    }
  }, [runId, storage])

  const drain = useCallback(async () => {
    // A tick saved while a send is in flight must not wait for the retry timer:
    // note it and go round again once the current send finishes.
    if (draining.current) { drainAgain.current = true; return }
    draining.current = true
    try {
      do {
        drainAgain.current = false
        const res = await drainQueue(storage, runId, entry => sendQueueEntry(runId, entry))
        const nextFailed = {}
        let offline = false
        for (const f of res.failed) {
          // No signal is expected on a garage floor: keep those ticks as "waiting", not errors.
          if (isNetworkError(f.error)) { offline = true; continue }
          nextFailed[f.entry.kind === 'finish' ? 'finish' : f.entry.step_no] = msg(f.error)
        }
        if (res.sent > 0) await load()
        setFailed(nextFailed)
        setQueue(readQueue(storage, runId))
        if (offline) break
      } while (drainAgain.current)
    } catch (e) {
      setActionError(msg(e))
    } finally {
      draining.current = false
    }
  }, [runId, storage, load])

  useEffect(() => { load().then(drain) }, [load, drain])

  useEffect(() => {
    const onOnline = () => drain()
    const onVisible = () => { if (document.visibilityState === 'visible') drain() }
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    const timer = setInterval(() => { if (readQueue(storage, runId).length) drain() }, RETRY_MS)
    return () => {
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(timer)
    }
  }, [drain, storage, runId])

  // Storage blocked or full: send straight away and only show the change once the server has it.
  const sendDirect = async entry => {
    setSendingDirect(true)
    try {
      const { error } = await sendQueueEntry(runId, entry)
      if (error) { setActionError(`Not saved (no offline storage on this browser): ${msg(error)}. Try again when you have signal.`); return }
      setActionError(null)
      await load()
    } finally {
      setSendingDirect(false)
    }
  }

  const saveStep = async (stepNo, fields) => {
    setActionError(null)
    try {
      const entry = { kind: 'step', step_no: stepNo, ...fields, client_updated_at: new Date().toISOString() }
      const { queue: q, persisted } = enqueue(storage, runId, entry)
      if (!persisted) { await sendDirect(entry); return }
      setQueue(q)
      await drain()
    } catch (e) {
      setActionError(msg(e))
    }
  }

  const finish = async () => {
    setActionError(null)
    try {
      const entry = { kind: 'finish', status: 'done', finished_at: new Date().toISOString(), outcome_note: outcome.trim() || null, client_updated_at: new Date().toISOString() }
      const { queue: q, persisted } = enqueue(storage, runId, entry)
      setConfirmFinish(false)
      if (!persisted) { await sendDirect(entry); return }
      setQueue(q)
      await drain()
    } catch (e) {
      setActionError(msg(e))
    }
  }

  const rows = useMemo(() => mergeServerAndQueue(run?.procedure_run_steps || [], queue), [run, queue])
  const progress = runProgress(rows)
  const finishQueued = queue.some(e => e.kind === 'finish')
  const finished = run?.status === 'done' || run?.status === 'abandoned' || finishQueued
  const waiting = queue.length
  const updatedSince = run?.procedures?.updated_at && run?.procedure_updated_at && isNewer(run.procedures.updated_at, run.procedure_updated_at)
  const currentNo = rows.find(r => !r.done_at && !r.skipped)?.step_no

  // Manual references in the steps: resolved against this run's car. "steps 10-12" jumps within the run.
  const refIndex = useRefIndex(run?.vehicle_id)
  const runChapter = useMemo(() => (run ? procedureChapter(run.procedures || {}, run.procedure_run_steps || []) : null), [run])
  const focus = decodeFocus(location.state?.focus)
  const refFrom = location.state?.refFrom || null
  const focusSteps = useMemo(() => focusStepNumbers(focus, rows), [focus, rows])
  const focusKey = focusSteps.join(',')
  const scrolledFor = useRef('')
  useEffect(() => {
    if (!focusKey || scrolledFor.current === `${location.key}:${focusKey}`) return
    scrolledFor.current = `${location.key}:${focusKey}`
    requestAnimationFrame(() => document.getElementById(`step-${focusSteps[0]}`)?.scrollIntoView({ block: 'center' }))
  }, [focusKey, focusSteps, location.key])
  const title = run?.procedures?.title || 'Procedure'
  const refsFor = r => ({
    focused: focusSteps.includes(r.step_no),
    props: {
      index: refIndex,
      ctx: { chapter: procedureChapter(run?.procedures || {}, [r]) || runChapter, procedureId: run?.procedure_id },
      from: `${title.length > 48 ? `${title.slice(0, 46)}…` : title}, step ${r.step_no}`,
      selfRun: true,
    },
  })

  const phases = []
  for (const r of rows) {
    const last = phases[phases.length - 1]
    if (last && last.phase === r.phase_snapshot) last.rows.push(r); else phases.push({ phase: r.phase_snapshot, rows: [r] })
  }

  if (loadError && !run) return (
    <div className="page">
      <div className="form-error">Could not open this run: {loadError}. It needs signal the first time it is opened on this device.</div>
      <button className="btn-back" onClick={goBack}>← Back</button>
    </div>
  )
  if (!run) return <div className="page"><div className="placeholder-card"><p>Loading…</p></div></div>

  const pct = progress.total ? Math.round(((progress.done + progress.skipped) / progress.total) * 100) : 0

  return (
    <div className="page run-page">
      <button className="btn-back ref-back" onClick={goBack}>{refFrom && canGoBack() ? `← Back to ${refFrom}` : '← Back'}</button>
      <div className="page-header">
        <h2>{run.procedures?.title || 'Procedure'}</h2>
        {!run.snags?.title && <p className="page-sub">{vehicles.find(v=>v.id === run.vehicle_id)?.name || 'Vehicle'}</p>}
        {run.snags?.title && <p className="page-sub">{vehicles.find(v=>v.id === run.vehicle_id)?.name || 'Vehicle'} · Snag: {run.snags.title}</p>}
      </div>

      {!finished && !offlineCopy && <SharedSetup active={{id:run.id,vehicle:run.vehicle_id,...planSetup(run.procedures?.tools,rows)}} title={title} />}

      {!storage.available && <div className="proc-warning">Offline saving is unavailable on this browser (private mode?) — each tick needs signal.</div>}
      {offlineCopy && <div className="proc-warning">No signal — showing the copy saved on this phone. Ticks are kept and sent when signal returns.</div>}
      {updatedSince && <div className="proc-warning">This procedure has been updated since this run started. This run keeps the steps, torques and cautions it started with.</div>}
      {sendingDirect && <div className="run-waiting">Sending…</div>}
      {waiting > 0 && <div className="run-waiting">⏳ {waiting} {waiting === 1 ? 'change' : 'changes'} waiting to send{failed.finish ? ` — finish not sent: ${failed.finish}` : ''}</div>}
      {actionError && <div className="form-error">{actionError}</div>}

      {focus && focusSteps.length > 0 && (
        <div className="ref-banner" role="status">
          <span>Showing {describeFocus(focus)}{refFrom ? <> from <strong>{refFrom}</strong></> : null}</span>
          {canGoBack() && <button className="row-btn" onClick={goBack}>← Back</button>}
        </div>
      )}

      <div className="run-progress">
        <div className="run-progress-bar"><div style={{ width: `${pct}%` }} /></div>
        <div className="proc-source">{progress.done} done · {progress.skipped} skipped · {progress.remaining} to go</div>
      </div>

      {phases.map(g => (
        <div key={`${g.phase}-${g.rows[0].step_no}`} className="run-phase">
          <div className="form-section-title">{g.phase}</div>
          {g.rows.map(r => (
            <StepCard
              key={r.step_no}
              row={r}
              failedError={failed[r.step_no]}
              isCurrent={r.step_no === currentNo}
              onSave={saveStep}
              finished={finished}
              busy={sendingDirect}
              refs={refsFor(r)}
              wis={isWisProcedure(run.procedures)}
            />
          ))}
        </div>
      ))}

      <div className="card proc-block">
        {finished ? (
          <p>{finishQueued ? 'Done — waiting to send.' : `Finished${run.finished_at ? ` ${new Date(run.finished_at).toLocaleString()}` : ''}.`} {run.outcome_note || ''}</p>
        ) : confirmFinish ? (
          <>
            <div className="form-group run-input">
              <label>Outcome — what did you find and do?</label>
              <textarea rows={3} value={outcome} onChange={e => setOutcome(e.target.value)} />
            </div>
            {progress.remaining > 0 && <p className="proc-warning">{progress.remaining} step(s) not ticked yet.</p>}
            <div className="run-actions">
              <button className="run-btn" onClick={() => setConfirmFinish(false)}>Back</button>
              <button className="run-btn run-btn-done" onClick={finish}>Finish run</button>
            </div>
            <p className="proc-source">Finishing does not close the snag — resolve it on the Snags page when you are happy.</p>
          </>
        ) : (
          <button className="run-btn run-btn-done" onClick={() => setConfirmFinish(true)}>Finish…</button>
        )}
      </div>
    </div>
  )
}
