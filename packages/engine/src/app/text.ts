export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

/** A file name from a character or hairstyle name: letters, digits and `._-`, at most 70 characters. */
export const slug = (text: string): string =>
  text
    .trim()
    .replace(/[^\p{L}\p{N} ._-]+/gu, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 70) || 'exhuman'
