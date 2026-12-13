import RefText from './RefText'
import { wisBlocks } from '../lib/procedures/wisText'

// A WIS step's text with its own line breaks, and its " | " rows shown as a table.
// Every line and cell still turns manual references into links.
export default function WisText({ text, className, ...refProps }) {
  const blocks = wisBlocks(text)
  return (
    <div className={`wis-text${className ? ` ${className}` : ''}`}>
      {blocks.map((b, i) => (b.type === 'line'
        ? <RefText key={i} as="div" className="wis-line" text={b.text} {...refProps} />
        : (
          <div key={i} className="wis-table-wrap">
            <table className="wis-table"><tbody>
              {b.rows.map((row, r) => (
                <tr key={r}>{row.map((cell, c) => <td key={c}><RefText text={cell} {...refProps} /></td>)}</tr>
              ))}
            </tbody></table>
          </div>
        )))}
    </div>
  )
}
