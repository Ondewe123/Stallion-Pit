// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import ProcedureSchedule from './ProcedureSchedule'
vi.mock('../lib/supabase', () => ({ supabase: {} }))

it('adds only ticked, untracked jobs after confirmation and keeps the ticks on failure', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.React = React
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const cards = ['Alpha', 'Beta', 'Gamma', 'Delta'].map(item => ({
    rule: { item, source: { id: item }, km: 10 }, task: { aliases: [], summary: [] }, references: [], worksheet: {},
  }))
  const onTrackSelected = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const render = items => <MemoryRouter><ProcedureSchedule
    reference={{ profile: { rules: cards }, result: {}, cards }}
    items={items} onTrackSelected={onTrackSelected} onTrack={() => {}} /></MemoryRouter>
  try {
    await act(() => root.render(render([{ item: 'Gamma' }])))
    const checkbox = item => host.querySelector(`input[aria-label="Select ${item} to track"]`)
    const confirm = () => [...host.querySelectorAll('button')].find(b => /^Track selected/.test(b.textContent))
    expect(checkbox('Gamma')).toBeNull()
    expect(confirm().disabled).toBe(true)
    await act(() => checkbox('Alpha').click())
    await act(() => checkbox('Beta').click())
    expect(onTrackSelected).not.toHaveBeenCalled()
    expect(checkbox('Delta').checked).toBe(false)
    await act(() => confirm().click())
    expect(onTrackSelected.mock.calls[0][0].map(row => row.item)).toEqual(['Alpha', 'Beta'])
    expect(checkbox('Alpha').checked).toBe(true)
    await act(() => confirm().click())
    expect(checkbox('Alpha').checked).toBe(false)
  } finally {
    await act(() => root.unmount())
    host.remove()
    delete globalThis.IS_REACT_ACT_ENVIRONMENT
    delete globalThis.React
  }
})

it('does not enable unverified fixed jobs or milestone-based references without the appropriate basis', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.React = React
  const host = document.createElement('div')
  const root = createRoot(host)
  const docs = ['Fixed inspection', 'Independent change', 'Milestone'].map((item,i)=>({
    rule:{item,fixed:i===0,referenceOnly:i===2,source:{href:'https://example.invalid'}},
    task:{aliases:[],summary:[]},references:[],worksheet:{},
  }))
  const save=vi.fn().mockResolvedValue(true)
  const box=label=>host.querySelector(`input[aria-label="Select ${label} to track"]`)
  try {
    await act(()=>root.render(<MemoryRouter><ProcedureSchedule
      reference={{profile:{fixedMode:'unknown',documentRules:docs,rules:[]},cards:docs,result:{}}}
      items={[]} onTrackSelected={save} onTrack={()=>{}} /></MemoryRouter>))
    expect(box('Fixed inspection')).toBeNull()
    expect(box('Milestone')).toBeNull()
    expect(box('Independent change')).not.toBeNull()
    await act(()=>host.querySelector('.maintenance-fixed-basis input').click())
    expect(box('Fixed inspection')).not.toBeNull()
    expect(box('Milestone')).toBeNull()
    await act(()=>box('Independent change').click())
    expect(save).not.toHaveBeenCalled()
    await act(()=>[...host.querySelectorAll('button')].find(b=>/^Track selected/.test(b.textContent)).click())
    expect(save.mock.calls[0][0].map(r=>r.item)).toEqual(['Independent change'])
  } finally {
    await act(()=>root.unmount())
    delete globalThis.IS_REACT_ACT_ENVIRONMENT
    delete globalThis.React
  }
})
