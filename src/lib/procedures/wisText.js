// Display helpers for Mercedes WIS pages. WIS text arrives with its own line breaks, and its
// tables (torques, test values, fault codes) as one line per row with cells joined by " | ".
// Pure functions only.

// Splits WIS text into blocks: { type: 'line', text } or { type: 'table', rows: [[cell, ...]] }.
// Two or more lines in a row that hold " | " become one table; a single such line stays a table
// too, so its cells line up instead of running together.
export function wisBlocks(text) {
  const lines = String(text ?? '').split(/\r?\n/)
  const blocks = []
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '')
    if (!line.trim()) continue
    if (line.includes(' | ')) {
      const cells = line.split(' | ').map(c => c.trim())
      const last = blocks[blocks.length - 1]
      if (last?.type === 'table') last.rows.push(cells); else blocks.push({ type: 'table', rows: [cells] })
    } else {
      blocks.push({ type: 'line', text: line.trim() })
    }
  }
  return blocks
}

const squash = s => String(s ?? '').replace(/\s+/g, ' ').trim()

// The import copied some steps' whole text into their warning box as well. Such a warning
// adds nothing, so it isn't shown (the data is left as it is).
export function isDuplicateCaution(caution, text) {
  const c = squash(caution)
  return Boolean(c) && c === squash(text)
}

// WIS names its pictures by code. Turn the code into something a reader understands:
// "000589750300" (a Mercedes tool number) -> "Tool 000 589 75 03 00";
// "p4210026606" / "p-codes" -> "WIS drawing". Anything that is already words is kept.
export function wisCaption(caption, { jobDrawing = false } = {}) {
  const c = String(caption ?? '').trim()
  if (!c) return jobDrawing ? 'Job drawing' : ''
  const tool = c.match(/^(\d{3})(\d{3})(\d{2})(\d{2})(\d{2})$/)
  if (tool) return `Tool ${tool.slice(1).join(' ')}`
  if (/^[a-z]{0,2}\d{6,}[a-z0-9]*$/i.test(c)) return jobDrawing ? 'Job drawing (item numbers in the steps refer to it)' : 'WIS drawing'
  return c
}

// Is this a WIS-imported procedure?
export const isWisProcedure = proc => /\/wis\//i.test(String(proc?.external_key || ''))

// The job's main drawing: WIS repair pages put one exploded drawing on the first step and the
// steps refer to its item numbers. Returns { path, caption } or null.
export function jobDrawing(proc) {
  if (!isWisProcedure(proc)) return null
  const steps = [...(proc?.procedure_steps || [])].sort((a, b) => a.step_no - b.step_no)
  const first = steps.find(s => s.image_path)
  if (!first || first !== steps[0]) return null
  return { path: first.image_path, caption: first.image_caption, stepNo: first.step_no }
}
