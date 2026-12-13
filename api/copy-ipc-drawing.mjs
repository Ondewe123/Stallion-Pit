// Vercel serverless function: copies up to 5 parts-catalogue drawings (catcar only) into the
// caller's private storage. Uses the caller's own token, so owner RLS applies throughout.
import { createClient } from '@supabase/supabase-js'
import { copyDrawing } from '../src/lib/ipc/copyDrawing.mjs'

const SUPABASE_URL = process.env.VITE_SUPABASE_URL
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY

function jsonResponse(body, status) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

export default async function handler(request) {
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)
  let body
  try { body = await request.json() } catch { return jsonResponse({ error: 'Invalid JSON body' }, 400) }
  const ids = Array.isArray(body?.diagram_ids) ? body.diagram_ids.filter(x => typeof x === 'string').slice(0, 5) : []
  if (ids.length === 0) return jsonResponse({ error: 'Missing "diagram_ids"' }, 400)

  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return jsonResponse({ error: 'Missing Authorization header' }, 401)
  const authClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  const { data: userData, error: userErr } = await authClient.auth.getUser(token)
  if (userErr || !userData?.user) return jsonResponse({ error: 'Not signed in' }, 401)
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  })

  const results = []
  for (const id of ids) {
    try {
      results.push(await copyDrawing(id, { supabaseClient: userClient, userId: userData.user.id }))
    } catch (err) {
      results.push({ id, status: 'error', message: err.message })
    }
  }
  return jsonResponse({ results }, 200)
}
