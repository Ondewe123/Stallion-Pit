// Loads the private wiring-map files from the `manual-pages` bucket and keeps a copy on the
// device (Cache Storage), so a diagram opened once still works in the garage with no signal.
//   {user_id}/wiring/{vehicle_id}/index.json
//   {user_id}/wiring/{vehicle_id}/d52.json.gz, locations.json.gz, img/N97-10702.png
import { supabase } from '../supabase'

const CACHE = 'stallion-wiring-v1'
const BUCKET = 'manual-pages'

export const wiringPath = (uid, vehicleId, name) => `${uid}/wiring/${vehicleId}/${name}`
const cacheKey = path => `/__wiring-cache/${path}`

async function openCache() {
  try { return typeof caches !== 'undefined' ? await caches.open(CACHE) : null } catch { return null }
}

/** Blob for a bucket path: network first, the device copy when offline. Returns { blob, offline }. */
export async function getBlob(path) {
  const cache = await openCache()
  try {
    const { data, error } = await supabase.storage.from(BUCKET).download(path)
    if (error) throw error
    if (cache) { try { await cache.put(cacheKey(path), new Response(data)) } catch { /* quota: still show it */ } }
    return { blob: data, offline: false }
  } catch (err) {
    const hit = cache ? await cache.match(cacheKey(path)) : null
    if (hit) return { blob: await hit.blob(), offline: true }
    throw err
  }
}

export async function isSaved(path) {
  const cache = await openCache()
  return !!(cache && await cache.match(cacheKey(path)))
}

async function gunzipText(blob) {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
  if (head[0] !== 0x1f || head[1] !== 0x8b) return blob.text()   // already plain (or decoded by the network)
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser is too old to open the diagrams (no gzip support).')
  return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

export async function getJson(path) {
  const { blob, offline } = await getBlob(path)
  return { data: JSON.parse(await gunzipText(blob)), offline }
}

export const isMissing = err => /not.?found|404|Object not found/i.test(String(err?.message || err?.error || err?.statusCode || err))

/** Fetch every file of the car's wiring set so all of it works offline. onProgress(done, total). */
export async function saveAllOffline(uid, vehicleId, index, onProgress) {
  const files = [
    'index.json',
    ...index.diagrams.map(d => d.file),
    ...(index.locations ? [index.locations] : []),
    ...(index.images || []).map(i => `img/${i}`),
  ]
  let done = 0, failed = 0
  const queue = [...files]
  const worker = async () => {
    while (queue.length) {
      const f = queue.shift()
      try { await getBlob(wiringPath(uid, vehicleId, f)) } catch { failed++ }
      done++; onProgress?.(done, files.length)
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  return { total: files.length, failed }
}
