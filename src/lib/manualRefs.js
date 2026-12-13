// Finds manual and parts-catalogue references in free text ("97.28", "Haynes 4A.07 steps 26-31",
// "Chapter 11, Section 18", "section 7 paras 8-15", "IPC 47/060", "steps 10-12") so pages can turn
// them into links. Pure functions only: no Supabase, no React.

import { chapterOf } from './procedures/organise'

// Units that follow a decimal number that is a measurement, not a section ("0.35 mm2", "1.06 bar").
const UNIT_AFTER = /^\s*(?:mm2?|cm|m\b|bar|n\s?m|n·m|da\s?n|v\b|a\b|ah\b|kg|g\b|l\b|litres?|liters?|%|°|kw|km|kpa|mpa|psi|ohm|Ω|k?Ω|s\b|secs?|x\b|in\b|"|rpm|hz|mbar|cc|ml)/i
// Words before a dotted number that make it a date or a model year ("vehicles up to 03.05").
// Also page and figure numbers ("p 9.11", "fig 13.7").
const DATE_BEFORE = /\b(?:up to|from|since|until|before|after|as of|model year|my|built|produced|week|wk|vehicles|cars|pp?\.?|pages?|figs?\.?|figures?)\s*$/i
// The second number of a measured range ("0.04 … 0.08", "0.75-0.90").
const RANGE_BEFORE = /\d\.\d+\s*(?:[-–…▸→]|\.\.\.)\s*$/
// Words before a number that say it is meant as a manual reference, so a miss is worth flagging.
const STRONG_BEFORE = /\b(?:haynes|procedures?|sections?|see|chapters?|ch\.|mr\s?\d{3}|manual|elsa(?:win)?|wis|repair group|rg)\s*[:#]?\s*$/i

const NUM_LIST = String.raw`\d{1,3}[a-z]?(?:\s*(?:-|–|to|,|and|&)\s*\d{1,3}[a-z]?)*`
const QUALIFIER = new RegExp(String.raw`^\s*,?\s*\(?\s*(steps?|paras?|paragraphs?)\s+(${NUM_LIST})`, 'i')
const ITEMS_IN_TEXT = new RegExp(String.raw`\bitems?\s+(${NUM_LIST})`, 'gi')

const PATTERNS = [
  // Mercedes WIS document number: AR42.10-P-0010A, AP40.10-P-4050Z, AR42.10-P-0100-01A
  { kind: 'wis', re: /\b([A-Z]{2}\d{2}\.\d{2}-[A-Z]-\d{4}(?:-\d{2})?[A-Z]{0,3})\b/g },
  // Chapter 11, Section 18 / Haynes ch.11 section 18 / Chapter 4C, Section 2
  { kind: 'chapterSection', re: /\b(?:chapter|ch\.?)\s*(\d{1,2}[a-d]?)\s*,?\s*(?:section|sect\.?)\s*(\d{1,2})\b/gi },
  // Haynes page form: 4A-6, section 7 / 4A•6 §7 / 4A-6/7 section 7 / 4A•6-7 §7
  { kind: 'pageSection', re: /(?<![\w•-])(\d{1,2}[a-d]?)\s*[-•]\s*\d{1,2}(?:\s*[-/]\s*\d{1,2})?\s*,?\s*(?:section|§)\s*(\d{1,2})\b/gi },
  // Haynes section.paragraph: §13.7 / §13.7–13.8 / §6.9–6.10 (same chapter as the context)
  { kind: 'sectionPara', re: /§\s*(\d{1,2})\.(\d{1,2})(?:\s*[-–]\s*(?:(\d{1,2})\.)?(\d{1,2}))?/g },
  // Parts catalogue diagram: 47/060, IPC 47/060, Group 54/663
  { kind: 'ipc', re: /\b(?:(ipc|group)\s+)?(\d{2})\/(\d{3})\b/gi },
  // Dotted section: 97.28, 4A.07, MR307 3.07
  { kind: 'dotted', re: /(?<![\w.,/–-])(\d{1,2}[a-d]?)\.(\d{2})(?!\w|\.\d|,\d|\s*(?:[-–…▸→]|\.\.\.)\s*\d+\.\d)/gi },
  // Section 7 on its own (same chapter as the context)
  { kind: 'section', re: /(?:\b(?:section|sect\.)\s*|§\s*)(\d{1,2})\b/gi },
  // steps 10-12 on their own (this procedure)
  { kind: 'selfSteps', re: new RegExp(String.raw`\bsteps?\s+(${NUM_LIST})`, 'gi') },
]

// "26-31" -> [26..31]; "6, 26" -> [6, 26]; "2 to 4" -> [2, 3, 4]. Capped so a typo can't explode.
export function parseNumList(text) {
  const out = []
  const parts = String(text || '').split(/\s*(?:,|and|&)\s*/i)
  for (const part of parts) {
    const m = part.match(/^(\d{1,3})[a-z]?\s*(?:(?:-|–|to)\s*(\d{1,3})[a-z]?)?$/i)
    if (!m) continue
    const a = Number(m[1])
    const b = m[2] != null ? Number(m[2]) : a
    if (b < a || b - a > 200) { out.push(a); continue }
    for (let n = a; n <= b; n++) out.push(n)
  }
  return [...new Set(out)]
}

// Normalised section key so "00.01", "0.1" and title "00.01 Engine number" meet: "0.1"; "4A.07" -> "4A.7".
export function sectionKey(chapter, section) {
  const ch = String(chapter).toUpperCase().replace(/^0+(?=\d)/, '')
  return `${ch}.${Number(section)}`
}

function insideParens(text, index) {
  const before = text.slice(0, index)
  return before.lastIndexOf('(') > before.lastIndexOf(')')
}

// Raw references in a text, in order and not overlapping. Each has start/end (the span to turn
// into a link) and ref: { type: 'section', key, chapter, section, focus?, strong }
// | { type: 'selfSteps', focus } | { type: 'ipc', group, sub, items, strong }.
// ctx.chapter is used for "Section 7" with no chapter.
export function findRefs(text, ctx = {}) {
  const s = String(text || '')
  if (!s) return []
  const found = []
  const taken = []
  const overlaps = (a, b) => taken.some(([x, y]) => a < y && b > x)

  for (const { kind, re } of PATTERNS) {
    re.lastIndex = 0
    let m
    while ((m = re.exec(s))) {
      let start = m.index
      let end = m.index + m[0].length
      if (overlaps(start, end)) continue
      const before = s.slice(0, start)
      const after = s.slice(end)
      let ref

      if (kind === 'wis') {
        ref = { type: 'wis', doc: m[1].toUpperCase() }
      } else if (kind === 'ipc') {
        ref = { type: 'ipc', group: m[2], sub: m[3], items: [], strong: Boolean(m[1]) }
      } else if (kind === 'selfSteps') {
        ref = { type: 'selfSteps', focus: { kind: 'step', list: parseNumList(m[1]) } }
      } else {
        let chapter
        let section
        let paraFocus = null
        if (kind === 'chapterSection' || kind === 'pageSection') { chapter = m[1]; section = m[2] }
        else if (kind === 'sectionPara') {
          if (!ctx.chapter) continue
          chapter = ctx.chapter; section = m[1]
          const last = m[4] != null && (m[3] == null || m[3] === m[1]) ? Number(m[4]) : Number(m[2])
          paraFocus = { kind: 'para', list: parseNumList(`${m[2]}-${Math.max(last, Number(m[2]))}`) }
        }
        else if (kind === 'dotted') {
          if (UNIT_AFTER.test(after) || DATE_BEFORE.test(before) || RANGE_BEFORE.test(before)) continue
          chapter = m[1]; section = m[2]
        } else {
          if (!ctx.chapter) continue
          chapter = ctx.chapter; section = m[1]
        }
        const strong = kind !== 'dotted' || STRONG_BEFORE.test(before) || insideParens(s, start)
        ref = { type: 'section', chapter: String(chapter).toUpperCase(), section: Number(section), key: sectionKey(chapter, section), strong }
        const q = paraFocus ? null : after.match(QUALIFIER)
        if (paraFocus) ref.focus = paraFocus
        if (q) {
          ref.focus = { kind: /^step/i.test(q[1]) ? 'step' : 'para', list: parseNumList(q[2]) }
          ref.strong = true
          end += q[0].length
        }
      }
      if (!ref.focus?.list?.length) delete ref.focus
      if (ref.type === 'selfSteps' && !ref.focus) continue
      taken.push([start, end])
      found.push({ start, end, text: s.slice(start, end), ref })
    }
  }

  // Item numbers anywhere in the text belong to the diagram when exactly one diagram is named.
  const ipcRefs = found.filter(f => f.ref.type === 'ipc')
  if (ipcRefs.length === 1) {
    const items = []
    ITEMS_IN_TEXT.lastIndex = 0
    let m
    while ((m = ITEMS_IN_TEXT.exec(s))) items.push(...parseNumList(m[1]))
    ipcRefs[0].ref.items = [...new Set(items)]
  }
  return found.sort((a, b) => a.start - b.start)
}

// Lookup tables for one car: section key -> procedure, "47/060" -> diagram.
export function buildRefIndex(procedures = [], diagrams = []) {
  const sections = new Map()
  for (const p of procedures) {
    // Other Renault books ("MRJB 21.12 ...") are not chapters on the Procedures page but can still be linked.
    const section = chapterOf(p).section || p.title?.match(/^MR\s?[A-Z0-9]+\s+(\d+[A-Z]?\.\d+)\s/i)?.[1]
    if (!section) continue
    const [ch, sec] = section.split('.')
    const key = sectionKey(ch, sec)
    if (!sections.has(key)) sections.set(key, { id: p.id, title: p.title })
  }
  const ipc = new Map()
  for (const d of diagrams) {
    const key = `${d.catalog_group}/${d.subgroup}`
    if (!ipc.has(key)) ipc.set(key, { id: d.id, title: d.diagram_title || '' })
  }
  // WIS pages by their document number, from external_key ".../wis/AR42.10-P-0080AM".
  const wis = new Map()
  for (const p of procedures) {
    const doc = String(p.external_key || '').match(/\/wis\/([^/]+)$/)?.[1]
    if (doc && !wis.has(doc.toUpperCase())) wis.set(doc.toUpperCase(), { id: p.id, title: p.title })
  }
  return { sections, ipc, wis }
}

// Splits text into plain strings and resolved references for display.
// Segment: string | { text, link } | { text, missing }.
// link: { to: 'procedure', id, title, focus?, self } | { to: 'ipc', group, sub, items, title }.
// ctx: { chapter, procedureId, isSource }. With no index yet, everything stays plain.
export function segmentText(text, index, ctx = {}) {
  const s = String(text ?? '')
  if (!s || !index) return s ? [s] : []
  const out = []
  let pos = 0
  for (const f of findRefs(s, ctx)) {
    let seg = null
    const { ref } = f
    if (ref.type === 'section') {
      const hit = index.sections.get(ref.key)
      if (hit) {
        const self = hit.id === ctx.procedureId
        // A source line pointing at its own procedure ("4A•6 §7 para 1" inside 4A.07) is not worth a link.
        if (!(self && (ctx.isSource || !ref.focus))) seg = { text: f.text, link: { to: 'procedure', id: hit.id, title: hit.title, focus: ref.focus, self } }
      } else if (ref.strong) {
        const label = `${ref.chapter}.${String(ref.section).padStart(2, '0')}`
        seg = { text: f.text, missing: `No procedure ${label} on this car` }
      }
    } else if (ref.type === 'wis') {
      // WIS also names pages for other models; those aren't loaded, so they stay plain text.
      const hit = index.wis?.get(ref.doc)
      if (hit && hit.id !== ctx.procedureId) seg = { text: f.text, link: { to: 'procedure', id: hit.id, title: hit.title, self: false } }
    } else if (ref.type === 'selfSteps') {
      if (ctx.procedureId && !ctx.isSource) seg = { text: f.text, link: { to: 'procedure', id: ctx.procedureId, focus: ref.focus, self: true } }
    } else if (ref.type === 'ipc') {
      const hit = index.ipc.get(`${ref.group}/${ref.sub}`)
      if (hit) seg = { text: f.text, link: { to: 'ipc', group: ref.group, sub: ref.sub, items: ref.items, title: hit.title } }
      else if (ref.strong) seg = { text: f.text, missing: `No parts diagram ${ref.group}/${ref.sub} in this car's catalogue` }
    }
    if (!seg) continue
    if (f.start > pos) out.push(s.slice(pos, f.start))
    out.push(seg)
    pos = f.end
  }
  if (pos < s.length) out.push(s.slice(pos))
  return out
}

// The chapter a "Section 7" with no chapter belongs to: from the step's own source line,
// else the chapter most of the procedure's step sources name, else the procedure's own chapter.
export function chapterFromText(text) {
  const refs = findRefs(text).filter(f => f.ref.type === 'section')
  return refs.length ? refs[0].ref.chapter : null
}

// Only Haynes books number sections within a chapter; in Renault and VW books "section 29" means
// something else (a Renault group), so those get no chapter and bare "Section N" stays plain.
export function procedureChapter(proc, steps = []) {
  const own = chapterOf(proc)
  if (own.chapter) return own.manual === 'Haynes' ? own.chapter : null
  const counts = new Map()
  for (const st of steps) {
    const short = String(st.source_ref || '').match(/^H(\d{1,2}[A-D]?)$/i)?.[1]
    const ch = short ? short.toUpperCase() : chapterFromText(`${st.source_ref || ''} ${st.source_detail || st.source_detail_snapshot || ''}`)
    if (ch) counts.set(ch, (counts.get(ch) || 0) + 1)
  }
  let best = null
  for (const [ch, n] of counts) if (!best || n > best[1]) best = [ch, n]
  return best ? best[0] : null
}

// Focus <-> the short string kept in the view key: "s:26-31" or "p:2,4".
export function encodeFocus(focus) {
  if (!focus?.list?.length) return ''
  const list = [...focus.list].sort((a, b) => a - b)
  const parts = []
  for (let i = 0; i < list.length; i++) {
    let j = i
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++
    parts.push(j > i ? `${list[i]}-${list[j]}` : `${list[i]}`)
    i = j
  }
  return `${focus.kind === 'para' ? 'p' : 's'}:${parts.join(',')}`
}

export function decodeFocus(text) {
  const m = String(text || '').match(/^([sp]):(.+)$/)
  if (!m) return null
  const list = parseNumList(m[2])
  return list.length ? { kind: m[1] === 'p' ? 'para' : 'step', list } : null
}

// Procedures sub-view key: "p:<id>" or "p:<id>|s:26-31".
export function procedureViewKey(id, focus) {
  const f = encodeFocus(focus)
  return f ? `p:${id}|${f}` : `p:${id}`
}

export function parseProcedureViewKey(view) {
  if (!String(view || '').startsWith('p:')) return { id: null, focus: null }
  const [id, f] = view.slice(2).split('|')
  return { id, focus: decodeFocus(f) }
}

// Haynes paragraph numbers a step covers, from its source line ("4A•6 §7 para 22", "paras 2-3").
export function stepParas(sourceDetail) {
  const m = String(sourceDetail || '').match(new RegExp(String.raw`\bparas?\s+(${NUM_LIST})`, 'i'))
  return m ? parseNumList(m[1]) : []
}

// Step numbers to highlight for a focus. Paras are matched through each step's source line.
export function focusStepNumbers(focus, steps = []) {
  if (!focus?.list?.length) return []
  if (focus.kind === 'step') {
    const have = new Set(steps.map(s => s.step_no))
    return focus.list.filter(n => have.has(n))
  }
  const want = new Set(focus.list)
  return steps.filter(s => stepParas(s.source_detail ?? s.source_detail_snapshot).some(p => want.has(p))).map(s => s.step_no)
}

export function describeFocus(focus) {
  if (!focus?.list?.length) return ''
  const f = encodeFocus(focus).slice(2).replace(/-/g, '–').replace(/,/g, ', ')
  const many = focus.list.length > 1
  return `${focus.kind === 'para' ? (many ? 'Haynes paras' : 'Haynes para') : (many ? 'steps' : 'step')} ${f}`
}

// Every reference that matched nothing, for the "check these" note on a procedure.
export function missingRefs(texts, index, ctxFor = () => ({})) {
  if (!index) return []
  const out = new Set()
  texts.forEach((t, i) => {
    for (const seg of segmentText(t, index, ctxFor(i))) if (typeof seg === 'object' && seg.missing) out.add(seg.text.trim())
  })
  return [...out]
}
