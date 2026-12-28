/**
 * Formats a pilot name for display on personnel forms.
 *
 * Leading and trailing whitespace is trimmed and internal runs of whitespace
 * collapse to a single space. Every other character is preserved exactly:
 * spelling, capitalization, accents, apostrophes, hyphens, initials and
 * non-Latin scripts. Blank input returns an empty string. The result is plain
 * text intended for `textContent`.
 */
export function formatPilotName(input: string): string {
  if (typeof input !== 'string') return ''
  return input.trim().replace(/\s+/g, ' ')
}
