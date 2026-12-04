import { ECONOMY_SCALE, economyZone } from '../../lib/calc/economyBands'
import './gauges.css'

// Consumption speedometer: factory bands (green to combined, amber to city, red beyond),
// an outer band for what real owners get, and a needle at the measured L/100km.
const CX = 150, CY = 140, R = 112, OWN_R = 125
const { min: MIN, max: MAX } = ECONOMY_SCALE
const clamp = (v) => Math.min(MAX, Math.max(MIN, v))
const ang = (v) => 150 + ((clamp(v) - MIN) / (MAX - MIN)) * 240
const pt = (v, r) => {
  const a = (ang(v) * Math.PI) / 180
  return [+(CX + r * Math.cos(a)).toFixed(1), +(CY + r * Math.sin(a)).toFixed(1)]
}
const arc = (v1, v2, r) => {
  if (v2 <= v1) return ''
  const [x1, y1] = pt(v1, r), [x2, y2] = pt(v2, r)
  return `M ${x1} ${y1} A ${r} ${r} 0 ${ang(v2) - ang(v1) > 180 ? 1 : 0} 1 ${x2} ${y2}`
}
const tick = (v, r1, r2) => {
  const [a, b] = pt(v, r1), [c, d] = pt(v, r2)
  return `M ${a} ${b} L ${c} ${d} `
}

let MINOR = '', MAJOR = ''
for (let v = MIN; v <= MAX; v += 0.5) {
  if (v % 2 === 0) MAJOR += tick(v, 92, 106)
  else MINOR += tick(v, 98, 104)
}
const LABELS = []
for (let v = MIN; v <= MAX; v += 2) LABELS.push({ v, xy: pt(v, 78) })

const ZONE_TEXT = { green: 'Green', amber: 'Amber', red: 'Red' }

export default function Speedometer({ value, figures, basis }) {
  const zone = economyZone(value, figures)
  const cityEnd = figures?.city ?? MAX
  const marks = figures ? tick(figures.combined, 84, 112) + (figures.city ? tick(figures.city, 84, 112) : '') : ''
  let note = 'No factory figures for this car yet'
  if (figures && value != null) {
    if (zone === 'green') note = `${(figures.combined - value).toFixed(2)} under factory combined ${figures.combined}`
    else if (zone === 'amber') note = figures.city ? `${(value - figures.combined).toFixed(2)} over combined, under city ${figures.city}` : `${(value - figures.combined).toFixed(2)} over factory combined ${figures.combined}`
    else note = `Worse than the factory city figure ${figures.city}`
  } else if (figures) {
    note = figures.city ? `Factory ${figures.combined} combined · ${figures.city} city` : `Factory ${figures.combined} combined`
  }
  const label = value != null
    ? `Fuel consumption ${value.toFixed(2)} litres per 100 km${zone ? `, ${zone} zone` : ''}`
    : 'Fuel consumption gauge, no reading yet'

  return (
    <figure className="speedo" aria-label={label} role="img">
      <div className="speedo-dial">
        <svg viewBox="0 0 300 226" aria-hidden="true">
          <path d={arc(MIN, MAX, R)} className="speedo-track" />
          {figures && <>
            <path d={arc(MIN, figures.combined, R)} className="speedo-band speedo-green" />
            <path d={arc(figures.combined, cityEnd, R)} className="speedo-band speedo-amber" />
            {figures.city && <path d={arc(figures.city, MAX, R)} className="speedo-band speedo-red" />}
            {figures.owners && <path d={arc(figures.owners[0], figures.owners[1], OWN_R)} className="speedo-owners" />}
          </>}
          <path d={MINOR} className="speedo-minor" />
          <path d={MAJOR} className="speedo-major" />
          {marks && <path d={marks} className="speedo-marks" />}
          <g className={`speedo-needle speedo-needle-${zone || 'none'}`} style={{ transform: `rotate(${ang(value ?? MIN)}deg)` }}>
            <path d="M 136 136.5 L 244 139 L 244 141 L 136 143.5 Z" />
          </g>
          <circle cx={CX} cy={CY} r="11" className={`speedo-hub speedo-needle-${zone || 'none'}`} />
        </svg>
        {LABELS.map(({ v, xy }) => (
          <span key={v} className="speedo-num" style={{ left: `${(xy[0] / 300) * 100}%`, top: `${(xy[1] / 226) * 100}%` }}>{v}</span>
        ))}
        <div className="speedo-readout">
          <strong>{value != null ? value.toFixed(2) : '—'}</strong>
          <span>L/100 km · {basis}</span>
        </div>
      </div>
      <figcaption className="speedo-caption">
        {zone && <span className={`speedo-zone speedo-zone-${zone}`}>{ZONE_TEXT[zone]}</span>}
        <span>{note}</span>
      </figcaption>
      {figures?.owners && (
        <div className="speedo-legend"><i aria-hidden="true" />Outer band: what real owners get, {figures.owners[0]}–{figures.owners[1]} L/100 km</div>
      )}
    </figure>
  )
}
