import { useState, type ReactNode } from 'react'
import { CalendarRange } from 'lucide-react'
import { formatDate, parseDateInput, rangeStart, toDateInput } from '@/lib/format'

const DAY = 86400000

/** Kỳ thống kê: một mốc có sẵn (7 / 30 / 90 ngày, tất cả...) hoặc khoảng tùy chọn từ ngày – đến ngày. */
export type Period = { kind: 'preset'; key: string } | { kind: 'custom'; from: string; to: string }

export type PeriodPreset = { key: string; label: string; days: number | null }

/** Khoảng thời gian [start, end) của kỳ; start = null nghĩa là không giới hạn ("Tất cả"). */
export function periodBounds(period: Period, presets: readonly PeriodPreset[], now = new Date()) {
  if (period.kind === 'custom') {
    const start = parseDateInput(period.from)
    const end = parseDateInput(period.to)
    end.setDate(end.getDate() + 1)
    return { start, end }
  }
  const days = presets.find((p) => p.key === period.key)?.days ?? null
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return { start: days === null ? null : rangeStart(days, now), end }
}

/** Nhãn hiển thị của kỳ, ví dụ "01/11/2026 – 30/11/2026" hoặc "Toàn bộ thời gian". */
export function periodLabel(period: Period, presets: readonly PeriodPreset[]) {
  const { start, end } = periodBounds(period, presets)
  if (!start) return 'Toàn bộ thời gian'
  return `${formatDate(start)} – ${formatDate(new Date(end.getTime() - DAY))}`
}

/** Chuỗi ngắn dùng cho tên file xuất, ví dụ "30-ngay" hoặc "2026-11-01_2026-11-30". */
export function periodSlug(period: Period, presets: readonly PeriodPreset[]) {
  if (period.kind === 'custom') return `${period.from}_${period.to}`
  const days = presets.find((p) => p.key === period.key)?.days
  return days ? `${days}-ngay` : 'tat-ca'
}

type Props = {
  presets: readonly PeriodPreset[]
  value: Period
  onChange: (period: Period) => void
  /** Số ngày tối đa của khoảng tùy chọn (nếu máy chủ giới hạn). */
  maxDays?: number
  label?: string
  extra?: ReactNode
}

export function PeriodFilter({ presets, value, onChange, maxDays, label = 'Kỳ thống kê', extra }: Props) {
  const today = toDateInput(new Date())
  const [open, setOpen] = useState(value.kind === 'custom')
  const [from, setFrom] = useState(value.kind === 'custom' ? value.from : toDateInput(rangeStart(30)))
  const [to, setTo] = useState(value.kind === 'custom' ? value.to : today)
  const [error, setError] = useState('')

  const apply = () => {
    if (!from || !to) return setError('Vui lòng chọn đủ ngày bắt đầu và ngày kết thúc.')
    if (from > to) return setError('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.')
    const days = Math.round((+parseDateInput(to) - +parseDateInput(from)) / DAY) + 1
    if (maxDays && days > maxDays) return setError(`Khoảng thống kê tối đa ${maxDays} ngày.`)
    setError('')
    onChange({ kind: 'custom', from, to })
  }

  const btn = (active: boolean) =>
    `h-9 rounded-xl px-4 text-sm font-medium ${
      active ? 'bg-blue-600 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:border-blue-400'
    }`

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {presets.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => {
              setOpen(false)
              setError('')
              onChange({ kind: 'preset', key: p.key })
            }}
            className={btn(value.kind === 'preset' && value.key === p.key)}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className={`inline-flex items-center gap-1.5 ${btn(value.kind === 'custom' || open)}`}
        >
          <CalendarRange className="h-4 w-4" /> Tùy chọn ngày
        </button>
        <span className="text-sm text-slate-500">
          {label}: <span className="font-semibold text-slate-700">{periodLabel(value, presets)}</span>
        </span>
        {extra}
      </div>
      {open && (
        <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
          <label className="text-sm text-slate-600">
            <span className="mb-1 block text-xs font-medium text-slate-500">Từ ngày</span>
            <input
              type="date"
              value={from}
              max={to || today}
              onChange={(e) => setFrom(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 focus:border-blue-500 focus:outline-none"
            />
          </label>
          <label className="text-sm text-slate-600">
            <span className="mb-1 block text-xs font-medium text-slate-500">Đến ngày</span>
            <input
              type="date"
              value={to}
              min={from || undefined}
              max={today}
              onChange={(e) => setTo(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 px-3 text-sm text-slate-700 focus:border-blue-500 focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={apply}
            className="h-9 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Áp dụng
          </button>
          {error && <p className="w-full text-sm text-red-600">{error}</p>}
        </div>
      )}
    </div>
  )
}
