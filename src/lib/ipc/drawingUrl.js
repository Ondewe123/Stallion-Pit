// Parts-catalogue drawings copied into the app's private `manual-pages` bucket are stored as
// "storage:<path>" in ipc_diagrams.image_url / ipc_parts.diagram_image_url. Anything else is a
// plain web link and is used as is.
import { useEffect, useState } from 'react'
import { supabase } from '../supabase'

export const DRAWING_BUCKET = 'manual-pages'
const PREFIX = 'storage:'

export function storedDrawingPath(url) {
  return typeof url === 'string' && url.startsWith(PREFIX) ? url.slice(PREFIX.length) : null
}

const signed = new Map() // path -> { url, expires }

export async function resolveDrawingUrl(url) {
  const path = storedDrawingPath(url)
  if (!path) return url || null
  const hit = signed.get(path)
  if (hit && hit.expires > Date.now()) return hit.url
  const { data, error } = await supabase.storage.from(DRAWING_BUCKET).createSignedUrl(path, 3600)
  if (error || !data?.signedUrl) return null
  signed.set(path, { url: data.signedUrl, expires: Date.now() + 50 * 60 * 1000 })
  return data.signedUrl
}

export function useDrawingUrl(url) {
  const direct = storedDrawingPath(url) ? null : (url || null)
  const [resolved, setResolved] = useState({ key: url, src: direct })
  useEffect(() => {
    if (!storedDrawingPath(url)) return
    let cancelled = false
    resolveDrawingUrl(url).then(src => { if (!cancelled) setResolved({ key: url, src }) })
    return () => { cancelled = true }
  }, [url])
  if (direct) return direct
  return resolved.key === url ? resolved.src : null
}

export async function openDrawing(url) {
  const src = await resolveDrawingUrl(url)
  if (src) window.open(src, '_blank', 'noopener')
}
