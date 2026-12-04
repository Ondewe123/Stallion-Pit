import { useState } from 'react'
import FeedbackModal from './FeedbackModal'

// `className` lets the layout place the button inline (sidebar footer, mobile top bar)
// instead of a floating button that covers page content.
export default function FeedbackButton({ className = 'fb-fab', label = '🐞' }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={className} onClick={() => setOpen(true)} title="Report a bug, error, or idea" aria-label="Report feedback">
        {label}
      </button>
      {open && <FeedbackModal onClose={() => setOpen(false)} />}
    </>
  )
}
