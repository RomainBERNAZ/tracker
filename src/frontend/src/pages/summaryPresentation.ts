export const LOW_SAMPLE_THRESHOLD = 30

export function isLowSample(tournamentCount: number): boolean {
  return tournamentCount < LOW_SAMPLE_THRESHOLD
}
