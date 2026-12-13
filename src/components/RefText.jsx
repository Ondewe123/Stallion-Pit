import { segmentText } from '../lib/manualRefs'
import { useRefNavigate } from '../lib/useRefNavigate'
import '../styles/refs.css'

function linkTitle(link) {
  if (link.to === 'ipc') return `Parts diagram ${link.group}/${link.sub}${link.title ? ` ${link.title}` : ''}${link.items?.length ? `, items ${link.items.join(', ')}` : ''}`
  return link.self ? 'Jump to these steps' : `Open ${link.title || 'procedure'}`
}

// Text with its manual and parts references turned into links. Without an index (still
// loading, offline) the text shows exactly as written.
export default function RefText({ text, index, ctx, from, selfRun = false, as: Tag = 'span', className }) {
  const go = useRefNavigate(from)
  const segs = segmentText(text, index, ctx)
  if (!segs.some(s => typeof s === 'object')) return <Tag className={className}>{text}</Tag>
  return (
    <Tag className={className}>
      {segs.map((s, i) => {
        if (typeof s === 'string') return s
        if (s.missing) return <span key={i} className="ref-miss" title={s.missing}>{s.text}<span className="sr-only"> ({s.missing})</span></span>
        return (
          <button key={i} type="button" className={`ref-link${s.link.to === 'ipc' ? ' ref-link-ipc' : ''}`} title={linkTitle(s.link)}
            onClick={e => { e.stopPropagation(); go(s.link, { selfRun }) }}>{s.text}</button>
        )
      })}
    </Tag>
  )
}

// Just the references found in a text, as a compact row of links (for cards that don't show the text).
export function RefChips({ text, index, ctx, from, label = 'Manual refs' }) {
  const go = useRefNavigate(from)
  const segs = segmentText(text, index, ctx).filter(s => typeof s === 'object')
  if (!segs.length) return null
  return (
    <div className="ref-chips">
      <span>{label}:</span>
      {segs.map((s, i) => (s.missing
        ? <span key={i} className="ref-miss" title={s.missing}>{s.text}</span>
        : <button key={i} type="button" className="ref-link" title={linkTitle(s.link)} onClick={() => go(s.link)}>{s.text}</button>))}
    </div>
  )
}
