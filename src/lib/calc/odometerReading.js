// Date-only logs already describe a calendar day. Scan timestamps need the
// same local date as "today". Compare calendar days, not elapsed 24h periods.
const dateOnly = /^\d{4}-\d{2}-\d{2}$/
const localDate = dt => [
  dt.getFullYear(), String(dt.getMonth() + 1).padStart(2, '0'), String(dt.getDate()).padStart(2, '0'),
].join('-')
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

export function odometerReading(rows, now = new Date()) {
  let latest = null
  for (const row of rows) {
    const km = Number(row.odometer_km)
    if (!Number.isFinite(km) || km <= 0 || typeof row.date !== 'string' || !row.date) continue

    let date = row.date
    if (!dateOnly.test(date)) {
      const timestamp = new Date(date)
      if (!Number.isFinite(+timestamp)) continue
      date = localDate(timestamp)
    }
    const utc = new Date(date + 'T00:00:00Z')
    if (!Number.isFinite(+utc) || utc.toISOString().slice(0, 10) !== date) continue
    if (latest && (date < latest.date || (date === latest.date && km <= latest.km))) continue
    const daysAgo = (Date.parse(localDate(now) + 'T00:00:00Z') - +utc) / 86_400_000
    latest = { km, date, dateLabel: dateFormat.format(utc), daysAgo }
  }
  return latest
}
