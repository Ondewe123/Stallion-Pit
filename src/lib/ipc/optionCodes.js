const OPTION_CODE_RE = /\b([0-9]{3}[A-Z]?)\s*:\s*([^"|;\n\r]+|"[^"]*")/gi
const CONTEXT_WINDOW = 80

export const normalizeCode = (value) => String(value || '').trim().toUpperCase()

const cleanLabel = (value) => {
  const text = String(value || '')
    .replace(/^"|"$/g, '')
    .replace(/Not\s+for\s+options?/gi, ' ')
    .replace(/\b(?:not\s+for\s+options?|for\s+options?)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text || null
}

const optionText = (part) => [
  part?.usage,
  part?.remarks,
  part?.name,
].filter(Boolean).join(' | ')

function precedingContext(text, index) {
  return text.slice(Math.max(0, index - CONTEXT_WINDOW), index).toLowerCase()
}

function ruleTypeForContext(context) {
  if (/\b(?:not\s+for|without|except)\s+options?\b/.test(context)) return 'excluded'
  if (/\b(?:for|with)\s+options?\b/.test(context)) return 'required'
  return null
}

function mergeRule(rules, type, code, label) {
  const bucket = rules[type]
  if (bucket.some(rule => rule.code === code)) return
  bucket.push({ code, label })
}

export function parseOptionMentions(part) {
  const text = optionText(part)
  const mentions = []
  let match
  while ((match = OPTION_CODE_RE.exec(text))) {
    const code = normalizeCode(match[1])
    const label = cleanLabel(match[2])
    if (!code || !label) continue
    mentions.push({
      code,
      label,
      ruleType: ruleTypeForContext(precedingContext(text, match.index)),
    })
  }
  return mentions
}

export function parseOptionRules(part) {
  const rules = { required: [], excluded: [] }
  for (const mention of parseOptionMentions(part)) {
    if (!mention.ruleType) continue
    mergeRule(rules, mention.ruleType, mention.code, mention.label)
  }
  return rules
}

export function buildOptionCodeCandidates(parts) {
  const byCode = new Map()
  for (const part of parts || []) {
    const rules = parseOptionRules(part)
    const ruleTypesByCode = new Map()
    for (const rule of rules.required) ruleTypesByCode.set(rule.code, { label: rule.label, required: true })
    for (const rule of rules.excluded) {
      const current = ruleTypesByCode.get(rule.code) || { label: rule.label }
      ruleTypesByCode.set(rule.code, { ...current, label: current.label || rule.label, excluded: true })
    }

    for (const [code, ruleInfo] of ruleTypesByCode) {
      const current = byCode.get(code) || {
        code,
        labels: new Map(),
        count: 0,
        requiredCount: 0,
        excludedCount: 0,
      }
      current.count += 1
      if (ruleInfo.required) current.requiredCount += 1
      if (ruleInfo.excluded) current.excludedCount += 1
      current.labels.set(ruleInfo.label, (current.labels.get(ruleInfo.label) || 0) + 1)
      byCode.set(code, current)
    }
  }

  return [...byCode.values()]
    .map(option => {
      const [label] = [...option.labels.entries()].sort((a, b) => b[1] - a[1])[0] || ['']
      return {
        code: option.code,
        label,
        count: option.count,
        requiredCount: option.requiredCount,
        excludedCount: option.excludedCount,
      }
    })
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
}

// Usage expressions as captured from ILcats: every "-" became "Not for options" and every "/" became "Or".
// Evaluate an ILcats/EPC "usage" option expression against a vehicle's known codes.
const LABELLED = /"([0-9P][0-9]{2}[A-Z]?): .*?"(?=\s*(?:Or|For options|Not for options|\)|$))/g
const TOKEN = /\s*(Not for options|For options|Or|\(|\)|[0-9P][0-9]{2}(?:[A-Z](?![a-z]))?)/y


export function tokenizeUsage(text) {
  const src = String(text || '').replace(LABELLED, ' $1 ').trim()
  const tokens = []
  TOKEN.lastIndex = 0
  let pos = 0
  while (pos < src.length) {
    TOKEN.lastIndex = pos
    const m = TOKEN.exec(src)
    if (!m) { if (/^\s+$/.test(src.slice(pos))) break; return null }
    const t = m[1]
    tokens.push(t === 'Not for options' ? 'NOT' : t === 'For options' ? 'AND' : t === 'Or' ? 'OR' : t)
    pos = TOKEN.lastIndex
  }
  return tokens
}

// expr := [NOT] term ((AND|NOT) term)* ; term := atom (OR atom)* ; atom := code | ( expr )
export function parseUsage(text) {
  const tokens = tokenizeUsage(text)
  if (!tokens || !tokens.length) return null
  let i = 0
  const peek = () => tokens[i]
  function atom() {
    const t = tokens[i++]
    if (t === '(') { const e = expr(); if (tokens[i++] !== ')') throw new Error('paren'); return e }
    if (t && /^[0-9P][0-9]{2}[A-Z]?$/.test(t)) return { code: t }
    throw new Error('atom')
  }
  function term() {
    const items = [atom()]
    while (peek() === 'OR') { i++; items.push(atom()) }
    return items.length === 1 ? items[0] : { or: items }
  }
  function expr() {
    const items = []
    if (peek() === 'NOT') { i++; items.push({ not: term() }) } else items.push(term())
    while (peek() === 'AND' || peek() === 'NOT') {
      const op = tokens[i++]
      items.push(op === 'NOT' ? { not: term() } : term())
    }
    return items.length === 1 ? items[0] : { and: items }
  }
  try {
    const tree = expr()
    return i === tokens.length ? tree : null
  } catch { return null }
}

// Three-valued: true (fits), false (does not fit), null (unknown).
export function evalUsage(tree, has, absent) {
  if (!tree) return null
  if (tree.code) return has.has(tree.code) ? true : absent.has(tree.code) ? false : null
  if (tree.not) { const v = evalUsage(tree.not, has, absent); return v === null ? null : !v }
  if (tree.or) {
    const vs = tree.or.map(t => evalUsage(t, has, absent))
    return vs.includes(true) ? true : vs.every(v => v === false) ? false : null
  }
  const vs = tree.and.map(t => evalUsage(t, has, absent))
  return vs.includes(false) ? false : vs.every(v => v === true) ? true : null
}

function describe(tree, has, absent) {
  // Short reason why a tree evaluates to false, e.g. "needs 211" or "not with 580".
  if (tree.code) return `needs ${tree.code}`
  if (tree.not) {
    const inner = tree.not
    if (inner.code) return `not with ${inner.code}`
    if (inner.or) {
      const hit = inner.or.find(t => evalUsage(t, has, absent) === true)
      return hit?.code ? `not with ${hit.code}` : 'not with these options'
    }
    return 'not with these options'
  }
  if (tree.or) {
    const codes = tree.or.filter(t => t.code).map(t => t.code)
    return codes.length === tree.or.length ? `needs ${codes.join(' or ')}` : 'needs options this car lacks'
  }
  const bad = tree.and.find(t => evalUsage(t, has, absent) === false)
  return bad ? describe(bad, has, absent) : ''
}

const codeSet = (codes) => new Set((codes || []).map(normalizeCode).filter(Boolean))

// Does a parts line fit a vehicle? fit: true / false / null (unknown, e.g. a "not sure" code).
// Codes in option_codes count as fitted, codes in option_codes_absent as not fitted (fitted wins).
export function optionFit(part, vehicleOrCodes = {}) {
  const v = Array.isArray(vehicleOrCodes) ? { option_codes: vehicleOrCodes } : (vehicleOrCodes || {})
  const has = codeSet(v.option_codes)
  const absent = codeSet(v.option_codes_absent)
  for (const code of has) absent.delete(code)
  const text = part?.usage || ''
  if (!text.trim()) return { fit: null, reason: '' }
  const tree = parseUsage(text)
  if (!tree) return { fit: null, reason: '' }
  const fit = evalUsage(tree, has, absent)
  return { fit, reason: fit === false ? describe(tree, has, absent) : '' }
}

// Hide only lines that definitely do not fit; unknown and fitting lines stay.
export function filterByVehicleOptions(parts, vehicleOrCodes = {}) {
  return (parts || []).filter(part => optionFit(part, vehicleOrCodes).fit !== false)
}

// Keep every line, mark the ones that do not fit, and move them to the end (order kept within each half).
export function sortByVehicleOptions(parts, vehicleOrCodes = {}) {
  const fits = []
  const misfits = []
  for (const part of parts || []) {
    const { fit, reason } = optionFit(part, vehicleOrCodes)
    if (fit === false) misfits.push({ ...part, optionMisfit: reason || 'not for this car' })
    else fits.push(part)
  }
  return fits.concat(misfits)
}
