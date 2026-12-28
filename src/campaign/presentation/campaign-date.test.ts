import { afterEach, describe, expect, test, vi } from 'vitest'
import { formatCampaignDate } from './campaign-date.ts'

describe('formatCampaignDate', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test('renders the campaign example as a British-style paper date', () => {
    expect(formatCampaignDate('1918-04-03')).toBe('3 April 1918')
  })

  test('renders days without leading zeroes and every month by name', () => {
    expect(formatCampaignDate('1918-01-09')).toBe('9 January 1918')
    expect(formatCampaignDate('1918-02-10')).toBe('10 February 1918')
    expect(formatCampaignDate('1918-03-11')).toBe('11 March 1918')
    expect(formatCampaignDate('1918-04-12')).toBe('12 April 1918')
    expect(formatCampaignDate('1918-05-13')).toBe('13 May 1918')
    expect(formatCampaignDate('1918-06-14')).toBe('14 June 1918')
    expect(formatCampaignDate('1918-07-15')).toBe('15 July 1918')
    expect(formatCampaignDate('1918-08-16')).toBe('16 August 1918')
    expect(formatCampaignDate('1918-09-17')).toBe('17 September 1918')
    expect(formatCampaignDate('1918-10-18')).toBe('18 October 1918')
    expect(formatCampaignDate('1918-11-19')).toBe('19 November 1918')
    expect(formatCampaignDate('1918-12-20')).toBe('20 December 1918')
  })

  test('handles year boundaries without shifting a day', () => {
    expect(formatCampaignDate('1917-01-01')).toBe('1 January 1917')
    expect(formatCampaignDate('1916-12-31')).toBe('31 December 1916')
    expect(formatCampaignDate('1918-01-01')).toBe('1 January 1918')
    expect(formatCampaignDate('1918-12-31')).toBe('31 December 1918')
    expect(formatCampaignDate('1919-01-01')).toBe('1 January 1919')
  })

  test('accepts 29 February 1916, a leap year', () => {
    expect(formatCampaignDate('1916-02-29')).toBe('29 February 1916')
    expect(formatCampaignDate('1916-12-31')).toBe('31 December 1916')
  })

  test('rejects 29 February 1918, which is not a leap year', () => {
    expect(formatCampaignDate('1918-02-29')).toBe('Unknown date')
    expect(formatCampaignDate('1917-02-29')).toBe('Unknown date')
  })

  test('follows Gregorian century leap-year rules', () => {
    expect(formatCampaignDate('1900-02-29')).toBe('Unknown date')
    expect(formatCampaignDate('2000-02-29')).toBe('29 February 2000')
    expect(formatCampaignDate('1928-02-29')).toBe('29 February 1928')
  })

  test('rejects impossible month and day combinations', () => {
    expect(formatCampaignDate('1918-00-10')).toBe('Unknown date')
    expect(formatCampaignDate('1918-13-10')).toBe('Unknown date')
    expect(formatCampaignDate('1918-01-00')).toBe('Unknown date')
    expect(formatCampaignDate('1918-01-32')).toBe('Unknown date')
    expect(formatCampaignDate('1918-04-31')).toBe('Unknown date')
    expect(formatCampaignDate('1918-06-31')).toBe('Unknown date')
    expect(formatCampaignDate('1918-09-31')).toBe('Unknown date')
    expect(formatCampaignDate('1918-11-31')).toBe('Unknown date')
    expect(formatCampaignDate('1918-04-30')).toBe('30 April 1918')
    expect(formatCampaignDate('1918-01-31')).toBe('31 January 1918')
    expect(formatCampaignDate('0000-01-01')).toBe('Unknown date')
  })

  test('rejects malformed and padded input', () => {
    const malformed = [
      '',
      ' ',
      '1918-4-3',
      '1918-04-3',
      '918-04-03',
      '1918/04/03',
      '1918.04.03',
      '19180403',
      '1918-04-03T00:00:00Z',
      ' 1918-04-03',
      '1918-04-03 ',
      '1918-04-03\n',
      '3 April 1918',
      'April 3, 1918',
      'YYYY-MM-DD',
      '1918-04-0x',
      '１９１８-０４-０３',
    ]
    for (const value of malformed) {
      expect(formatCampaignDate(value), value).toBe('Unknown date')
    }
  })

  test('returns Unknown date for missing input', () => {
    expect(formatCampaignDate(undefined as unknown as string)).toBe('Unknown date')
    expect(formatCampaignDate(null as unknown as string)).toBe('Unknown date')
  })

  test('never uses today as a fallback', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-28T23:30:00Z'))

    expect(formatCampaignDate('')).toBe('Unknown date')
    expect(formatCampaignDate('1918-02-29')).toBe('Unknown date')
    expect(formatCampaignDate('1918-04-03')).toBe('3 April 1918')
    expect(formatCampaignDate('1918-12-31')).toBe('31 December 1918')
  })
})
