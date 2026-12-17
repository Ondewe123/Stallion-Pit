// Browser side of odometer photos: read the photo's own time and position, shrink it,
// upload it to the private fuel-photos bucket, record it, ask the server to read the
// odometer, then run the 5-minute matching against Fin payments.
import exifr from 'exifr'
import { supabase } from './supabase'
import { exifTimeToIso, choosePhotoTime, cleanPosition } from './calc/fuelPhotoMeta'

const BUCKET = 'fuel-photos'
const MAX_SIDE = 1600

async function readMeta(file) {
  let exifIso = null, pos = { latitude: null, longitude: null }
  try {
    const raw = await exifr.parse(file, { pick: ['DateTimeOriginal', 'OffsetTimeOriginal', 'CreateDate'], reviveValues: false })
    exifIso = exifTimeToIso(raw?.DateTimeOriginal || raw?.CreateDate, raw?.OffsetTimeOriginal)
  } catch { /* no EXIF */ }
  try {
    const gps = await exifr.gps(file)
    pos = cleanPosition(gps?.latitude, gps?.longitude)
  } catch { /* no GPS */ }
  return { ...choosePhotoTime({ exifIso, fileModifiedMs: file.lastModified, nowMs: Date.now() }), ...pos }
}

async function sha256(file) {
  const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}

// Shrink to MAX_SIDE px JPEG (EXIF is read before this, so losing it here is fine).
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale)
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height)
    bmp.close?.()
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.85))
    return blob || file
  } catch {
    return file
  }
}

// Upload one photo for a car. Returns { status: 'added'|'duplicate'|'error', message }.
export async function addFuelPhoto(file, vehicleId) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { status: 'error', message: 'Not signed in' }
  const [meta, hash] = await Promise.all([readMeta(file), sha256(file)])
  const { data: dup } = await supabase.from('fuel_photos').select('id').eq('content_hash', hash).maybeSingle()
  if (dup) return { status: 'duplicate', message: `${file.name}: already uploaded` }

  const id = crypto.randomUUID()
  const path = `${user.id}/${id}.jpg`
  const up = await supabase.storage.from(BUCKET).upload(path, await shrink(file), { contentType: 'image/jpeg' })
  if (up.error) return { status: 'error', message: `${file.name}: ${up.error.message}` }
  const ins = await supabase.from('fuel_photos').insert([{ id, vehicle_id: vehicleId, storage_path: path, content_hash: hash, ...meta }])
  if (ins.error) {
    await supabase.storage.from(BUCKET).remove([path])
    return { status: ins.error.code === '23505' ? 'duplicate' : 'error', message: `${file.name}: ${ins.error.message}` }
  }
  const read = await supabase.functions.invoke('read-odometer', { body: { photo_id: id } })
  if (read.error) return { status: 'added', message: `${file.name}: uploaded, but the odometer could not be read` }
  return { status: 'added', message: null }
}

export async function matchFuelPhotos() {
  const { data, error } = await supabase.rpc('match_fuel_photos')
  return error ? { logged: 0, error: error.message } : { logged: data || 0, error: null }
}

export async function listFuelPhotos(vehicleId) {
  const { data, error } = await supabase.from('fuel_photos').select('*')
    .eq('vehicle_id', vehicleId).is('fuel_log_id', null).order('taken_at', { ascending: false })
  return error ? [] : (data || [])
}

export async function photoUrl(path) {
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600)
  return data?.signedUrl || null
}

// Type or correct a reading (and optionally the time), then let matching run again.
export async function fixFuelPhoto(id, { odometer_km, taken_at }) {
  const patch = { odometer_km, read_status: 'typed', status: 'new', status_note: null }
  if (taken_at) { patch.taken_at = taken_at; patch.time_source = 'manual' }
  const { error } = await supabase.from('fuel_photos').update(patch).eq('id', id)
  return error ? error.message : null
}

export async function logPhotoWithPayment(photoId, transactionId) {
  const { error } = await supabase.rpc('log_fuel_photo', { p_photo: photoId, p_transaction: transactionId })
  return error ? error.message : null
}

export async function deleteFuelPhoto(photo) {
  const { error } = await supabase.from('fuel_photos').delete().eq('id', photo.id)
  if (!error) await supabase.storage.from(BUCKET).remove([photo.storage_path])
  return error ? error.message : null
}
