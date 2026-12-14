// Wiring for cars whose manuals only have scanned connector and circuit pages (Renault MR books):
// a page list, a search over each page's recognised text and typed pin tables, and a pan/zoom picture.
// No wire tracing: the scans carry no wire geometry. Data lives in the private bucket:
//   {uid}/wiring/{vehicle_id}/index.json  { kind:'pages', note, pages:[{id,group,title,src,img,w,h,note,text,pins,pinsTitle}] }
//   {uid}/wiring/{vehicle_id}/img/<page picture>
import { useEffect, useMemo, useState } from 'react'
import { clampView, zoomAt } from '../lib/wiring/model'
import { getBlob, isSaved, wiringPath } from '../lib/wiring/store'
import { Viewer } from '../components/WiringViewer'
import { useSize } from '../lib/wiring/useSize'
import { searchPages } from '../lib/wiring/pages'


function usePicture(uid, vehicleId, name) {
  const [res, setRes] = useState({ name: null })
  useEffect(() => {
    if (!name) return
    let alive = true, url = null
    getBlob(wiringPath(uid, vehicleId, `img/${name}`))
      .then(({ blob, offline }) => { if (!alive) return; url = URL.createObjectURL(blob); setRes({ name, url, offline }) })
      .catch(err => alive && setRes({ name, error: err.message || String(err) }))
    return () => { alive = false; if (url) URL.revokeObjectURL(url) }
  }, [uid, vehicleId, name])
  return res.name === name ? res : { loading: true }
}

export default function PageWiring({ index, uid, vehicleId, vehicleName, offline }) {
  const pages = useMemo(() => index.pages || [], [index])
  const store = `sp-wiring-page-${vehicleId}`
  const [id, setId] = useState(() => localStorage.getItem(store) || pages[0]?.id)
  const [query, setQuery] = useState('')
  const [view, setView] = useState({ s: 1, tx: 0, ty: 0 })
  const [saveState, setSaveState] = useState(null)
  const [savedHere, setSavedHere] = useState(false)
  const [wrapRef, size] = useSize()
  const page = pages.find(p => p.id === id) || pages[0]
  const pic = usePicture(uid, vehicleId, page?.img)
  const hits = useMemo(() => searchPages(pages, query), [pages, query])
  const groups = [...new Set(pages.map(p => p.group))]

  useEffect(() => {
    const last = pages[pages.length - 1]
    if (last) isSaved(wiringPath(uid, vehicleId, `img/${last.img}`)).then(setSavedHere)
  }, [uid, vehicleId, pages])

  const d = useMemo(() => (page && pic.url
    ? { w: page.w, h: page.h, markup: `<image href="${pic.url}" width="${page.w}" height="${page.h}" />` }
    : null), [page, pic.url])

  const fit = () => d && size.w && setView(clampView({ s: Math.min(size.w / d.w, size.h / d.h), tx: 0, ty: 0 }, d, size.w, size.h))
  // fit each new page to the stage (and when the stage first gets a size)
  const [fittedFor, setFittedFor] = useState(null)
  const fitKey = d && size.w ? `${page.id}:${size.w > 0}` : null
  if (fitKey && fitKey !== fittedFor) {
    setFittedFor(fitKey)
    setView(clampView({ s: Math.min(size.w / d.w, size.h / d.h), tx: 0, ty: 0 }, d, size.w, size.h))
  }
  const zoomBy = f => d && setView(v => clampView(zoomAt(v, f, size.w / 2, size.h / 2), d, size.w, size.h))

  const choose = pid => { setId(pid); localStorage.setItem(store, pid) }

  const saveAll = async () => {
    const files = ['index.json', ...pages.map(p => `img/${p.img}`)]
    let done = 0, failed = 0
    setSaveState({ done, total: files.length })
    const queue = [...files]
    const worker = async () => {
      while (queue.length) {
        const f = queue.shift()
        try { await getBlob(wiringPath(uid, vehicleId, f)) } catch { failed++ }
        done++; setSaveState({ done, total: files.length })
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()])
    setSaveState({ done, total: files.length, finished: true, failed })
    if (!failed) setSavedHere(true)
  }

  if (!page) return <div className="page"><div className="placeholder-card"><p>No wiring pages are loaded for this car yet.</p></div></div>

  return (
    <div className="page wr-page">
      <h2 className="sr-only">Wiring</h2>
      <div className="wr-toolbar">
        <select value={page.id} onChange={e => choose(e.target.value)} aria-label="Page">
          {groups.map(g => (
            <optgroup key={g} label={g}>
              {pages.filter(p => p.group === g).map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
            </optgroup>
          ))}
        </select>
        <form className="wr-search" onSubmit={e => { e.preventDefault(); if (hits[0]) choose(hits[0].p.id) }}>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search part, pin or function" aria-label="Search all wiring pages" />
          {query && <span className="wr-count">{hits.length}</span>}
        </form>
        <div className="wr-zoom">
          <button type="button" className="btn-secondary" onClick={() => zoomBy(1 / 1.5)} aria-label="Zoom out">−</button>
          <button type="button" className="btn-secondary" onClick={() => zoomBy(1.5)} aria-label="Zoom in">+</button>
          <button type="button" className="btn-secondary" onClick={fit}>Fit</button>
        </div>
        {(offline || pic.offline) && <span className="stamp">Offline copy</span>}
        <button type="button" className="btn-secondary wr-save" onClick={saveAll} disabled={saveState && !saveState.finished} title="Keep every wiring page on this device">
          {saveState && !saveState.finished ? `${saveState.done}/${saveState.total}…` : savedHere ? 'Offline ✓' : '⤓ Offline'}
        </button>
      </div>
      <div className="wr-body">
        <div className="wr-stage" ref={wrapRef}>
          {pic.error && <div className="form-error">Couldn’t open this page: {pic.error}</div>}
          {!d && !pic.error && <div className="wr-loading">Loading {page.title}…</div>}
          {d && size.w > 0 && <Viewer d={d} view={view} setView={setView} size={size} label={`${page.title}. Drag to move, pinch or scroll to zoom.`} />}
        </div>
        <aside className="wr-panel">
          {query.trim() ? (
            <div className="wr-results">
              <div className="wr-detail-head">{hits.length ? `${hits.length} page${hits.length === 1 ? '' : 's'} with “${query}”` : `No page mentions “${query}”`}</div>
              <ol>
                {hits.slice(0, 60).map(h => (
                  <li key={h.p.id}><button type="button" className={h.p.id === page.id ? 'wr-result on' : 'wr-result'} onClick={() => choose(h.p.id)}>
                    <b>{h.p.title}</b><span className="wr-muted">{h.line ? `“${h.line.slice(0, 90)}”` : h.p.group}</span>
                  </button></li>
                ))}
              </ol>
              <p className="wr-note">Matches come from text recognition on scanned pages: check the picture.</p>
            </div>
          ) : (
            <div className="wr-detail">
              <div className="wr-detail-head">{page.title}</div>
              <div className="wr-row"><span className="wr-k">Source</span><span>{page.src}</span></div>
              <div className="wr-row"><span className="wr-k">Section</span><span>{page.group}</span></div>
              {page.note && <p className="wr-note"><b>{page.note}</b></p>}
              {page.pins?.length > 0 && (
                <table className="wr-pins">
                  <caption>{page.pinsTitle || 'Pins'}</caption>
                  <thead><tr><th>Pin</th><th>Goes to / does</th></tr></thead>
                  <tbody>{page.pins.map(([pin, desc]) => <tr key={pin}><td>{pin}</td><td>{desc}</td></tr>)}</tbody>
                </table>
              )}
              <p className="wr-note">{vehicleName}: {index.note}</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
