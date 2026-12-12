import { describe, it, expect } from 'vitest'
import { sortSnagsBySeverity } from './snags'

describe('sortSnagsBySeverity', () => {
  it('puts Critical and High before Medium and Low, oldest first within a level', () => {
    const input = [
      { title: 'paint', severity: 'Low', reported_at: '2021-06-18' },
      { title: 'tank', severity: 'Medium', reported_at: '2026-01-18' },
      { title: 'brake', severity: 'High', reported_at: '2025-06-18' },
      { title: 'ac', severity: 'Medium', reported_at: '2020-06-18' },
      { title: 'fire', severity: 'Critical', reported_at: '2026-12-01' },
    ]
    expect(sortSnagsBySeverity(input).map(s => s.title)).toEqual(['fire', 'brake', 'ac', 'tank', 'paint'])
  })

  it('puts unknown severity last and does not mutate the input', () => {
    const input = [{ title: 'x', severity: null }, { title: 'y', severity: 'Low' }]
    expect(sortSnagsBySeverity(input).map(s => s.title)).toEqual(['y', 'x'])
    expect(input[0].title).toBe('x')
  })

  it('handles empty input', () => {
    expect(sortSnagsBySeverity(undefined)).toEqual([])
  })
})

describe('snagRowForSave', () => {
  it('drops joined jobs and IPC parts so Supabase accepts the update', async () => {
    const { snagRowForSave } = await import('./snags')
    const row = snagRowForSave({
      id: 's1', title: 'Broken vacuum connector', odometer_km: '', conditions: ['Cold'],
      work_orders: [{ id: 'w1', status: 'Open', work_order_parts: [] }],
      snag_ipc_parts: [{ ipc_part_id: 'p1' }], ipcParts: [{ ipc_part_id: 'p1' }],
    }, 'v1')
    expect(row).toEqual({ id: 's1', title: 'Broken vacuum connector', odometer_km: null, conditions: ['Cold'], vehicle_id: 'v1' })
  })

  it('also drops an empty joined list and turns no conditions into null', async () => {
    const { snagRowForSave } = await import('./snags')
    expect(snagRowForSave({ title: 'x', work_orders: [], conditions: [] }, 'v1'))
      .toEqual({ title: 'x', conditions: null, vehicle_id: 'v1' })
  })
})
