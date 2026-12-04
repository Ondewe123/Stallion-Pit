// Turn a validated procedure.v1 file into the rows to write — pure, no Supabase.
// Spec §6.3 (incl. builder-check calls: part resolution, re-import, edited steps).

import { FORMAT, validateProcedureFile } from './format.js'

export function normaliseVin(s) {
  return typeof s === 'string' ? s.replace(/\s+/g, '').toUpperCase() : ''
}

const normPart = s => (typeof s === 'string' ? s.replace(/\s+/g, '').toUpperCase() : '')

export function resolvePart(partNumber, ipcParts, preferred) {
  const want = normPart(partNumber)
  if (!want) return { ipcPartId: null, ambiguous: false }
  const matches = (ipcParts || []).filter(p => normPart(p.part_number) === want)
  if (matches.length === 0) return { ipcPartId: null, ambiguous: false }
  if (preferred?.catalog_group) {
    const inGroup = matches.filter(p =>
      String(p.catalog_group) === String(preferred.catalog_group) &&
      (!preferred.subgroup || String(p.subgroup) === String(preferred.subgroup)))
    if (inGroup.length >= 1) return { ipcPartId: inGroup[0].id, ambiguous: inGroup.length > 1 }
  }
  return { ipcPartId: matches[0].id, ambiguous: matches.length > 1 }
}

const textOrNull = v => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null)

export function planImport({ file, vehicles, ipcParts, existingProcedure, existingSteps }) {
  const errors = validateProcedureFile(file)
  if (errors.length) return { ok: false, errors }

  const vin = normaliseVin(file.vehicle.vin)
  const vehicle = (vehicles || []).find(v => normaliseVin(v.vin) === vin)
  if (!vehicle) {
    return { ok: false, errors: [`No vehicle with VIN ${vin} — check the VIN on the Fleet page.`] }
  }

  const warnings = []
  const preferred = file.ipc?.catalog_group ? { catalog_group: file.ipc.catalog_group, subgroup: file.ipc.subgroup } : null
  const ambiguous = new Set()
  const resolve = (num, pref) => {
    const r = resolvePart(num, ipcParts, pref)
    if (r.ambiguous) ambiguous.add(num)
    return r.ipcPartId
  }

  const isReimport = Boolean(existingProcedure)
  if (isReimport && existingProcedure.status === 'checked') warnings.push('Re-import will reset status to draft')
  if (isReimport && existingProcedure.vehicle_id && existingProcedure.vehicle_id !== vehicle.id) {
    warnings.push('This file is for a different vehicle than the existing procedure - it will move to that vehicle')
  }

  const procedureRow = {
    vehicle_id: vehicle.id,
    job_key: file.job_key.trim(),
    external_key: file.external_key.trim(),
    title: file.title.trim(),
    system: textOrNull(file.system),
    summary: textOrNull(file.summary),
    difficulty: textOrNull(file.difficulty),
    ipc_catalog_group: preferred ? String(preferred.catalog_group) : null,
    ipc_subgroup: preferred?.subgroup ? String(preferred.subgroup) : null,
    specs: (file.specs || []).map(s => (typeof s.source_ref === 'string' ? { ...s, source_ref: s.source_ref.trim() } : s)),
    tools: file.tools || [],
    consumables: file.consumables || [],
    sources: file.sources.map(s => ({ ...s, ref: s.ref.trim() })),
    status: 'draft',
    format_version: FORMAT,
  }

  const stepRows = file.steps.map((s, i) => {
    const partNumbers = (s.part_numbers || []).map(p => p.trim())
    return {
      step_no: i + 1,
      phase: s.phase.trim(),
      text: s.text.trim(),
      caution: textOrNull(s.caution),
      torque_nm: typeof s.torque_nm === 'number' ? s.torque_nm : null,
      torque_item: textOrNull(s.torque_item),
      measure_label: textOrNull(s.measure_label),
      ipc_part_ids: partNumbers.map(n => resolve(n, preferred)).filter(Boolean),
      part_numbers: partNumbers,
      source_ref: textOrNull(s.source_ref),
      source_detail: textOrNull(s.source_detail),
      verify: s.verify === true,
      branch_note: textOrNull(s.branch_note),
    }
  })

  const partsUnresolved = []
  const partRows = (file.parts || []).map(p => {
    const pref = p.ipc?.catalog_group ? p.ipc : preferred
    const ipcPartId = resolve(p.part_number.trim(), pref)
    if (!ipcPartId) partsUnresolved.push(p.part_number.trim())
    return {
      ipc_part_id: ipcPartId,
      part_number: p.part_number.trim(),
      name: p.name.trim(),
      quantity: typeof p.quantity === 'number' ? p.quantity : 1,
      note: textOrNull(p.note),
      optional: p.optional === true,
    }
  })

  for (const num of ambiguous) warnings.push(`Part ${num} appears in more than one IPC diagram — linked to the first match`)

  const editedSteps = (existingSteps || []).filter(s => s.edited_at).map(s => s.step_no).sort((a, b) => a - b)
  if (editedSteps.length) warnings.push(`Re-import will overwrite your edits to step(s) ${editedSteps.join(', ')}`)

  const verifyCount = stepRows.filter(s => s.verify).length + (file.specs || []).filter(s => s.verify === true).length

  return {
    ok: true,
    vehicleId: vehicle.id,
    isReimport,
    procedureRow,
    stepRows,
    partRows,
    warnings,
    editedSteps,
    verifyCount,
    partsResolved: partRows.length - partsUnresolved.length,
    partsUnresolved,
  }
}
