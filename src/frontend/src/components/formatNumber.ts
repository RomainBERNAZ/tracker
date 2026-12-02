export function formatNumber(value: number, decimals: number, signed = false): string {
  const displayValue = Math.abs(value) < 0.5 * 10 ** -decimals ? 0 : value
  const formatted = new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(displayValue).replace('-', '−')
  return signed && displayValue > 0 ? `+${formatted}` : formatted
}

export function formatEuro(value: number, decimals = 2, signed = true): string {
  return `${formatNumber(value, decimals, signed)}\u00a0€`
}

export function formatPercent(value: number): string {
  return `${formatNumber(value, 1, true)}\u00a0%`
}

export function formatHourlyRate(value: number): string {
  return `${formatNumber(value, 2, true)}\u00a0€/h`
}
