import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { installGlobalListeners } from './lib/feedback/breadcrumbs'

installGlobalListeners()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Offline shell: lets the app open in the garage with no signal.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}

// iPad Chrome/Safari sometimes keeps the old page width after the tablet turns, leaving
// the app cut off or squeezed into part of the screen. Re-applying the viewport tag
// after a turn makes the browser lay the page out again at the new width.
function relayoutAfterTurn() {
  const meta = document.querySelector('meta[name="viewport"]')
  if (!meta) return
  const base = 'width=device-width, initial-scale=1.0'
  meta.setAttribute('content', `${base}, maximum-scale=1.0`)
  setTimeout(() => { meta.setAttribute('content', base); window.dispatchEvent(new Event('resize')) }, 300)
}
if (screen.orientation?.addEventListener) screen.orientation.addEventListener('change', relayoutAfterTurn)
else window.addEventListener('orientationchange', relayoutAfterTurn)
