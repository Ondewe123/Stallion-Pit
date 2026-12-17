import { mergeServerAndQueue } from './tickQueue'

const scanner = 'obd scanner'
const scannerAliases = new Set(['obd scanner', 'obd ii scanner', 'obd ii scan tool', 'obd2 scanner', 'obd 2 scanner', 'thinkdiag', 'thinkdiag bluetooth scanner', 'obd scan tool', 'diagnostic scan tool', 'vehicle diagnostic scanner'])
const accessLabels = new Map([
  ['front left wheel off', 'Front-left wheel off'],
  ['front right wheel off', 'Front-right wheel off'],
  ['rear left wheel off', 'Rear-left wheel off'],
  ['rear right wheel off', 'Rear-right wheel off'],
])
const key = value => typeof value === 'string' ? value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() : ''
const toolKey = value => scannerAliases.has(key(value)) ? scanner : key(value)
const label = k => k === scanner ? 'OBD scanner' : accessLabels.get(k) || k.charAt(0).toUpperCase() + k.slice(1)
const openRun = new Set(['planned', 'in_progress'])
const openParent = new Set(['Open', 'In Progress'])
const dateOrder = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value : '9999-12-31'

const stepText = s => s.step_text_snapshot || s.text || ''
function setupForStep(s) {
  const text = stepText(s)
  // Exact directions only. A wheel sensor, a conditional step or a note about a tool
  // is not the same thing as explicitly requiring shared access or a scanner.
  const wheel = /^\s*(?:remove|take off) (?:the )?(?:(front|rear)[ -](left|right)|(left|right)[ -](front|rear)) (?:road )?wheel\s*(?:[.!]|$)/i.exec(text)
  const obd = /^\s*(?:connect|use|attach|plug in|record|read|save|capture)\b[^.!?\n]{0,85}\b(?:obd(?:[ -]?(?:ii|2))?(?:[- ](?:scanner|scan tool|live data))?|thinkdiag|diagnostic scan tool)\b/i.test(text)
  const access = wheel ? [`${(wheel[1] || wheel[4]).toLowerCase()} ${(wheel[2] || wheel[3]).toLowerCase()} wheel off`] : []
  return { tools:obd ? [scanner] : [], access }
}

export function planSetup(tools = [], steps = []) {
  const toolSet = new Set()
  const accessSet = new Set()
  for (const value of tools || []) {
    const k = toolKey(value)
    const explicit = k.replace(/^(?:setup|access) /, '')
    if (accessLabels.has(explicit)) accessSet.add(explicit)
    else if (k && !/^(setup|access) /.test(k)) toolSet.add(k)
  }
  for (const step of steps || []) {
    const s = setupForStep(step)
    s.access.forEach(a=>accessSet.add(a)); s.tools.forEach(t=>toolSet.add(t))
  }
  return {tools:[...toolSet], access:[...accessSet]}
}

export function runCandidate(run, queue = []) {
  const vehicle = run?.vehicle_id
  const procedure = run?.procedures
  if (!run?.id || !vehicle || !openRun.has(run.status) || procedure?.vehicle_id !== vehicle || !procedure.title) return null
  if (run.work_order_id && (run.work_orders?.vehicle_id !== vehicle || !openParent.has(run.work_orders.status))) return null
  if (run.snag_id && (run.snags?.vehicle_id !== vehicle || !openParent.has(run.snags.status))) return null
  if (queue.some(x=>x.kind === 'finish')) return null
  const steps = mergeServerAndQueue(run.procedure_run_steps || [],queue).filter(s=>!s.done_at && !s.skipped && Number.isInteger(s.step_no) && s.step_no > 0)
  if (!steps.length) return null
  return {
    id:run.id, vehicle, procedureId:run.procedure_id, status:run.status, title:procedure.title,
    due:run.work_orders?.target_date || null, snag:run.snags?.title || null,
    stepNumber:steps[0].step_no,
    matchSteps:steps.map(s=>({stepNumber:s.step_no,...setupForStep(s)})),
    ...planSetup(procedure.tools,steps),
  }
}

export function sharedSetup(active, tasks, mode = 'same-vehicle') {
  if (!active?.vehicle) return []
  const seen = new Set()
  const activeSetup = planSetup(active.tools, [])
  const activeAccess = (active.access || []).map(key)
  return tasks.flatMap(task=>{
    if (!task?.id || task.id === active.id || (active.procedureId && task.procedureId === active.procedureId && !active.id)
      || seen.has(task.id) || !openRun.has(task.status) || !task.vehicle) return []
    const same = task.vehicle === active.vehicle
    if (mode !== 'scanner' && !same) return []
    const tools = mode === 'scanner' ? task.tools.includes(scanner) ? [scanner] : [] : task.tools.filter(t=>activeSetup.tools.includes(t))
    const access = mode === 'scanner' ? [] : task.access.filter(a=>activeAccess.includes(a))
    if (!tools.length && !access.length) return []
    seen.add(task.id)
    const match = task.matchSteps?.find(s=>s.tools.some(t=>tools.includes(t)) || s.access.some(a=>access.includes(a)))
    return [{...task, reasons:[...new Set([...tools,...access].map(label))], stepNumber:match?.stepNumber || task.stepNumber}]
  }).sort((a,b)=>dateOrder(a.due).localeCompare(dateOrder(b.due)) || Number(b.vehicle===active.vehicle)-Number(a.vehicle===active.vehicle) || a.id.localeCompare(b.id))
}
