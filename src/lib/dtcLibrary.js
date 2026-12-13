// Match logged fault codes to reference meanings in dtc_library.
// A code can appear in several module tables (e.g. 01044 "incorrectly coded"
// in ABS, airbag and comfort), so entries from the code's own module come first.

export const normCode = (code) => String(code || '').trim().toUpperCase()

const moduleNo = (text) => {
  const m = /^\s*(\d{2})\b/.exec(String(text || ''))
  return m ? m[1] : null
}

export function indexLibrary(rows) {
  const map = new Map()
  for (const r of rows || []) {
    for (const k of [normCode(r.code), normCode(r.alt_code)]) {
      if (!k) continue
      if (!map.has(k)) map.set(k, [])
      map.get(k).push(r)
    }
  }
  return map
}

// Returns { entries, sameModule } for one logged code, or null when the library has nothing.
export function lookupCode(index, code, module) {
  const list = index.get(normCode(code))
  if (!list || list.length === 0) return null
  const mod = moduleNo(module)
  const same = mod ? list.filter(r => moduleNo(r.system) === mod) : []
  if (same.length) return { entries: same, sameModule: true }
  return { entries: list, sameModule: !mod }
}

export function sourceLabel(r) {
  if (!r) return ''
  return r.source_model ? `${r.source} · ${r.source_model}` : r.source
}
