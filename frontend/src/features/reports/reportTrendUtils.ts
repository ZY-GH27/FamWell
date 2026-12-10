export function parseReferenceRange(value: string | null): [number, number] | null {
  if (!value) return null
  const match = value.trim().match(/^(-?\d+(?:\.\d+)?)\s*[-–~～]\s*(-?\d+(?:\.\d+)?)$/)
  if (!match) return null
  const min = Number(match[1])
  const max = Number(match[2])
  return Number.isFinite(min) && Number.isFinite(max) && min <= max ? [min, max] : null
}
