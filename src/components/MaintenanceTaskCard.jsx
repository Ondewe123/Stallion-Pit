import { Link } from 'react-router-dom'

function ProcedureLink({ source }) {
  const label = source.revision ? `${source.code} · v${source.revision}` : source.code
  return source.id ? (
    <Link to="/procedures" state={{ viewStack: [`p:${source.id}`], refFrom: 'Maintenance Schedule' }}>{label}</Link>
  ) : <span>{label} (not linked in this library)</span>
}

export default function MaintenanceTaskCard({ label, card }) {
  if (!card) return label
  return (
    <details className="maintenance-task-card">
      <summary>{label}</summary>
      <div className="maintenance-task-body">
        <strong>What to do</strong>
        <ul>{card.task.summary.map(line => <li key={line}>{line}</li>)}</ul>
        {card.references.length > 0 && <>
          <strong>Read the procedure</strong>
          <ul>{card.references.map(source => <li key={source.code}><ProcedureLink source={source} /></li>)}</ul>
        </>}
        <p><strong>Interval source:</strong> <ProcedureLink source={card.worksheet} /></p>
        <small>Check the applicable vehicle details and source before carrying out the work.</small>
      </div>
    </details>
  )
}
