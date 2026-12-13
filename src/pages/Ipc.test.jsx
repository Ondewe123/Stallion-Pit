// @vitest-environment jsdom

import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Ipc, {
  buildPartFilterState,
  buildSnagFromIpcPart,
  buildSnagIpcPartLink,
  diagramSublevelOptions,
  filterVisibleDiagrams,
} from './Ipc'

const mockState = vi.hoisted(() => ({
  activeVehicle: null,
  catalogResponses: new Map(),
}))

vi.mock('../contexts/VehicleContext', () => ({
  useVehicle: () => ({ activeVehicle: mockState.activeVehicle }),
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table) => mockState.createQuery(table),
  },
}))

function deferred() {
  let resolve
  const promise = new Promise(r => { resolve = r })
  return { promise, resolve }
}

mockState.createQuery = (table) => ({
  vehicleId: null,
  select() { return this },
  order() { return this },
  in() { return this },
  eq(column, value) {
    if (column === 'vehicle_id') this.vehicleId = value
    return this
  },
  maybeSingle() {
    if (table !== 'ipc_catalogs') throw new Error(`Unexpected maybeSingle on ${table}`)
    return mockState.catalogResponses.get(this.vehicleId).promise
  },
})

function renderIpc() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => { root.render(<MemoryRouter><Ipc /></MemoryRouter>) })
  return { container, root }
}

describe('Ipc vehicle switching', () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    mockState.catalogResponses = new Map()
    mockState.activeVehicle = { id: 'vehicle-a', name: 'Mercedes', vin: 'VIN-A' }
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.clearAllMocks()
  })

  it('does not render vehicle A catalog after switching to vehicle B before A resolves', async () => {
    const aCatalog = deferred()
    const bCatalog = deferred()
    mockState.catalogResponses.set('vehicle-a', aCatalog)
    mockState.catalogResponses.set('vehicle-b', bCatalog)

    const { container, root } = renderIpc()

    mockState.activeVehicle = { id: 'vehicle-b', name: 'Polo', vin: 'VIN-B' }
    act(() => { root.render(<MemoryRouter><Ipc /></MemoryRouter>) })

    aCatalog.resolve({
      data: { id: 'catalog-a', source_name: 'ILcats', model_code: 'A-CATALOG' },
      error: null,
    })
    await aCatalog.promise
    await Promise.resolve()

    expect(container.textContent).toContain('Polo')
    expect(container.textContent).not.toContain('A-CATALOG')

    await act(async () => {
      bCatalog.resolve({ data: null, error: null })
      await bCatalog.promise
    })
    expect(container.textContent).toContain('No IPC imported for this vehicle yet.')
  })

  it('does not render vehicle A errors after switching to vehicle B before A rejects', async () => {
    const aCatalog = deferred()
    const bCatalog = deferred()
    mockState.catalogResponses.set('vehicle-a', aCatalog)
    mockState.catalogResponses.set('vehicle-b', bCatalog)

    const { container, root } = renderIpc()

    mockState.activeVehicle = { id: 'vehicle-b', name: 'Polo', vin: 'VIN-B' }
    act(() => { root.render(<MemoryRouter><Ipc /></MemoryRouter>) })

    aCatalog.resolve({ data: null, error: { message: 'A failed' } })
    await aCatalog.promise
    await Promise.resolve()

    expect(container.textContent).toContain('Polo')
    expect(container.textContent).not.toContain('A failed')

    await act(async () => {
      bCatalog.resolve({ data: null, error: null })
      await bCatalog.promise
    })
  })
})

describe('filterVisibleDiagrams', () => {
  const diagrams = [
    { id: 'empty', catalog_group: '01', branch: 'engine', part_count: 0 },
    { id: 'filled', catalog_group: '01', branch: 'engine', part_count: 4 },
    { id: 'other', catalog_group: '46', branch: 'body', part_count: 2 },
  ]

  it('hides 0-part diagrams when requested', () => {
    expect(filterVisibleDiagrams(diagrams, { hideEmptyDiagrams: true }).map(d => d.id)).toEqual(['filled', 'other'])
  })

  it('keeps group and branch filters with hide-empty enabled', () => {
    expect(filterVisibleDiagrams(diagrams, {
      group: '01',
      branch: 'engine',
      hideEmptyDiagrams: true,
    }).map(d => d.id)).toEqual(['filled'])
  })
})

describe('diagramSublevelOptions', () => {
  it('builds selectable sub-level labels from filtered diagrams', () => {
    expect(diagramSublevelOptions([
      { id: 'diagram-82-030', catalog_group: '82', subgroup: '030', diagram_title: 'INSTRUMENT CLUSTER', part_count: 12 },
      { id: 'diagram-54-540', catalog_group: '54', subgroup: '540', diagram_title: 'TAIL LAMP CABLE HARNESS', part_count: 3 },
    ])).toEqual([
      { value: 'diagram-54-540', label: '54/540 - TAIL LAMP CABLE HARNESS', count: 3 },
      { value: 'diagram-82-030', label: '82/030 - INSTRUMENT CLUSTER', count: 12 },
    ])
  })
})

describe('buildPartFilterState', () => {
  it('keeps text search scoped to the selected IPC sub-level', () => {
    expect(buildPartFilterState({
      query: 'fuel sensor',
      selectedDiagramId: 'diagram-47-015',
      group: '47',
      branch: 'car',
    })).toEqual({
      query: 'fuel sensor',
      diagramId: 'diagram-47-015',
      group: '47',
      branch: 'car',
    })
  })
})

describe('buildSnagIpcPartLink', () => {
  it('creates a default quantity link row for assigning an IPC part to a snag', () => {
    expect(buildSnagIpcPartLink({ id: 'ipc-1' }, 'snag-1')).toEqual({
      snag_id: 'snag-1',
      ipc_part_id: 'ipc-1',
      quantity_needed: 1,
    })
  })

  it('returns null when the part or snag id is missing', () => {
    expect(buildSnagIpcPartLink(null, 'snag-1')).toBeNull()
    expect(buildSnagIpcPartLink({ id: 'ipc-1' }, '')).toBeNull()
  })
})

describe('buildSnagFromIpcPart', () => {
  it('creates a useful default snag from an IPC part', () => {
    expect(buildSnagFromIpcPart({
      part_number: 'A2022674310',
      name: 'HANDLE',
      catalog_group: '26',
      subgroup: '030',
      diagram_title: 'FLOOR SHIFT',
    }, 'vehicle-1', '2026-07-19')).toEqual({
      vehicle_id: 'vehicle-1',
      reported_at: '2026-07-19',
      title: 'Replace HANDLE',
      description: 'IPC part A2022674310 - Group 26/030 - FLOOR SHIFT',
      severity: 'Medium',
      status: 'Open',
    })
  })

  it('returns null without a vehicle or part', () => {
    expect(buildSnagFromIpcPart(null, 'vehicle-1', '2026-07-19')).toBeNull()
    expect(buildSnagFromIpcPart({ part_number: 'A1' }, '', '2026-07-19')).toBeNull()
  })
})

describe('buildSnagIpcPartLinks', () => {
  it('makes one link per ticked part and drops blanks and repeats', async () => {
    const { buildSnagIpcPartLinks } = await import('../lib/ipc/snagParts')
    expect(buildSnagIpcPartLinks(['a', 'b', 'a', ''], 's1')).toEqual([
      { snag_id: 's1', ipc_part_id: 'a', quantity_needed: 1 },
      { snag_id: 's1', ipc_part_id: 'b', quantity_needed: 1 },
    ])
    expect(buildSnagIpcPartLinks(['a'], '')).toEqual([])
  })
})
