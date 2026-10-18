// Local-calendar date helpers. Never use `new Date().toISOString().split('T')[0]` for "today":
// that is the UTC day, which in Nairobi (UTC+3) is still yesterday between 00:00 and 03:00.

const pad = (n) => String(n).padStart(2, '0')

// 'YYYY-MM-DD' for the local calendar day of `d`
export const toLocalDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

// today's local date — call it when a form opens, never at module load
export const localToday = () => toLocalDateStr(new Date())

// local date `months` months before `from`
export const localMonthsAgo = (months, from = new Date()) => {
  const d = new Date(from)
  d.setMonth(d.getMonth() - months)
  return toLocalDateStr(d)
}
