export function formatCurrency(amount: number) {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount)
}

export function formatDateTime(value: string | Date) {
  return new Date(value).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

export function formatDate(value: string | Date) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number)
    return new Date(year, month - 1, day).toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
  }
  return new Date(value).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

/** Khoảng ngày của kỳ thống kê "N ngày" tính cả hôm nay, ví dụ "24/11/2026 – 30/11/2026". */
export function rangeStart(days: number, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  start.setDate(start.getDate() - (days - 1))
  return start
}

export function formatRangeLabel(days: number, now = new Date()) {
  return `${formatDate(rangeStart(days, now))} – ${formatDate(now)}`
}

/** Date → "YYYY-MM-DD" theo giờ địa phương (giá trị cho <input type="date">). */
export function toDateInput(value: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
}

/** "YYYY-MM-DD" → Date 00:00 giờ địa phương. */
export function parseDateInput(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']
const UNITS = ['', ' nghìn', ' triệu', ' tỷ']

/** Đọc nhóm 3 chữ số; full = true khi phía trước còn nhóm khác (phải đọc đủ "không trăm", "lẻ"). */
function readTriple(n: number, full: boolean): string {
  const h = Math.floor(n / 100)
  const t = Math.floor((n % 100) / 10)
  const u = n % 10
  const parts: string[] = []
  if (h > 0 || full) parts.push(`${DIGITS[h]} trăm`)
  if (t > 1) {
    parts.push(`${DIGITS[t]} mươi`)
    if (u === 1) parts.push('mốt')
    else if (u === 5) parts.push('lăm')
    else if (u > 0) parts.push(DIGITS[u])
  } else if (t === 1) {
    parts.push('mười')
    if (u === 5) parts.push('lăm')
    else if (u > 0) parts.push(DIGITS[u])
  } else if (u > 0) {
    if (h > 0 || full) parts.push('lẻ')
    parts.push(DIGITS[u])
  }
  return parts.join(' ')
}

/** 1250000 → "Một triệu hai trăm năm mươi nghìn đồng". */
export function amountInWords(amount: number): string {
  let n = Math.round(Math.abs(amount))
  if (n === 0) return 'Không đồng'
  const groups: number[] = []
  while (n > 0) {
    groups.push(n % 1000)
    n = Math.floor(n / 1000)
  }
  const words: string[] = []
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]
    if (g === 0) continue
    words.push(readTriple(g, i < groups.length - 1) + UNITS[i % 4])
  }
  const text = words.join(' ').replace(/\s+/g, ' ').trim()
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} đồng`
}
