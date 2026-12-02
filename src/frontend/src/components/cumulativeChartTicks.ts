export function cumulativeChartTicks(total: number): string[] {
  const ticks: string[] = []
  for (let count = 100; count <= total; count += 100) ticks.push(String(count))
  if (total > 0 && total % 100 !== 0) ticks.push(String(total))
  return ticks
}
