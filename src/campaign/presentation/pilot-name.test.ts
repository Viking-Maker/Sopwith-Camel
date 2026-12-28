import { describe, expect, test } from 'vitest'
import { formatPilotName } from './pilot-name.ts'

describe('formatPilotName', () => {
  test('trims outer whitespace and collapses extra spaces and tabs', () => {
    expect(formatPilotName('  Manfred    von   Richthofen  ')).toBe('Manfred von Richthofen')
    expect(formatPilotName('\tManfred\tvon\tRichthofen\t')).toBe('Manfred von Richthofen')
    expect(formatPilotName('Manfred \t\n von\r\nRichthofen')).toBe('Manfred von Richthofen')
  })

  test('keeps a single name as written', () => {
    expect(formatPilotName('Manfred')).toBe('Manfred')
    expect(formatPilotName('   Biggles   ')).toBe('Biggles')
  })

  test('preserves accents without normalising or stripping them', () => {
    expect(formatPilotName('René Paul Fonck')).toBe('René Paul Fonck')
    expect(formatPilotName('François de Guynemer')).toBe('François de Guynemer')
    expect(formatPilotName('Miklós Scholtz')).toBe('Miklós Scholtz')
  })

  test('preserves straight and curly apostrophes', () => {
    expect(formatPilotName("D'Arcy")).toBe("D'Arcy")
    expect(formatPilotName("Seán O’Brien")).toBe("Seán O’Brien")
    expect(formatPilotName("  O'Brien   Smith  ")).toBe("O'Brien Smith")
  })

  test('preserves hyphens in compound names', () => {
    expect(formatPilotName('Jean-Marie Lefèvre')).toBe('Jean-Marie Lefèvre')
    expect(formatPilotName('Mary-Elizabeth  Ashworth-Hope')).toBe('Mary-Elizabeth Ashworth-Hope')
  })

  test('preserves initials and punctuation around them', () => {
    expect(formatPilotName('J. T. B. McCudden')).toBe('J. T. B. McCudden')
    expect(formatPilotName('A.  W.  Biggles')).toBe('A. W. Biggles')
  })

  test('preserves non-Latin characters', () => {
    expect(formatPilotName('Пётр Нестеров')).toBe('Пётр Нестеров')
    expect(formatPilotName('山本 五十六')).toBe('山本 五十六')
    expect(formatPilotName('Γεώργιος  Δίγενης')).toBe('Γεώργιος Δίγενης')
  })

  test('preserves the supplied capitalization without forcing title case', () => {
    expect(formatPilotName('eddie rickenbacker')).toBe('eddie rickenbacker')
    expect(formatPilotName('MANFRED VON RICHTHOFEN')).toBe('MANFRED VON RICHTHOFEN')
    expect(formatPilotName('mAnFrEd vOn RiChThOfEn')).toBe('mAnFrEd vOn RiChThOfEn')
  })

  test('does not assume a two-word name', () => {
    expect(formatPilotName('Bigglesworth')).toBe('Bigglesworth')
    expect(formatPilotName('John Ronald Reuel Tolkien')).toBe('John Ronald Reuel Tolkien')
  })

  test('returns an empty string for blank input without inventing a name', () => {
    expect(formatPilotName('')).toBe('')
    expect(formatPilotName('   ')).toBe('')
    expect(formatPilotName('\t \n\r \u00a0 \u3000')).toBe('')
    expect(formatPilotName(undefined as unknown as string)).toBe('')
    expect(formatPilotName(null as unknown as string)).toBe('')
  })

  test('never truncates long names', () => {
    const words = Array.from({ length: 40 }, (_, index) => `Name${index + 1}`)
    const longName = words.join('  ')
    expect(formatPilotName(longName)).toBe(words.join(' '))

    const unbroken = 'A'.repeat(400)
    expect(formatPilotName(unbroken)).toBe(unbroken)
  })

  test('returns plain text without interpreting markup or entities', () => {
    expect(formatPilotName('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=alert(1)>')
    expect(formatPilotName('A &amp; B')).toBe('A &amp; B')
    expect(formatPilotName('"Quoted" <Name>')).toBe('"Quoted" <Name>')
  })
})
