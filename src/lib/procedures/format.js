// procedure.v1 file validation — pure, no React/Supabase.
// Spec: docs/superpowers/specs/2026-11-14-procedures-library-design.md §6.3
// Collects every problem at once; never throws.

export const FORMAT = 'procedure.v1'
export const SOURCE_KINDS = ['haynes', 'wis', 'other']

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const nonEmpty = v => typeof v === 'string' && v.trim() !== ''
const isNum = v => typeof v === 'number' && Number.isFinite(v)

export function validateProcedureFile(obj) {
  if (!isObj(obj)) return ['This is not a procedure file (expected a JSON object).']
  const errors = []

  if (obj.format !== FORMAT) errors.push(`format must be '${FORMAT}' (found '${obj.format ?? ''}')`)
  if (!isObj(obj.vehicle) || !nonEmpty(obj.vehicle.vin)) errors.push('vehicle.vin is missing')
  for (const key of ['external_key', 'job_key', 'title']) {
    if (!nonEmpty(obj[key])) errors.push(`${key} is missing`)
  }

  const refs = new Set()
  if (!Array.isArray(obj.sources) || obj.sources.length === 0) {
    errors.push('sources must list at least one source')
  } else {
    obj.sources.forEach((s, i) => {
      const label = `Source ${i + 1}`
      if (!isObj(s) || !nonEmpty(s.ref)) { errors.push(`${label}: ref is missing`); return }
      const ref = s.ref.trim()
      if (refs.has(ref)) errors.push(`${label}: ref '${ref}' is used more than once`)
      refs.add(ref)
      if (!SOURCE_KINDS.includes(s.kind)) errors.push(`${label}: kind must be one of ${SOURCE_KINDS.join(', ')}`)
      if (!nonEmpty(s.citation)) errors.push(`${label}: citation is missing`)
    })
  }

  const checkRef = (label, ref) => {
    if (typeof ref === 'string' && ref.trim() !== '' && !refs.has(ref.trim())) {
      errors.push(`${label}: source_ref '${ref}' is not listed in sources`)
    }
  }
  const checkVerify = (label, v) => {
    if (v !== undefined && v !== null && typeof v !== 'boolean') errors.push(`${label}: verify must be true or false`)
  }

  if (obj.specs !== undefined && !Array.isArray(obj.specs)) errors.push('specs must be a list')
  ;(Array.isArray(obj.specs) ? obj.specs : []).forEach((s, i) => {
    const label = `Spec ${i + 1}`
    if (!isObj(s) || !nonEmpty(s.label)) { errors.push(`${label}: label is missing`); return }
    checkRef(label, s.source_ref)
    checkVerify(label, s.verify)
  })

  if (obj.consumables !== undefined && !Array.isArray(obj.consumables)) errors.push('consumables must be a list')
  ;(Array.isArray(obj.consumables) ? obj.consumables : []).forEach((c, i) => {
    const label = `Consumable ${i + 1}`
    if (!isObj(c) || !nonEmpty(c.name)) { errors.push(`${label}: name is missing`); return }
    checkRef(label, c.source_ref)
  })

  if (obj.tools !== undefined && !(Array.isArray(obj.tools) && obj.tools.every(t => typeof t === 'string'))) {
    errors.push('tools must be a list of text')
  }

  if (obj.parts !== undefined && !Array.isArray(obj.parts)) errors.push('parts must be a list')
  ;(Array.isArray(obj.parts) ? obj.parts : []).forEach((p, i) => {
    const label = `Part ${i + 1}`
    if (!isObj(p)) { errors.push(`${label}: not an object`); return }
    if (!nonEmpty(p.part_number)) errors.push(`${label}: part_number is missing`)
    if (!nonEmpty(p.name)) errors.push(`${label}: name is missing`)
    if (p.quantity !== undefined && p.quantity !== null && !(isNum(p.quantity) && p.quantity > 0)) {
      errors.push(`${label}: quantity must be a positive number`)
    }
  })

  if (!Array.isArray(obj.steps) || obj.steps.length === 0) {
    errors.push('steps must list at least one step')
  } else {
    obj.steps.forEach((s, i) => {
      const label = `Step ${i + 1}`
      if (!isObj(s)) { errors.push(`${label}: not an object`); return }
      if (!nonEmpty(s.phase)) errors.push(`${label}: phase is missing`)
      if (!nonEmpty(s.text)) errors.push(`${label}: text is missing`)
      if (s.torque_nm !== undefined && s.torque_nm !== null && !isNum(s.torque_nm)) {
        errors.push(`${label}: torque_nm must be a number or null`)
      }
      if (s.part_numbers !== undefined && !(Array.isArray(s.part_numbers) && s.part_numbers.every(nonEmpty))) {
        errors.push(`${label}: part_numbers must be a list of part numbers`)
      }
      checkRef(label, s.source_ref)
      checkVerify(label, s.verify)
    })
  }

  return errors
}
