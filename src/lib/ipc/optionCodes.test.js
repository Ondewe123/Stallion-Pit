import { describe, expect, it } from 'vitest'
import {
  buildOptionCodeCandidates,
  filterByVehicleOptions,
  optionFit,
  parseOptionRules,
  parseUsage,
  sortByVehicleOptions,
} from './optionCodes'

describe('parseOptionRules', () => {
  it('extracts required and excluded option codes from IPC text', () => {
    const part = {
      usage: 'For options "580: AIR CONDITIONING"',
      remarks: 'Not for options "581: AUTOMATIC AIR CONDITIONER"',
    }

    expect(parseOptionRules(part)).toEqual({
      required: [{ code: '580', label: 'AIR CONDITIONING' }],
      excluded: [{ code: '581', label: 'AUTOMATIC AIR CONDITIONER' }],
    })
  })

  it('keeps unclear code mentions as candidates without turning them into rules', () => {
    const part = {
      usage: '580: AIR CONDITIONING',
      remarks: 'M 6X20',
    }

    expect(parseOptionRules(part)).toEqual({
      required: [],
      excluded: [],
    })
  })
})

describe('buildOptionCodeCandidates', () => {
  it('builds sorted selectable options with cleaned labels and counts', () => {
    const parts = [
      { usage: 'For options "580: AIR CONDITIONING"' },
      { remarks: 'Not for options "580: AIR CONDITIONING"' },
      { usage: 'For options "345: RAIN SENSOR"' },
    ]

    expect(buildOptionCodeCandidates(parts)).toEqual([
      { code: '345', label: 'RAIN SENSOR', count: 1, requiredCount: 1, excludedCount: 0 },
      { code: '580', label: 'AIR CONDITIONING', count: 2, requiredCount: 1, excludedCount: 1 },
    ])
  })

  it('cleans ILcats hyphen artifacts from option labels', () => {
    const parts = [
      { remarks: 'Not for options "024: SERIES PROD.INSTR.PANEL CONot for options DRIVER AIRBAG (100%)"' },
    ]

    expect(buildOptionCodeCandidates(parts)[0].label).toBe('SERIES PROD.INSTR.PANEL CO DRIVER AIRBAG (100%)')
  })
})

// The C180's answers: has manual A/C (580) and A/C + 2 windows (585); does not have
// ASD (211), auto climate (581, 587, 588) or the Australian version (625). 630 is "not sure".
const C180 = {
  option_codes: ['580', '585', '291'],
  option_codes_absent: ['211', '581', '586', '587', '588', '625', '450'],
}

describe('parseUsage', () => {
  it('reads codes written without a name, such as "587Or 588"', () => {
    expect(parseUsage('"581: AUTOMATIC AIR CONDITIONER"Or 587Or 588')).toEqual({
      or: [{ code: '581' }, { code: '587' }, { code: '588' }],
    })
  })

  it('ignores "Not for options" inside an option name (an ILcats hyphen)', () => {
    expect(parseUsage('"630: ECE Not for options WARNING TRIANGLE" Not for options "625: VERSION FOR AUSTRALIA"')).toEqual({
      and: [{ code: '630' }, { not: { code: '625' } }],
    })
  })

  it('copes with quotes inside option names', () => {
    expect(parseUsage('"906: SPECIAL MODEL Not for options "DTMOr ITC" W202"For options "956: EQUIPMENT PACKAGE SPORT"')).toEqual({
      and: [{ code: '906' }, { code: '956' }],
    })
    expect(parseUsage('"961: ROOF RACK "SINFO""Or "962: ROOF SUPERSTRUCTURE HELLA"')).toEqual({
      or: [{ code: '961' }, { code: '962' }],
    })
  })

  it('handles brackets and a leading "Not for options"', () => {
    expect(parseUsage('Not for options ("580: AIR CONDITIONING"Or "581: AUTOMATIC AIR CONDITIONER"Or 585Or "586: "Or 587Or 588)')).toEqual({
      not: { or: ['580', '581', '585', '586', '587', '588'].map(code => ({ code })) },
    })
  })

  it('returns null for text it cannot read', () => {
    expect(parseUsage('M 6X20')).toBeNull()
    expect(parseUsage('')).toBeNull()
  })
})

describe('optionFit', () => {
  it('marks a line that needs an option the car does not have', () => {
    expect(optionFit({ usage: '"211: AUTOMATIC LIMITED SLIP DIFFERENTIAL (ASD)"' }, C180)).toEqual({ fit: false, reason: 'needs 211' })
  })

  it('marks a line that is not for an option the car has', () => {
    expect(optionFit({ usage: 'Not for options ("580: AIR CONDITIONING"Or "581: AUTOMATIC AIR CONDITIONER"Or 585Or "586: "Or 587Or 588)' }, C180))
      .toEqual({ fit: false, reason: 'not with 580' })
  })

  it('lists every needed code when all of them are missing', () => {
    expect(optionFit({ usage: '"581: AUTOMATIC AIR CONDITIONER"Or 587Or 588' }, C180)).toEqual({ fit: false, reason: 'needs 581 or 587 or 588' })
  })

  it('fits when the car has the option', () => {
    expect(optionFit({ usage: '"580: AIR CONDITIONING"Or "581: AUTOMATIC AIR CONDITIONER"Or 585Or "586: "Or 587Or 588' }, C180).fit).toBe(true)
  })

  it('leaves a line alone when it depends on a "not sure" code', () => {
    expect(optionFit({ usage: '"630: ECE Not for options WARNING TRIANGLE" Not for options "625: VERSION FOR AUSTRALIA"' }, C180).fit).toBeNull()
  })

  it('leaves lines with no option text alone', () => {
    expect(optionFit({ name: 'WINDSHIELD' }, C180)).toEqual({ fit: null, reason: '' })
  })

  it('treats a code listed as both fitted and not fitted as fitted', () => {
    expect(optionFit({ usage: '"211: ASD"' }, { option_codes: ['211'], option_codes_absent: ['211'] }).fit).toBe(true)
  })

  it('accepts a plain list of fitted codes', () => {
    expect(optionFit({ usage: 'Not for options "580: AIR CONDITIONING"' }, ['580']).fit).toBe(false)
  })
})

describe('filterByVehicleOptions', () => {
  it('hides only lines that definitely do not fit', () => {
    const parts = [
      { id: 'normal', name: 'WINDSHIELD' },
      { id: 'asd', usage: '"211: ASD"' },
      { id: 'triangle', usage: '"630: ECE Not for options WARNING TRIANGLE"' },
      { id: 'ac', usage: '"580: AIR CONDITIONING"' },
    ]
    expect(filterByVehicleOptions(parts, C180).map(part => part.id)).toEqual(['normal', 'triangle', 'ac'])
  })
})

describe('sortByVehicleOptions', () => {
  it('keeps every line, moves misfits to the end and says why', () => {
    const parts = [
      { id: 'asd', usage: '"211: ASD"' },
      { id: 'normal', name: 'WINDSHIELD' },
      { id: 'taxi', usage: '"450: TAXI Not for options INTERNATIONAL"' },
      { id: 'ac', usage: '"580: AIR CONDITIONING"' },
    ]
    const sorted = sortByVehicleOptions(parts, C180)
    expect(sorted.map(part => part.id)).toEqual(['normal', 'ac', 'asd', 'taxi'])
    expect(sorted.map(part => part.optionMisfit)).toEqual([undefined, undefined, 'needs 211', 'needs 450'])
  })
})
