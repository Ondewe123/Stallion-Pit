// Organises the procedure list into manual chapters for the Procedures page.
// Pure functions only: no Supabase, no React.

const CHAPTER_NAMES = {
  'MR 307': { 0: 'General', 1: 'Engine and peripherals', 2: 'Transmission', 3: 'Chassis' },
  Haynes: {
    1: 'Routine maintenance', 2: 'Engine', 3: 'Cooling, heating and air con', '4A': 'Fuel and exhaust (petrol)',
    '4B': 'Fuel and exhaust (diesel)', 5: 'Engine electrical', 6: 'Emission control', 7: 'Transmission',
    8: 'Driveshafts and final drive', 9: 'Braking system', 10: 'Suspension and steering', 11: 'Bodywork and fittings',
    12: 'Body electrical',
  },
}

export const OWN_KEY = 'own'

function isHaynes(p) {
  return (p.sources || []).some(s => s?.kind === 'haynes' || /^HAYNES/i.test(s?.ref || ''))
}

// Works out the manual chapter and section number from a procedure title, e.g.
// "MR307 3.12 Front pads" -> MR 307 ch.3, section 3.12; "9.04 Front brake pads" (Haynes) -> ch.9.
// Anything without a section number is a job plan written for a job, not a manual section.
export function chapterOf(p) {
  const title = p?.title || ''
  let m = title.match(/^MR\s?307\s+(\d+[A-Z]?)\.(\d+)\s+(.*)$/i)
  if (m) return { manual: 'MR 307', chapter: m[1].toUpperCase(), section: `${m[1]}.${m[2]}`, rest: m[3] }
  m = title.match(/^(\d+[A-Z]?)\.(\d+)\s+(.*)$/)
  if (m) return { manual: isHaynes(p) ? 'Haynes' : 'Manual', chapter: m[1].toUpperCase(), section: `${m[1]}.${m[2]}`, rest: m[3] }
  return { manual: null, chapter: null, section: null, rest: title }
}

function chapterSortKey(ch) {
  const m = String(ch).match(/^(\d+)(.*)$/)
  return m ? [Number(m[1]), m[2]] : [Infinity, String(ch)]
}

function compareSection(a, b) {
  const [ca, sa] = a.split('.')
  const [cb, sb] = b.split('.')
  const [na, la] = chapterSortKey(ca)
  const [nb, lb] = chapterSortKey(cb)
  return na - nb || la.localeCompare(lb) || Number(sa) - Number(sb)
}

export function chapterLabel(manual, chapter) {
  const name = CHAPTER_NAMES[manual]?.[chapter]
  return name ? `${chapter} ${name}` : `Chapter ${chapter}`
}

// Lower-case text a search box matches against: the title and the system.
function haystack(p) {
  return `${p.title || ''} ${p.system || ''}`.toLowerCase()
}

export function matchesQuery(p, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const text = haystack(p)
  return words.every(w => text.includes(w))
}

// Returns [{ key, manual, label, items }] with job plans first, then each manual's chapters in order.
// Each item is the procedure plus { section, shortTitle } for display.
export function groupByChapter(procedures) {
  const groups = new Map()
  for (const p of procedures || []) {
    const c = chapterOf(p)
    const key = c.manual ? `${c.manual}|${c.chapter}` : OWN_KEY
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        manual: c.manual,
        chapter: c.chapter,
        label: c.manual ? chapterLabel(c.manual, c.chapter) : 'Job plans',
        items: [],
      })
    }
    groups.get(key).items.push({ ...p, section: c.section, shortTitle: c.rest })
  }
  for (const g of groups.values()) {
    g.items.sort((a, b) => (a.section && b.section ? compareSection(a.section, b.section) : 0) || (a.title || '').localeCompare(b.title || ''))
  }
  return [...groups.values()].sort((a, b) => {
    if (a.key === OWN_KEY) return -1
    if (b.key === OWN_KEY) return 1
    if (a.manual !== b.manual) return a.manual.localeCompare(b.manual)
    const [na, la] = chapterSortKey(a.chapter)
    const [nb, lb] = chapterSortKey(b.chapter)
    return na - nb || la.localeCompare(lb)
  })
}

// Procedures that sit above the chapters: ones with an open run (started or planned), then pinned ones.
export function pinnedOnTop(procedures, pinnedIds) {
  const pins = new Set(pinnedIds || [])
  const withChapter = (procedures || []).map(p => {
    const c = chapterOf(p)
    return { ...p, section: c.section, shortTitle: c.rest }
  })
  const open = withChapter.filter(p => p.openRunCount > 0)
  const pinned = withChapter.filter(p => !(p.openRunCount > 0) && pins.has(p.id))
  const byTitle = (a, b) => (a.title || '').localeCompare(b.title || '')
  return [...open.sort(byTitle), ...pinned.sort(byTitle)]
}

// Pins are kept on this device only (no database change), one list per vehicle.
const pinKey = vehicleId => `sp.procedurePins.${vehicleId}`

export function loadPins(vehicleId, storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(pinKey(vehicleId))
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.filter(x => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function savePins(vehicleId, ids, storage = globalThis.localStorage) {
  try { storage?.setItem(pinKey(vehicleId), JSON.stringify(ids)) } catch { /* storage full or blocked: pins just won't stick */ }
}
