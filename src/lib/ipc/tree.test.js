import { describe, expect, it } from 'vitest'
import { branchLabel, buildDiagramTree, pathToDiagram, treeGroupName } from './tree'

const d = (id, branch, group, subgroup, part_count = 1, group_name = group) =>
  ({ id, branch, catalog_group: group, subgroup, part_count, group_name, diagram_title: 'REAR WHEEL BRAKE' })

describe('IPC diagram tree', () => {
  it('orders branches engine, gearbox, body and nests groups and diagrams by number', () => {
    const tree = buildDiagramTree([
      d('a', 'body_chassis_44V', '42', '045', 34),
      d('b', 'body_chassis_44V', '42', '015', 20),
      d('c', 'engine_111920', '15', '010', 0),
      d('e', 'body_chassis_44V', '24', '015', 41),
      d('f', 'manual_transmission_717416', '26', '005', 0),
    ])
    expect(tree.map(b => b.label)).toEqual(['Engine', 'Gearbox', 'Body and chassis'])
    const body = tree[2]
    expect(body.groups.map(g => g.code)).toEqual(['24', '42'])
    expect(body.groups[1].diagrams.map(x => x.subgroup)).toEqual(['015', '045'])
    expect(body.groups[1].partCount).toBe(54)
    expect(body.diagramCount).toBe(3)
    expect(body.partCount).toBe(95)
  })

  it('names numbered groups per branch and keeps real source names', () => {
    expect(treeGroupName('42', '42', 'body_chassis_44V')).toBe('Brakes')
    expect(treeGroupName('26', '26', 'body_chassis_44V')).toBe('Gear shift')
    expect(treeGroupName('26', '26', 'manual_transmission_717416')).toBe('Manual gearbox')
    expect(treeGroupName('54', '54', 'engine_111920')).toBe('Engine wiring harness')
    expect(treeGroupName('72', 'FRONT DOORS', 'body_chassis_44V')).toBe('Front doors')
    expect(treeGroupName('77', '77', 'body_chassis_44V')).toBe('')
  })

  it('finds the branch and group holding a diagram', () => {
    const tree = buildDiagramTree([d('a', 'body_chassis_44V', '42', '045')])
    expect(pathToDiagram(tree, 'a')).toEqual({ branchKey: 'body_chassis_44V', groupKey: 'body_chassis_44V|42' })
    expect(pathToDiagram(tree, 'zz')).toBeNull()
    expect(branchLabel('weird')).toBe('weird')
  })
})
