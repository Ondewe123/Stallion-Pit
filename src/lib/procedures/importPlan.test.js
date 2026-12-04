import { describe, expect, it } from 'vitest'
import { normaliseVin, planImport, resolvePart } from './importPlan.js'
import { sampleFile } from './testFixtures.js'

const MERC = { id: 'veh-merc', vin: 'ADB2020186F450004' }
const POLO = { id: 'veh-polo', vin: 'WVWZZZ9NZ4U010537' }

const IPC = [
  { id: 'ipc-adj-145', part_number: 'A2014200373', catalog_group: '42', subgroup: '145' },
  { id: 'ipc-adj-045', part_number: 'A2014200373', catalog_group: '42', subgroup: '045' },
  { id: 'ipc-spring', part_number: 'A2014230692', catalog_group: '42', subgroup: '045' },
]

describe('normaliseVin', () => {
  it('trims, removes spaces and upper-cases', () => {
    expect(normaliseVin(' adb 2020186f450004 ')).toBe('ADB2020186F450004')
    expect(normaliseVin(null)).toBe('')
  })
})

describe('resolvePart', () => {
  it('prefers the row in the preferred group', () => {
    expect(resolvePart('A2014200373', IPC, { catalog_group: '42', subgroup: '045' }))
      .toEqual({ ipcPartId: 'ipc-adj-045', ambiguous: false })
  })

  it('flags ambiguous when two rows remain outside the preferred group', () => {
    expect(resolvePart('A2014200373', IPC, { catalog_group: '91', subgroup: '225' }))
      .toEqual({ ipcPartId: 'ipc-adj-145', ambiguous: true })
  })

  it('matches ignoring spaces and case', () => {
    expect(resolvePart('a 201 423 06 92', IPC, null)).toEqual({ ipcPartId: 'ipc-spring', ambiguous: false })
  })

  it('returns null when not found', () => {
    expect(resolvePart('A9999999999', IPC, null)).toEqual({ ipcPartId: null, ambiguous: false })
  })
})

describe('planImport', () => {
  const base = { vehicles: [POLO, MERC], ipcParts: IPC, existingProcedure: null, existingSteps: [] }

  it('refuses a file whose VIN matches no vehicle', () => {
    const plan = planImport({ ...base, file: sampleFile({ vehicle: { vin: 'XXX' } }) })
    expect(plan.ok).toBe(false)
    expect(plan.errors.some(e => e.includes('No vehicle with VIN'))).toBe(true)
  })

  it('matches VIN ignoring case and spaces', () => {
    const plan = planImport({ ...base, file: sampleFile({ vehicle: { vin: ' adb2020186f450004 ' } }) })
    expect(plan.ok).toBe(true)
    expect(plan.vehicleId).toBe('veh-merc')
  })

  it('invalid file returns validation errors and no rows', () => {
    const plan = planImport({ ...base, file: sampleFile({ title: '' }) })
    expect(plan.ok).toBe(false)
    expect(plan.errors.length).toBeGreaterThan(0)
    expect(plan.stepRows).toBeUndefined()
  })

  it('builds the procedure row without id, user_id or created_at', () => {
    const plan = planImport({ ...base, file: sampleFile() })
    expect(plan.procedureRow).toMatchObject({
      vehicle_id: 'veh-merc',
      external_key: 'haynes:w202:ch9:parking-brake',
      job_key: 'parking-brake-adjust',
      ipc_catalog_group: '42',
      ipc_subgroup: '145',
      status: 'draft',
      format_version: 'procedure.v1',
    })
    for (const k of ['id', 'user_id', 'created_at']) expect(plan.procedureRow).not.toHaveProperty(k)
  })

  it('numbers steps from 1 and resolves step part numbers', () => {
    const file = sampleFile()
    file.steps[1].part_numbers = ['A2014230692', 'A0000000000']
    const plan = planImport({ ...base, file })
    expect(plan.stepRows.map(s => s.step_no)).toEqual([1, 2, 3])
    expect(plan.stepRows[1].ipc_part_ids).toEqual(['ipc-spring'])
    expect(plan.stepRows[1].part_numbers).toEqual(['A2014230692', 'A0000000000'])
    expect(plan.stepRows[2]).toMatchObject({ torque_nm: 110, torque_item: 'Wheel bolts', verify: false })
  })

  it('keeps unresolved parts with part_number and name', () => {
    const file = sampleFile({ parts: [
      { part_number: 'A2014200373', name: 'Adjuster', quantity: 2 },
      { part_number: 'A1111111111', name: 'Mystery bolt' },
    ] })
    const plan = planImport({ ...base, file })
    expect(plan.partRows[0]).toMatchObject({ ipc_part_id: 'ipc-adj-145', part_number: 'A2014200373', quantity: 2, optional: false })
    expect(plan.partRows[1]).toMatchObject({ ipc_part_id: null, part_number: 'A1111111111', name: 'Mystery bolt', quantity: 1 })
    expect(plan.partsResolved).toBe(1)
    expect(plan.partsUnresolved).toEqual(['A1111111111'])
  })

  it('reports ambiguous parts as warnings', () => {
    const file = sampleFile({ ipc: { catalog_group: '91', subgroup: '225' } })
    const plan = planImport({ ...base, file })
    expect(plan.warnings.some(w => w.includes('A2014200373'))).toBe(true)
  })

  it('marks re-import and lists edited step numbers [2, 5]', () => {
    const plan = planImport({
      ...base,
      file: sampleFile(),
      existingProcedure: { id: 'proc-1', status: 'draft' },
      existingSteps: [
        { step_no: 1, edited_at: null },
        { step_no: 2, edited_at: '2026-11-14T10:00:00Z' },
        { step_no: 5, edited_at: '2026-11-14T11:00:00Z' },
      ],
    })
    expect(plan.isReimport).toBe(true)
    expect(plan.editedSteps).toEqual([2, 5])
  })

  it('resets checked to draft with a warning', () => {
    const plan = planImport({ ...base, file: sampleFile(), existingProcedure: { id: 'p', status: 'checked' } })
    expect(plan.procedureRow.status).toBe('draft')
    expect(plan.warnings).toContain('Re-import will reset status to draft')
  })

  it('trims source refs so steps still match after import', () => {
    const file = sampleFile({ sources: [{ ref: 'H9 ', kind: 'haynes', citation: 'Haynes' }] })
    file.steps[0].source_ref = 'H9 '
    const plan = planImport({ ...base, file })
    expect(plan.ok).toBe(true)
    expect(plan.procedureRow.sources[0].ref).toBe('H9')
    expect(plan.stepRows[0].source_ref).toBe('H9')
  })

  it('warns when a re-import moves the procedure to another vehicle', () => {
    const plan = planImport({ ...base, file: sampleFile(), existingProcedure: { id: 'p', status: 'draft', vehicle_id: 'veh-polo' } })
    expect(plan.warnings.some(w => w.includes('different vehicle'))).toBe(true)
  })

  it('counts verify steps and verify specs', () => {
    const file = sampleFile()
    file.steps[0].verify = true
    file.steps[2].verify = true
    file.specs[0].verify = true
    const plan = planImport({ ...base, file })
    expect(plan.verifyCount).toBe(3)
  })
})
