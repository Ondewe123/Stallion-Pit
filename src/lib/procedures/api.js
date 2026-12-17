// Supabase calls for the procedures library. Every function returns { data, error } and
// never throws, so pages can show the real error. RLS scopes everything to the owner.

import { supabase } from '../supabase'
import { drainQueue, isNewer, queuedRunIds } from './tickQueue'
import { fetchAllRows } from '../supabase/fetchAllRows'

const wrap = async fn => {
  try {
    return await fn()
  } catch (error) {
    return { data: null, error }
  }
}

export function listProcedures(vehicleId) {
  return wrap(async () => {
    // Paged: Supabase returns at most 1,000 rows per request, and a full manual has more.
    const { data, error } = await fetchAllRows(() => supabase
      .from('procedures')
      .select('id, job_key, external_key, title, system, status, sources, updated_at, procedure_steps(step_no, verify), procedure_runs(id, status)')
      .eq('vehicle_id', vehicleId)
      .order('title')
      .order('id'))
    if (error) return { data: null, error }
    const rows = (data || []).map(p => ({
      ...p,
      stepCount: (p.procedure_steps || []).length,
      verifyCount: (p.procedure_steps || []).filter(s => s.verify).length,
      runCount: (p.procedure_runs || []).length,
      plannedCount: (p.procedure_runs || []).filter(r=>r.status==='planned').length,
      startedCount: (p.procedure_runs || []).filter(r=>r.status==='in_progress').length,
      openRunCount: (p.procedure_runs || []).filter(r => r.status === 'in_progress' || r.status === 'planned').length,
    }))
    return { data: rows, error: null }
  })
}

export function getProcedure(id) {
  return wrap(async () => {
    const { data, error } = await supabase
      .from('procedures')
      .select('*, procedure_steps(*), procedure_parts(*, ipc_parts(id, part_number, name, catalog_group, subgroup, diagram_title))')
      .eq('id', id)
      .single()
    if (error) return { data: null, error }
    data.procedure_steps = (data.procedure_steps || []).sort((a, b) => a.step_no - b.step_no)
    return { data, error: null }
  })
}

export function findByExternalKey(externalKey) {
  return wrap(async () => {
    const { data, error } = await supabase
      .from('procedures')
      .select('id, status, vehicle_id, procedure_steps(step_no, edited_at)')
      .eq('external_key', externalKey)
      .maybeSingle()
    return { data, error }
  })
}

// Writes a planImport() result. Re-import (same external_key) updates the header and
// replaces steps and parts; runs keep their own snapshots so they are untouched.
export function applyImport(plan) {
  return wrap(async () => {
    const existing = await findByExternalKey(plan.procedureRow.external_key)
    if (existing.error) return existing
    const now = new Date().toISOString()
    let procedureId
    if (existing.data) {
      procedureId = existing.data.id
      const { error } = await supabase.from('procedures')
        .update({ ...plan.procedureRow, imported_at: now, updated_at: now })
        .eq('id', procedureId)
      if (error) return { data: null, error }
    } else {
      const { data, error } = await supabase.from('procedures')
        .insert([{ ...plan.procedureRow, imported_at: now, updated_at: now }])
        .select('id')
        .single()
      if (error) return { data: null, error }
      procedureId = data.id
    }
    const partial = msg => ({ data: { id: procedureId }, error: { message: `${msg} — import partly saved; re-import the same file to finish.` } })
    const delSteps = await supabase.from('procedure_steps').delete().eq('procedure_id', procedureId)
    if (delSteps.error) return partial(delSteps.error.message)
    const delParts = await supabase.from('procedure_parts').delete().eq('procedure_id', procedureId)
    if (delParts.error) return partial(delParts.error.message)
    if (plan.stepRows.length) {
      const { error } = await supabase.from('procedure_steps').insert(plan.stepRows.map(s => ({ ...s, procedure_id: procedureId })))
      if (error) return partial(error.message)
    }
    if (plan.partRows.length) {
      const { error } = await supabase.from('procedure_parts').insert(plan.partRows.map(p => ({ ...p, procedure_id: procedureId })))
      if (error) return partial(error.message)
    }
    return { data: { id: procedureId }, error: null }
  })
}

const STEP_EDITABLE = ['text', 'caution', 'torque_nm', 'verify']

export function updateStep(stepId, patch) {
  return wrap(async () => {
    const clean = {}
    for (const k of STEP_EDITABLE) if (k in patch) clean[k] = patch[k]
    clean.edited_at = new Date().toISOString()
    const { data, error } = await supabase.from('procedure_steps').update(clean).eq('id', stepId).select('*').single()
    return { data, error }
  })
}

export function setProcedureStatus(id, status) {
  return wrap(async () => {
    const { error } = await supabase.from('procedures').update({ status }).eq('id', id)
    return { data: null, error }
  })
}

export function deleteProcedure(id) {
  return wrap(async () => {
    const { count, error: countError } = await supabase.from('procedure_runs')
      .select('id', { count: 'exact', head: true }).eq('procedure_id', id)
    if (countError) return { data: null, error: countError }
    if (count > 0) return { data: null, error: { message: 'This procedure has runs, so it cannot be deleted.' } }
    const { error } = await supabase.from('procedures').delete().eq('id', id)
    return { data: null, error }
  })
}

export function startRun({ procedure, steps, snagId, workOrderId, vehicleId }) {
  return wrap(async () => {
    const { data: run, error } = await supabase.from('procedure_runs').insert([{
      procedure_id: procedure.id,
      vehicle_id: vehicleId,
      snag_id: snagId || null,
      work_order_id: workOrderId || null,
      status: 'in_progress',
      started_at: new Date().toISOString(),
      procedure_updated_at: procedure.updated_at,
    }]).select('id').single()
    if (error) return { data: null, error }
    const rows = steps.map(s => ({
      run_id: run.id,
      step_no: s.step_no,
      step_text_snapshot: s.text,
      phase_snapshot: s.phase,
      caution_snapshot: s.caution,
      torque_nm_snapshot: s.torque_nm,
      torque_item_snapshot: s.torque_item,
      measure_label_snapshot: s.measure_label,
      branch_note_snapshot: s.branch_note,
      source_detail_snapshot: s.source_detail,
      verify_snapshot: Boolean(s.verify),
    }))
    const { error: stepsError } = await supabase.from('procedure_run_steps').insert(rows)
    if (stepsError) {
      const { error: undoError } = await supabase.from('procedure_runs').delete().eq('id', run.id)
      const extra = undoError ? ` An empty run may be left on the snag — delete it: ${undoError.message}` : ''
      return { data: null, error: { message: `${stepsError.message}.${extra}` } }
    }
    return { data: { id: run.id }, error: null }
  })
}

export function getRun(runId) {
  return wrap(async () => {
    const { data, error } = await supabase
      .from('procedure_runs')
      .select('*, procedure_run_steps(*), procedures(id, title, updated_at, sources, external_key, tools), snags(id, title)')
      .eq('id', runId)
      .single()
    if (error) return { data: null, error }
    data.procedure_run_steps = (data.procedure_run_steps || []).sort((a, b) => a.step_no - b.step_no)
    return { data, error: null }
  })
}

// Full step snapshot for the runner (live procedure detail: cautions, torques, sources).
export function getProcedureSteps(procedureId) {
  return wrap(async () => {
    const { data, error } = await supabase.from('procedure_steps').select('*').eq('procedure_id', procedureId).order('step_no')
    return { data, error }
  })
}

// Sends one queued entry. Steps upsert on (run_id, step_no) so a resend is harmless.
export function sendQueueEntry(runId, entry) {
  return wrap(async () => {
    if (entry.kind === 'finish') {
      const { error } = await supabase.from('procedure_runs')
        .update({ status: entry.status, finished_at: entry.finished_at, outcome_note: entry.outcome_note })
        .eq('id', runId)
      return { data: null, error }
    }
    const { data, error } = await supabase.from('procedure_run_steps')
      .update({
        done_at: entry.done_at,
        skipped: entry.skipped,
        measured_value: entry.measured_value,
        note: entry.note,
        client_updated_at: entry.client_updated_at,
      })
      .eq('run_id', runId)
      .eq('step_no', entry.step_no)
      // Newest wins on the server too: never overwrite a row changed later (e.g. from another device).
      .or(`client_updated_at.is.null,client_updated_at.lte.${entry.client_updated_at}`)
      .select('step_no')
    if (error) return { data: null, error }
    if (data && data.length > 0) return { data: null, error: null }
    // Nothing updated: only fine if the server already holds this change or a newer one.
    const { data: row, error: readError } = await supabase.from('procedure_run_steps')
      .select('client_updated_at').eq('run_id', runId).eq('step_no', entry.step_no).maybeSingle()
    if (readError) return { data: null, error: readError }
    if (!row) return { data: null, error: { message: `Step ${entry.step_no} is missing on the server` } }
    if (isNewer(entry.client_updated_at, row.client_updated_at)) {
      return { data: null, error: { message: `Step ${entry.step_no} was not saved by the server` } }
    }
    return { data: null, error: null }
  })
}

export function deleteRun(runId) {
  return wrap(async () => {
    const { error } = await supabase.from('procedure_runs').delete().eq('id', runId)
    return { data: null, error }
  })
}

export function addPartToSnag(snagId, ipcPartId, quantity) {
  return wrap(async () => {
    const { error } = await supabase.from('snag_ipc_parts')
      .insert([{ snag_id: snagId, ipc_part_id: ipcPartId, quantity_needed: quantity || 1 }])
    if (error && error.code === '23505') return { data: null, error: null } // already linked
    return { data: null, error }
  })
}

export function listRunsForSnags(snagIds) {
  return wrap(async () => {
    const all = []
    for (let i = 0; i < snagIds.length; i += 100) {
      const { data, error } = await supabase
        .from('procedure_runs')
        .select('id, snag_id, status, procedures(title), procedure_run_steps(done_at, skipped)')
        .in('snag_id', snagIds.slice(i, i + 100))
        .order('created_at', { ascending: false })
      if (error) return { data: null, error }
      all.push(...(data || []))
    }
    return { data: all, error: null }
  })
}

// Send anything waiting on this device, for every run (app start / back online).
export async function drainAllQueues(storage) {
  let sent = 0
  for (const runId of queuedRunIds(storage)) {
    try {
      const res = await drainQueue(storage, runId, entry => sendQueueEntry(runId, entry))
      sent += res.sent
    } catch { /* stays queued; retried next time */ }
  }
  return sent
}

// IPC rows for just the part numbers a file mentions, on that vehicle's catalogue(s).
export function loadIpcPartsForNumbers(vehicleId, partNumbers) {
  return wrap(async () => {
    const nums = [...new Set(partNumbers.map(n => n.replace(/\s+/g, '').toUpperCase()).filter(Boolean))]
    if (!nums.length) return { data: [], error: null }
    const { data: cats, error: catError } = await supabase.from('ipc_catalogs').select('id').eq('vehicle_id', vehicleId)
    if (catError) return { data: null, error: catError }
    if (!cats?.length) return { data: [], error: null }
    const { data, error } = await supabase.from('ipc_parts')
      .select('id, part_number, name, catalog_group, subgroup')
      .in('catalog_id', cats.map(c => c.id))
      .in('part_number', nums)
    return { data, error }
  })
}

export function listVehiclesWithVin() {
  return wrap(async () => {
    const { data, error } = await supabase.from('vehicles').select('id, name, make, model, vin')
    return { data, error }
  })
}

// Manual figures live in the private `manual-pages` bucket (third-party copyright, never in
// the repo). Owner-only RLS; the page gets a short-lived signed URL.
export const MANUAL_BUCKET = 'manual-pages'
export function getStepImageUrl(path) {
  return supabase.storage.from(MANUAL_BUCKET).createSignedUrl(path, 3600)
}

// WIS's own names for its document types and chapters (Mercedes text, so kept in the private
// bucket next to the manual pages, never in the repo): {user_id}/wis/names.json =
// { types: { AR: { name } }, groups: { '42': 'title', '42.10': 'title' } }. Returns null when
// the file isn't there; the list then falls back to short labels.
let wisNamesCache = null
export async function getWisNames() {
  if (wisNamesCache) return wisNamesCache
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const uid = session?.user?.id
    if (!uid) return null
    const { data, error } = await supabase.storage.from(MANUAL_BUCKET).download(`${uid}/wis/names.json`)
    if (error || !data) return null
    wisNamesCache = JSON.parse(await data.text())
    return wisNamesCache
  } catch {
    return null
  }
}

// Suggestions only. Everything is read through the existing owner-only RLS.
export function listSharedSetupRuns(vehicleIds) {
  return wrap(async () => {
    if (!vehicleIds.length) return {data:[],error:null}
    return fetchAllRows(() => supabase.from('procedure_runs')
      .select('id,vehicle_id,procedure_id,snag_id,work_order_id,status,procedures(id,vehicle_id,title,tools),snags(id,vehicle_id,status,title),work_orders(id,vehicle_id,status,target_date),procedure_run_steps(step_no,step_text_snapshot,done_at,skipped,client_updated_at)')
      .in('vehicle_id',vehicleIds)
      .in('status',['planned','in_progress'])
      .order('id'),100)
  })
}
