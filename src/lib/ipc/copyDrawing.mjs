// Copy one parts-catalogue drawing from catcar into the owner's private storage and point the
// diagram (and its parts rows) at the copy. Pure apart from the injected client and fetch.
export const DRAWING_BUCKET = 'manual-pages'
const ALLOWED_HOSTS = new Set(['ci.catcar.info'])
const MAX_BYTES = 5 * 1024 * 1024

export function drawingSourceUrl(imageUrl) {
  let u
  try { u = new URL(imageUrl) } catch { return null }
  if (!ALLOWED_HOSTS.has(u.hostname)) return null
  u.protocol = 'https:'
  return u.toString()
}

export function drawingStoragePath(userId, catalogId, sourceUrl) {
  const u = new URL(sourceUrl)
  const parts = u.pathname.split('/').filter(Boolean)
  const file = parts.pop()
  const folder = parts.join('_')
  if (!/^[\w.-]+$/.test(file) || !/^[\w.-]*$/.test(folder)) throw new Error('Unexpected drawing file name')
  return `${userId}/ipc/${catalogId}/${folder}/${file}`
}

export async function copyDrawing(diagramId, { supabaseClient, userId, fetchImpl = fetch }) {
  const { data: d, error } = await supabaseClient
    .from('ipc_diagrams').select('id, catalog_id, image_url').eq('id', diagramId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!d) return { id: diagramId, status: 'not_found' }
  if (typeof d.image_url === 'string' && d.image_url.startsWith('storage:')) return { id: diagramId, status: 'already' }
  const src = drawingSourceUrl(d.image_url)
  if (!src) return { id: diagramId, status: 'skipped' }

  const res = await fetchImpl(src, { headers: { accept: 'image/*' } })
  if (!res.ok) return { id: diagramId, status: 'fetch_failed', http: res.status }
  const type = res.headers.get('content-type') || ''
  if (!type.startsWith('image/')) return { id: diagramId, status: 'not_image', type }
  const buf = new Uint8Array(await res.arrayBuffer())
  if (buf.byteLength === 0 || buf.byteLength > MAX_BYTES) return { id: diagramId, status: 'bad_size', bytes: buf.byteLength }

  const path = drawingStoragePath(userId, d.catalog_id, src)
  const up = await supabaseClient.storage.from(DRAWING_BUCKET).upload(path, buf, { contentType: type, upsert: true })
  if (up.error) return { id: diagramId, status: 'upload_failed', message: up.error.message }

  const stored = `storage:${path}`
  const u1 = await supabaseClient.from('ipc_diagrams').update({ image_url: stored }).eq('id', d.id)
  if (u1.error) return { id: diagramId, status: 'update_failed', message: u1.error.message }
  const u2 = await supabaseClient.from('ipc_parts').update({ diagram_image_url: stored }).eq('diagram_id', d.id)
  if (u2.error) return { id: diagramId, status: 'parts_update_failed', message: u2.error.message }
  return { id: diagramId, status: 'copied', bytes: buf.byteLength }
}
