// Search over the scanned wiring pages (Renault-style sets: page pictures + recognised text + typed pins).
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9+]+/g, ' ').trim()

/** Pages where every query word appears in the title, text or pins; with the first matching line. */
export function searchPages(pages, query) {
  const words = norm(query).split(' ').filter(Boolean)
  if (!words.length) return []
  const out = []
  for (const p of pages) {
    const pinLines = (p.pins || []).map(([pin, desc]) => `${pin} ${desc}`)
    const hay = norm([p.title, p.group, p.text, ...pinLines].join(' '))
    if (!words.every(w => hay.includes(w))) continue
    const lines = [...pinLines.map(l => `Pin ${l}`), ...String(p.text || '').split('\n')]
    const line = lines.find(l => words.every(w => norm(l).includes(w))) || lines.find(l => norm(l).includes(words[0]))
    const inTitle = words.every(w => norm(p.title).includes(w))
    out.push({ p, line: line || '', score: (inTitle ? 2 : 0) + (pinLines.some(l => words.every(w => norm(l).includes(w))) ? 1 : 0) })
  }
  return out.sort((a, b) => b.score - a.score)
}
