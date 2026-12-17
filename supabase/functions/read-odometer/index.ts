// supabase/functions/read-odometer/index.ts
// Reads the total odometer (km) from one fuel photo and saves it on the photo row.
// Called by the Fuel log after upload: POST { photo_id }. Runs as the signed-in user
// (their JWT is forwarded), so RLS limits it to their own photos and bucket folder.
// Vision provider: Gemini when GEMINI_API_KEY is set, else Anthropic.
import { createClient } from 'npm:@supabase/supabase-js@2'

const PROMPT = `This photo was taken at a fuel pump. Find the car's instrument cluster and read the TOTAL odometer in kilometres (the long counter, usually 6 digits). Ignore the trip meter (often marked "trip", with a decimal place), the clock, the speedometer scale and the pump display. If there is no odometer, or you cannot read every digit with confidence, return odometer_km null. Reply with JSON only: {"odometer_km": number|null, "confidence": "high"|"medium"|"low", "note": short string saying what you saw}.`

const SCHEMA = {
  type: 'object',
  properties: {
    odometer_km: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    note: { type: 'string' },
  },
  required: ['odometer_km', 'confidence', 'note'],
}

type Reading = { odometer_km: number | null; confidence: string; note: string }

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(s)
}

async function readWithGemini(key: string, b64: string, mime: string): Promise<Reading> {
  const model = Deno.env.get('GEMINI_ODOMETER_MODEL') ?? 'gemini-3.5-flash-lite'
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    signal: AbortSignal.timeout(60_000),
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: PROMPT }, { inline_data: { mime_type: mime, data: b64 } }] }],
      generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA, maxOutputTokens: 512 },
    }),
  })
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 300)}`)
  const body = await r.json()
  const text = body.candidates?.[0]?.content?.parts?.find((p: { text?: string }) => typeof p.text === 'string')?.text
  if (!text) throw new Error('Gemini returned no text')
  return JSON.parse(text)
}

async function readWithAnthropic(key: string, b64: string, mime: string): Promise<Reading> {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(60_000),
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: Deno.env.get('ANTHROPIC_ODOMETER_MODEL') ?? 'claude-haiku-5-5',
      max_tokens: 512,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: mime, data: b64 } },
        { type: 'text', text: PROMPT },
      ] }],
    }),
  })
  if (!r.ok) throw new Error(`Anthropic ${r.status}: ${(await r.text()).slice(0, 300)}`)
  const body = await r.json()
  const text: string = body.content?.find((b: { type: string }) => b.type === 'text')?.text ?? ''
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  return JSON.parse(json)
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const auth = req.headers.get('Authorization')
  if (!auth) return reply(401, { error: 'sign in first' })
  let photoId: string
  try { photoId = (await req.json()).photo_id } catch { return reply(400, { error: 'bad json' }) }
  if (!photoId) return reply(400, { error: 'photo_id required' })

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  })
  const { data: photo, error } = await db.from('fuel_photos').select('id, storage_path').eq('id', photoId).single()
  if (error || !photo) return reply(404, { error: 'photo not found' })

  try {
    const dl = await db.storage.from('fuel-photos').download(photo.storage_path)
    if (dl.error || !dl.data) throw new Error(dl.error?.message ?? 'download failed')
    const bytes = new Uint8Array(await dl.data.arrayBuffer())
    const mime = photo.storage_path.endsWith('.png') ? 'image/png' : 'image/jpeg'
    const gemini = Deno.env.get('GEMINI_API_KEY')
    const anthropic = Deno.env.get('ANTHROPIC_API_KEY')
    if (!gemini && !anthropic) throw new Error('no vision key configured')
    const reading = gemini ? await readWithGemini(gemini, toBase64(bytes), mime) : await readWithAnthropic(anthropic!, toBase64(bytes), mime)
    const km = typeof reading.odometer_km === 'number' && reading.odometer_km > 0 && reading.confidence !== 'low'
      ? Math.round(reading.odometer_km) : null
    const note = `${reading.confidence ?? '?'}: ${String(reading.note ?? '').slice(0, 200)}`
    await db.from('fuel_photos').update({
      odometer_km: km, read_status: km != null ? 'read' : 'unreadable', read_note: note,
      status: km != null ? 'new' : 'check', status_note: km != null ? null : 'Odometer could not be read; type it in',
    }).eq('id', photoId)
    return reply(200, { odometer_km: km, note })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    await db.from('fuel_photos').update({ read_status: 'failed', read_note: msg.slice(0, 300), status: 'check', status_note: 'Odometer reader failed; type it in' }).eq('id', photoId)
    return reply(500, { error: msg })
  }
})
