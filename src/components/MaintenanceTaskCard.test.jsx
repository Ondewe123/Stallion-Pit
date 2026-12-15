// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import MaintenanceTaskCard from './MaintenanceTaskCard'

it('keeps long tracked parts and torque details under the closed job name, even without a procedure', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.React = React
  const host = document.createElement('div')
  const root = createRoot(host)
  const parts = 'Spark plug alternatives: ' + 'sample text '.repeat(70)
  try {
    await act(() => root.render(<MaintenanceTaskCard label="Spark Plugs" trackedItem={{ parts_needed: parts, torque_spec: 'Sample torque' }} />))
    const row = host.querySelector('details')
    expect(row?.open).toBe(false)
    expect(row.querySelector('summary').textContent).toBe('Spark Plugs')
    expect(row.querySelector('dl').textContent).toContain(parts)
    expect(row.querySelector('dl').textContent).toContain('Sample torque')
    expect(row.textContent.replace(row.querySelector('dl').textContent, '').trim()).toBe('Spark Plugs')
    await act(() => root.render(<MaintenanceTaskCard label="Oil Filter" trackedItem={{ parts_needed: '   ' }} />))
    expect(host.querySelector('details')).toBeNull()
  } finally {
    await act(() => root.unmount())
    delete globalThis.IS_REACT_ACT_ENVIRONMENT
    delete globalThis.React
  }
})
