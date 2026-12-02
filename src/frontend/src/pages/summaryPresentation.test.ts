import { describe, expect, it } from 'vitest'
import { isLowSample } from './summaryPresentation'

describe('summary presentation', () => {
  it('flags samples strictly below 30 tournaments', () => {
    expect([5, 7, 13, 19, 29].map(isLowSample)).toEqual([true, true, true, true, true])
    expect([30, 36, 76, 459].map(isLowSample)).toEqual([false, false, false, false])
  })
})
