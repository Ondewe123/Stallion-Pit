// Pure helpers for odometer photos: turning raw EXIF values into a timestamp and
// position, and choosing which time to trust. No browser or Supabase deps.

// Phones in Kenya write local time with no zone; Nairobi is UTC+3 all year.
export const DEFAULT_OFFSET = '+03:00'

// 'YYYY:MM:DD HH:MM:SS' (+ optional '+03:00' offset) -> ISO string, or null.
export function exifTimeToIso(raw, offset) {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(raw || ''))
  if (!m) return null
  const off = /^[+-]\d{2}:\d{2}$/.test(String(offset || '')) ? offset : DEFAULT_OFFSET
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${off}`
  return Number.isNaN(Date.parse(iso)) ? null : new Date(iso).toISOString()
}

// Pick the photo time: EXIF when present, else the file's own time. A file time
// within 2 minutes of "now" means the photo was just taken with the camera button.
export function choosePhotoTime({ exifIso, fileModifiedMs, nowMs }) {
  if (exifIso) return { taken_at: exifIso, time_source: 'exif' }
  if (Number.isFinite(fileModifiedMs) && fileModifiedMs > 0) {
    const source = Number.isFinite(nowMs) && Math.abs(nowMs - fileModifiedMs) < 120000 ? 'camera' : 'file'
    return { taken_at: new Date(fileModifiedMs).toISOString(), time_source: source }
  }
  return { taken_at: null, time_source: null }
}

// Keep only plausible coordinates, rounded to ~10 cm.
export function cleanPosition(lat, lon) {
  const ok = (v, max) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max && v !== 0
  if (!ok(lat, 90) || !ok(lon, 180)) return { latitude: null, longitude: null }
  return { latitude: Math.round(lat * 1e6) / 1e6, longitude: Math.round(lon * 1e6) / 1e6 }
}

// Fin payments (waiting rows) that could belong to a photo the person must check:
// same car, within a day of the photo, nearest in time first.
export function paymentChoices(photo, waitingRows) {
  if (!photo?.taken_at) return []
  const t = Date.parse(photo.taken_at)
  return (waitingRows || [])
    .filter(r => r.vehicle_id === photo.vehicle_id && r.occurred_at && Math.abs(Date.parse(r.occurred_at) - t) <= 86400000)
    .sort((a, b) => Math.abs(Date.parse(a.occurred_at) - t) - Math.abs(Date.parse(b.occurred_at) - t))
}
