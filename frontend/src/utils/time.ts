import dayjs from 'dayjs'
import timezone from 'dayjs/plugin/timezone'
import utc from 'dayjs/plugin/utc'

dayjs.extend(utc)
dayjs.extend(timezone)

export const DISPLAY_TIMEZONE = 'Asia/Shanghai'

export function formatDateTime(value?: string | null): string {
  if (!value) return '—'
  const parsed = dayjs(value)
  return parsed.isValid()
    ? parsed.tz(DISPLAY_TIMEZONE).format('YYYY-MM-DD HH:mm')
    : '时间格式待核对'
}

export function formatDate(value?: string | null): string {
  if (!value) return '—'
  const parsed = dayjs(value)
  return parsed.isValid()
    ? parsed.tz(DISPLAY_TIMEZONE).format('YYYY-MM-DD')
    : '日期格式待核对'
}
