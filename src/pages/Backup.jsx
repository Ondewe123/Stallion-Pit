import {useState} from 'react'
import {useAuth} from '../contexts/AuthContext'
import {supabase} from '../lib/supabase'
import {capture,checkSnapshot,tables} from '../lib/snapshot'

export default function Backup(){
  const {user}=useAuth()
  const [busy,setBusy]=useState('')
  const [error,setError]=useState('')
  const [report,setReport]=useState(null)
  const [unavailable,setUnavailable]=useState([])

  async function verify(file){
    setError(''); setReport(null); setUnavailable([]); setBusy('Checking…')
    try {
      const data=file ? JSON.parse(await file.text()) :
        await capture(supabase,user,(t,n)=>setBusy('Reading '+t+' · '+n))
      const counts=checkSnapshot(data,user.id)
      if(!file){
        const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
        const a=document.createElement('a')
        a.href=url
        a.download='stallion-pit-v2-'+Date.now()+'.json'
        document.body.appendChild(a); a.click(); a.remove()
        setTimeout(()=>URL.revokeObjectURL(url),30000)
      }
      setUnavailable(data.metadata.unavailableTables ?? [])
      setReport(counts)
    } catch(e){setError(e.message)}
    finally{setBusy('')}
  }

  return <div className="page">
    <div className="page-header"><h2>Backup &amp; validation</h2>
      <p className="page-sub">Local review · restore writes disabled</p></div>
    <section className="card">
      <h3>Export vehicle records</h3>
      <p>Checks row counts and references across {tables.length} tables. Avoid editing during export. This is a series of reads, not a point-in-time database image.</p>
      <p>Uploaded files, external manuals, feedback and authentication data are excluded. Keep the JSON private.</p>
      <button className="btn-primary" disabled={!!busy} onClick={()=>verify(null)}>Download checked JSON</button>
    </section>
    <section className="card" style={{marginTop:16}}>
      <h3>Check an export</h3>
      <p>Version 2 files from this account only. Checks structure and links locally. No records are replaced. A successful check does not certify database restoration.</p>
      <input type="file" accept=".json" disabled={!!busy} onChange={e=>{
        const f=e.target.files?.[0]; e.target.value=''; if(f)verify(f)
      }}/>
      <p role="status">{busy}</p>
      {error && <p role="alert">{error}</p>}
      {unavailable.length > 0 && <p role="status">Not included because these legacy tables were unavailable: {unavailable.join(', ')}. This file does not back up those records.</p>}
      {report && <><strong>Checked {report.length} tables · {report.reduce((n,r)=>n+r.count,0)} records</strong>
        <table><thead><tr><th>Table</th><th>Verified rows</th></tr></thead>
        <tbody>{report.map(r=><tr key={r.table}><td>{r.table}</td><td>{r.count}</td></tr>)}</tbody></table></>}
    </section>
  </div>
}
