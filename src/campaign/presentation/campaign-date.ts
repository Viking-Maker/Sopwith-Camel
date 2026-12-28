const UNKNOWN_DATE = 'Unknown date'

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

const ISO_DAY_PATTERN = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28
    case 4:
    case 6:
    case 9:
    case 11:
      return 30
    default:
      return 31
  }
}

/**
 * Formats a calendar day (YYYY-MM-DD) as a British-style campaign paper date,
 * for example "3 April 1918".
 *
 * The formatter reads the string as plain numbers only: it never consults the
 * device locale, time zone, current clock or campaign saves. Missing,
 * malformed and impossible days return "Unknown date" instead of falling
 * back to today.
 */
export function formatCampaignDate(isoDay: string): string {
  if (typeof isoDay !== 'string') return UNKNOWN_DATE

  const match = ISO_DAY_PATTERN.exec(isoDay)
  if (!match) return UNKNOWN_DATE

  const yearText = match[1] ?? ''
  const monthText = match[2] ?? ''
  const dayText = match[3] ?? ''
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)

  if (year < 1 || month < 1 || month > 12) return UNKNOWN_DATE
  if (day < 1 || day > daysInMonth(year, month)) return UNKNOWN_DATE

  const monthName = MONTH_NAMES[month - 1] ?? ''
  return `${day} ${monthName} ${yearText}`
}
