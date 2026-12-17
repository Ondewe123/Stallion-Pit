// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import ScanSnagReview from './ScanSnagReview'

it('labels evidence dates and only reopens after explicit confirmation', async () => {
 globalThis.IS_REACT_ACT_ENVIRONMENT=true
 globalThis.React=React
 const host=document.createElement('div'), root=createRoot(host)
 const row={snag:{id:'s',title:'Test snag',resolved_at:'2026-12-10'},observation:{code:'00778',module:'03 ABS'},scanDay:'2026-12-11'}
 const onReopen=vi.fn().mockResolvedValue(true)
 const click=label=>act(()=>[...host.querySelectorAll('button')].find(b=>b.textContent===label).click())
 try {
  await act(()=>root.render(<ScanSnagReview rows={[row]} onReopen={onReopen}/>))
  expect(host.textContent).toContain('recorded 2026-12-11')
  expect(host.textContent).toContain('A missing code does not prove a repair')
  await click('Review and reopen')
  await click('Cancel')
  expect(onReopen).not.toHaveBeenCalled()
  await click('Review and reopen')
  await click('Confirm reopen')
  expect(onReopen).toHaveBeenCalledExactlyOnceWith(row)
 } finally {
  await act(()=>root.unmount())
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
  delete globalThis.React
 }
})
