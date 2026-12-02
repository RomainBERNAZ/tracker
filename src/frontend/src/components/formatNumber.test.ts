import { describe, expect, it } from 'vitest'
import { formatEuro, formatHourlyRate, formatNumber, formatPercent } from './formatNumber'

describe('French summary formatting', () => {
  it('uses French separators, a nonbreaking unit space and explicit signs', () => {
    expect(formatEuro(77)).toBe('+77,00\u00a0€')
    expect(formatEuro(-65)).toBe('−65,00\u00a0€')
    expect(formatEuro(0)).toBe('0,00\u00a0€')
    expect(formatEuro(105, 0)).toBe('+105\u00a0€')
    expect(formatPercent(9.8)).toBe('+9,8\u00a0%')
    expect(formatHourlyRate(5.45)).toBe('+5,45\u00a0€/h')
    expect(formatNumber(123.1, 1, true)).toBe('+123,1')
    expect(formatNumber(12182, 0)).toBe('12\u202f182')
    expect(formatNumber(-0.000005, 1, true)).toBe('0,0')
  })
})
