import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { fetchAllRows } from './supabase/fetchAllRows'
import { buildRefIndex } from './manualRefs'

// Per-car lookup of procedure section numbers and parts diagrams, so manual references in text
// can become links. Loaded once per car per visit; a failed load just leaves the text plain.
const cache = new Map()

async function loadIndex(vehicleId) {
  const [procs, cat] = await Promise.all([
    fetchAllRows(() => supabase.from('procedures').select('id, title, sources, external_key').eq('vehicle_id', vehicleId).order('title').order('id')),
    supabase.from('ipc_catalogs').select('id').eq('vehicle_id', vehicleId).maybeSingle(),
  ])
  if (procs.error) throw procs.error
  let diagrams = []
  if (cat.data?.id) {
    const res = await fetchAllRows(() => supabase.from('ipc_diagrams').select('id, catalog_group, subgroup, diagram_title')
      .eq('catalog_id', cat.data.id).order('catalog_group').order('subgroup').order('id'))
    if (!res.error) diagrams = res.data || []
  }
  return buildRefIndex(procs.data || [], diagrams)
}

export function getRefIndex(vehicleId) {
  if (!cache.has(vehicleId)) {
    const p = loadIndex(vehicleId).catch(e => { cache.delete(vehicleId); throw e })
    cache.set(vehicleId, p)
  }
  return cache.get(vehicleId)
}

export function useRefIndex(vehicleId) {
  const [state, setState] = useState({ vehicleId: null, index: null })
  useEffect(() => {
    if (!vehicleId) return undefined
    let live = true
    getRefIndex(vehicleId).then(index => { if (live) setState({ vehicleId, index }) }).catch(() => {})
    return () => { live = false }
  }, [vehicleId])
  return state.vehicleId === vehicleId ? state.index : null
}
