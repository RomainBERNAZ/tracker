import { describe, expect, it } from 'vitest'
import { cumulativeChartTicks } from './cumulativeChartTicks'

describe('cumulative chart ticks', () => {
  it('uses hundreds and the last tournament without duplicating a century', () => {
    expect(cumulativeChartTicks(786)).toEqual(['100', '200', '300', '400', '500', '600', '700', '786'])
    expect(cumulativeChartTicks(200)).toEqual(['100', '200'])
    expect(cumulativeChartTicks(42)).toEqual(['42'])
    expect(cumulativeChartTicks(0)).toEqual([])
  })
})
