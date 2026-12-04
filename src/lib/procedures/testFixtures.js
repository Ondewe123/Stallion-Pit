// Shared test fixture: a minimal valid procedure.v1 file.
export function sampleFile(overrides = {}) {
  return {
    format: 'procedure.v1',
    vehicle: { vin: 'ADB2020186F450004' },
    external_key: 'haynes:w202:ch9:parking-brake',
    job_key: 'parking-brake-adjust',
    title: 'Parking brake — check and adjust',
    system: 'Brakes',
    summary: 'Check and adjust the rear parking brake shoes.',
    difficulty: '2/5 (Haynes)',
    ipc: { catalog_group: '42', subgroup: '145' },
    sources: [{ ref: 'H9', kind: 'haynes', citation: 'Haynes W202 C-Class, Ch 9', note: '' }],
    specs: [{ label: 'Shoe lining minimum', value: '1.00', unit: 'mm', source_ref: 'H9', verify: false }],
    tools: ['Long slim screwdriver'],
    consumables: [{ name: 'Molykote Paste U', spec: 'adjuster threads', source_ref: 'H9' }],
    parts: [{ part_number: 'A2014200373', name: 'Brake adjuster', quantity: 2, optional: true, note: '' }],
    steps: [
      { phase: 'Check first', text: 'Check direction.', source_ref: 'H9', source_detail: '§13.7', verify: false },
      { phase: 'Adjust', text: 'Turn adjuster.', torque_nm: null, source_ref: 'H9' },
      { phase: 'Adjust', text: 'Refit wheel.', torque_nm: 110, torque_item: 'Wheel bolts', source_ref: 'H9' },
    ],
    ...overrides,
  }
}
