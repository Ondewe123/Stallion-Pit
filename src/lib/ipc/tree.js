// Builds the nested IPC diagram list: branch (Engine / Gearbox / Body and chassis)
// > catalog group > diagram. Presentation only: no record is changed.

const BRANCH_KINDS = [
  { kind: 'engine', test: /^engine/i, label: 'Engine', order: 1 },
  { kind: 'gearbox', test: /transmission|gearbox/i, label: 'Gearbox', order: 2 },
  { kind: 'body', test: /^body|chassis/i, label: 'Body and chassis', order: 3 },
]

export function branchKind(branch) {
  const hit = BRANCH_KINDS.find(b => b.test.test(String(branch || '')))
  return hit ? hit.kind : 'other'
}

export function branchLabel(branch) {
  const hit = BRANCH_KINDS.find(b => b.test.test(String(branch || '')))
  return hit ? hit.label : String(branch || 'Other')
}

function branchOrder(branch) {
  const hit = BRANCH_KINDS.find(b => b.test.test(String(branch || '')))
  return hit ? hit.order : 9
}

// Mercedes EPC group names. The same number can mean a different thing in the
// engine or gearbox catalog, so those are keyed by branch kind first.
const GROUP_NAMES_BY_KIND = {
  engine: {
    '01': 'Engine block and cylinder head',
    '03': 'Crankshaft and pistons',
    '05': 'Camshaft, timing chain and valves',
    '07': 'Fuel injection and engine control',
    '09': 'Air cleaner and supercharger',
    '13': 'Belt drive, pumps and A/C compressor',
    '14': 'Intake, exhaust manifold and vacuum',
    '15': 'Starter, alternator and ignition',
    '18': 'Engine lubrication',
    '20': 'Engine cooling',
    '22': 'Engine supports',
    '25': 'Clutch',
    '54': 'Engine wiring harness',
  },
  gearbox: {
    '26': 'Manual gearbox',
  },
  body: {
    '24': 'Engine mounting',
    '25': 'Clutch',
    '26': 'Gear shift',
    '29': 'Pedals',
    '30': 'Accelerator control',
    '31': 'Trailer coupling',
    '32': 'Springs and suspension',
    '33': 'Front axle',
    '35': 'Rear axle',
    '40': 'Wheels',
    '41': 'Propeller shaft',
    '42': 'Brakes',
    '46': 'Steering',
    '47': 'Fuel system',
    '49': 'Exhaust system',
    '50': 'Radiator and cooling',
    '52': 'Engine compartment panelling',
    '54': 'Electrical equipment',
  },
}

const sentenceCase = (text) => {
  const s = String(text || '').trim().toLowerCase()
  return s ? s[0].toUpperCase() + s.slice(1) : ''
}

export function treeGroupName(code, sourceName, branch) {
  const key = String(code || '').trim()
  const name = String(sourceName || '').trim()
  if (name && name !== key && !/^\d+$/.test(name)) return sentenceCase(name)
  return GROUP_NAMES_BY_KIND[branchKind(branch)]?.[key] || ''
}

// Codes that must stay in capitals after sentence-casing a catalog title.
const KEEP_UPPER = /\b(abs|asr|ets|esp|bas|srs|amg|slk|clk|cl|ml|sl|clk|c\/clk|tdc|t\.d\.c\.|ts|ac|a\/c|ptc|led|lpg|cng|asr|etc|mb)\b/gi

export function diagramTitle(title) {
  return sentenceCase(title).replace(KEEP_UPPER, m => m.toUpperCase())
}

const cmp = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true })

export function buildDiagramTree(diagrams) {
  const branches = new Map()
  for (const d of diagrams || []) {
    const bKey = d.branch || ''
    if (!branches.has(bKey)) {
      branches.set(bKey, { key: bKey, label: branchLabel(bKey), groups: new Map(), diagramCount: 0, partCount: 0 })
    }
    const b = branches.get(bKey)
    const gKey = d.catalog_group || ''
    if (!b.groups.has(gKey)) {
      b.groups.set(gKey, {
        key: `${bKey}|${gKey}`,
        code: gKey,
        name: treeGroupName(gKey, d.group_name, bKey),
        diagrams: [],
        partCount: 0,
      })
    }
    const g = b.groups.get(gKey)
    const parts = Number(d.part_count || 0)
    g.diagrams.push(d)
    g.partCount += parts
    b.diagramCount += 1
    b.partCount += parts
  }
  return [...branches.values()]
    .sort((a, b) => branchOrder(a.key) - branchOrder(b.key) || cmp(a.key, b.key))
    .map(b => ({
      ...b,
      groups: [...b.groups.values()]
        .sort((x, y) => cmp(x.code, y.code))
        .map(g => ({ ...g, diagrams: [...g.diagrams].sort((x, y) => cmp(x.subgroup, y.subgroup)) })),
    }))
}

// Which branch and group hold a diagram, so they can be opened when it is selected.
export function pathToDiagram(tree, diagramId) {
  for (const b of tree || []) {
    for (const g of b.groups) {
      if (g.diagrams.some(d => d.id === diagramId)) return { branchKey: b.key, groupKey: g.key }
    }
  }
  return null
}
