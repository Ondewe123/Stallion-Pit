import { useState } from 'react'

export default function ScanSnagReview({ rows, onReopen, failed }) {
  const [selected, setSelected] = useState(null)
  const [saving, setSaving] = useState(false)
  const confirm = async row => {
    if (saving) return
    setSaving(true)
    try { if (await onReopen(row)) setSelected(null) }
    finally { setSaving(false) }
  }
  return (
    <details className="card shared-setup" open={rows.length > 0 || undefined}>
      <summary>Scan-to-snag review{rows.length > 0 ? ` · ${rows.length} to review` : ''}</summary>
      <p className="page-sub">A missing code does not prove a repair. Verify the same module and symptom before marking a snag resolved in Snags.</p>
      {failed ? <p role="status">Scan or snag records could not be checked.</p>
        : !rows.length ? <p className="page-sub">No verified code recurrences linked to a resolved snag.</p>
        : (
          <ul className="shared-setup-list">
            {rows.map(row=>(
              <li key={row.snag.id} style={{ flexWrap: 'wrap' }}>
                <div className="shared-setup-body">
                  <strong>{row.snag.title}</strong>
                  <span className="shared-setup-meta">{row.observation.code} · {row.observation.module} · recorded {row.scanDay}</span>
                  <small>Previously resolved {row.snag.resolved_at}.</small>
                </div>
                {selected===row.snag.id ? <>
                  <p className="page-sub" style={{ flexBasis: '100%' }}>Reopen the same snag? Its previous resolution and the scan reference will be kept.</p>
                  <div className="row-actions">
                    <button type="button" className="row-btn" onClick={()=>confirm(row)} disabled={saving}>Confirm reopen</button>
                    <button type="button" className="row-btn" onClick={()=>setSelected(null)} disabled={saving}>Cancel</button>
                  </div>
                </> : <button type="button" className="row-btn" onClick={()=>setSelected(row.snag.id)} disabled={saving}>Review and reopen</button>}
              </li>
            ))}
          </ul>
        )}
    </details>
  )
}
