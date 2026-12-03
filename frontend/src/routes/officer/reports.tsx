import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { CircleDollarSign, FileDown, ShieldCheck, TrendingUp, TriangleAlert } from 'lucide-react'
import { getOfficerDashboard } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatCurrency, formatDateTime } from '@/lib/format'
import { exportPdfReport } from '@/lib/pdfReport'
import {
  VIOLATION_STATUS_LABEL,
  VIOLATION_TYPE_LABEL,
  type Camera,
  type Invoice,
  type Violation,
  type ViolationStatus,
  type ViolationType,
} from '@/lib/types'
import { EmptyState, PageHeader, StatCard } from '@/components/ui'
import { PeriodFilter, periodBounds, periodLabel, periodSlug, type Period, type PeriodPreset } from '@/components/PeriodFilter'

export const Route = createFileRoute('/officer/reports')({
  component: OfficerReports,
})

const COLORS = ['#2563eb', '#f59e0b', '#dc2626', '#16a34a', '#7c3aed', '#0891b2']
const RANGES: readonly PeriodPreset[] = [
  { key: '7', label: '7 ngày', days: 7 },
  { key: '30', label: '30 ngày', days: 30 },
  { key: '90', label: '90 ngày', days: 90 },
  { key: 'all', label: 'Tất cả', days: null },
]

const DAY = 86400000
// Kỳ dài hơn ngưỡng này thì biểu đồ diễn biến gộp theo tháng thay vì theo ngày
const MAX_DAILY_POINTS = 62

function dayKey(value: string | number) {
  const d = new Date(value)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

function monthKey(value: string | number) {
  const d = new Date(value)
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime()
}

function shortLabel(text: string, max = 22) {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function OfficerReports() {
  const [violations, setViolations] = useState<Violation[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [cameras, setCameras] = useState<Camera[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [period, setPeriod] = useState<Period>({ kind: 'preset', key: '30' })
  const [exporting, setExporting] = useState(false)
  const { user } = useAuth()

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const dash = await getOfficerDashboard()
        if (cancelled) return
        setViolations(dash.violations ?? [])
        setInvoices(dash.invoices ?? [])
        setCameras(dash.cameras ?? [])
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Không tải được dữ liệu.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const { from, to } = useMemo(() => {
    const b = periodBounds(period, RANGES)
    return { from: b.start ? +b.start : 0, to: +b.end }
  }, [period])
  const within = (value: string | null | undefined) => {
    if (!value) return from === 0 // "Tất cả": giữ cả bản ghi thiếu ngày
    const t = +new Date(value)
    return t >= from && t < to
  }
  const vList = useMemo(() => violations.filter((v) => within(v.detectedAt)), [violations, from, to])
  const iList = useMemo(
    () => invoices.filter((i) => i.status !== 'CANCELLED' && within(i.issueDate ?? null)),
    [invoices, from, to],
  )
  const paid = iList.filter((i) => i.status === 'PAID')
  const unpaid = iList.filter((i) => i.status === 'UNPAID' || i.status === 'OVERDUE')
  const revenue = paid.reduce((s, i) => s + i.amount, 0)
  const outstanding = unpaid.reduce((s, i) => s + i.amount, 0)
  const rejected = vList.filter((v) => v.status === 'REJECTED').length
  // Độ chính xác AI: trong các hồ sơ AI đã được cán bộ xem xét, bao nhiêu % được xác nhận
  const aiReviewed = vList.filter((v) => (v.source ?? 'AI') === 'AI' && v.status !== 'AI_PENDING')
  const aiConfirmed = aiReviewed.filter((v) => v.status !== 'REJECTED').length
  const accuracy = aiReviewed.length ? Math.round((aiConfirmed / aiReviewed.length) * 100) : 0
  const collectRate = iList.length ? Math.round((paid.length / iList.length) * 100) : 0

  // Kỳ ngắn: từng ngày (đủ mọi ngày, kể cả ngày không có vi phạm); kỳ dài hoặc "Tất cả": gộp theo tháng
  const lastDay = Math.min(to, dayKey(Date.now()) + DAY)
  const daily = from > 0 && (lastDay - from) / DAY <= MAX_DAILY_POINTS
  const byDay = useMemo(() => {
    const map = new Map<number, { violations: number; paid: number }>()
    const keyOf = daily ? dayKey : monthKey
    if (daily) {
      for (let t = from; t < lastDay; t += DAY) map.set(dayKey(t), { violations: 0, paid: 0 })
    } else if (from > 0) {
      for (let t = monthKey(from); t < lastDay; t = new Date(new Date(t).setMonth(new Date(t).getMonth() + 1)).getTime()) {
        map.set(t, { violations: 0, paid: 0 })
      }
    }
    const bump = (key: number, field: 'violations' | 'paid') => {
      const cur = map.get(key) ?? { violations: 0, paid: 0 }
      cur[field] += 1
      map.set(key, cur)
    }
    vList.forEach((v) => bump(keyOf(v.detectedAt), 'violations'))
    paid.forEach((i) => i.paidAt && within(i.paidAt) && bump(keyOf(i.paidAt), 'paid'))
    return [...map.entries()]
      .sort(([a], [b]) => a - b)
      .map(([key, v]) => ({
        name: daily
          ? new Date(key).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
          : new Date(key).toLocaleDateString('vi-VN', { month: '2-digit', year: 'numeric' }),
        ...v,
      }))
  }, [vList, paid, from, to, daily, lastDay])
  const hasTrend = byDay.some((d) => d.violations > 0 || d.paid > 0)
  const rangeText = periodLabel(period, RANGES)
  const byType = useMemo(
    () =>
      (Object.keys(VIOLATION_TYPE_LABEL) as ViolationType[]).map((t) => {
        const list = vList.filter((v) => v.violationType === t)
        const amount = list.reduce((s, v) => {
          const inv = iList.find((i) => i.violationId === v.id)
          return s + (inv?.amount ?? 0)
        }, 0)
        return { type: t, name: VIOLATION_TYPE_LABEL[t], value: list.length, amount }
      }),
    [vList, iList],
  )
  const byLocation = useMemo(
    () =>
      cameras
        .map((c) => ({
          name: shortLabel(c.locationName),
          value: vList.filter((v) => v.cameraId === c.id).length,
        }))
        .filter((c) => c.value > 0)
        .sort((a, b) => b.value - a.value)
        .slice(0, 8),
    [cameras, vList],
  )
  const exportPdf = async () => {
    setExporting(true)
    try {
      const pct = (n: number) => `${vList.length ? Math.round((n / vList.length) * 100) : 0}%`
      const cameraName = new Map(cameras.map((c) => [c.id, c.locationName]))
      const locations = cameras
        .map((c) => ({ name: c.locationName, value: vList.filter((v) => v.cameraId === c.id).length }))
        .filter((c) => c.value > 0)
        .sort((a, b) => b.value - a.value)
      const statusCounts = (Object.keys(VIOLATION_STATUS_LABEL) as ViolationStatus[])
        .map((s) => [VIOLATION_STATUS_LABEL[s], vList.filter((v) => v.status === s).length] as const)
        .filter(([, n]) => n > 0)
      const detail = [...vList].sort((a, b) => +new Date(b.detectedAt) - +new Date(a.detectedAt))
      await exportPdfReport({
        title: 'Báo cáo thống kê vi phạm giao thông',
        period: rangeText,
        exportedBy: user ? `${user.fullName}${user.badgeNumber ? ` (số hiệu ${user.badgeNumber})` : ''}` : undefined,
        filename: `bao-cao-vi-pham-${periodSlug(period, RANGES)}.pdf`,
        sections: [
          {
            kind: 'summary',
            heading: '1. Tổng hợp chung',
            items: [
              ['Tổng số vi phạm ghi nhận', String(vList.length)],
              ...statusCounts.map(([label, n]) => [`   – ${label}`, String(n)] as [string, string]),
              ['Tỷ lệ AI nhận diện chính xác', `${accuracy}% (${aiConfirmed}/${aiReviewed.length} hồ sơ AI được xác nhận)`],
              ['Số biên lai đã lập', String(iList.length)],
              ['Biên lai đã nộp phạt', String(paid.length)],
              ['Số tiền đã thu', formatCurrency(revenue)],
              ['Số tiền chưa thu', formatCurrency(outstanding)],
              ['Tỷ lệ thu nộp', `${collectRate}%`],
            ],
          },
          {
            kind: 'table',
            heading: `2. Diễn biến vi phạm và thu phạt (${daily ? 'theo ngày' : 'theo tháng'})`,
            head: [daily ? 'Ngày' : 'Tháng', 'Vi phạm', 'Biên lai đã nộp'],
            align: ['left', 'right', 'right'],
            widths: ['*', 90, 110],
            rows: byDay.filter((d) => !daily || d.violations || d.paid).map((d) => [d.name, String(d.violations), String(d.paid)]),
            note: daily ? 'Chỉ liệt kê các ngày có phát sinh vi phạm hoặc nộp phạt.' : undefined,
          },
          {
            kind: 'table',
            heading: '3. Tổng hợp theo loại vi phạm',
            head: ['Loại vi phạm', 'Số vụ', 'Tỷ trọng', 'Tiền phạt theo biên lai'],
            align: ['left', 'right', 'right', 'right'],
            rows: byType.map((t) => [t.name, String(t.value), pct(t.value), formatCurrency(t.amount)]),
          },
          {
            kind: 'table',
            heading: '4. Tổng hợp theo địa điểm',
            head: ['Địa điểm camera', 'Số vụ', 'Tỷ trọng'],
            align: ['left', 'right', 'right'],
            rows: locations.map((l) => [l.name, String(l.value), pct(l.value)]),
          },
          {
            kind: 'table',
            heading: `5. Danh sách vi phạm trong kỳ (${detail.length} hồ sơ)`,
            head: ['STT', 'Biển số', 'Loại vi phạm', 'Địa điểm', 'Thời điểm', 'Trạng thái'],
            widths: [24, 62, '*', '*', 70, 66],
            align: ['center'],
            rows: detail.map((v, i) => [
              String(i + 1),
              v.correctedPlateText || v.licensePlate || v.detectedPlateText,
              VIOLATION_TYPE_LABEL[v.violationType] ?? v.violationType,
              v.cameraLocation ?? cameraName.get(v.cameraId) ?? '—',
              formatDateTime(v.detectedAt),
              VIOLATION_STATUS_LABEL[v.status] ?? v.status,
            ]),
          },
        ],
      })
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Không xuất được file PDF.')
    } finally {
      setExporting(false)
    }
  }
  if (loading) return <p className="text-sm text-slate-500">Đang tải dữ liệu báo cáo...</p>
  if (error) return <EmptyState title="Không tải được dữ liệu" description={error} />
  const pieData = byType.filter((t) => t.value > 0)
  return (
    <>
      <PageHeader
        title="Báo cáo thống kê"
        description="Phân tích tình hình vi phạm giao thông và kết quả xử phạt."
        actions={
          <button
            type="button"
            onClick={exportPdf}
            disabled={exporting}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-600 disabled:opacity-60"
          >
            <FileDown className="h-4 w-4" /> {exporting ? 'Đang tạo PDF...' : 'Xuất PDF'}
          </button>
        }
      />
      <PeriodFilter presets={RANGES} value={period} onChange={setPeriod} label="Kỳ báo cáo" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Vi phạm ghi nhận"
          value={vList.length}
          hint={`${rejected} bị từ chối`}
          icon={<TriangleAlert className="h-5 w-5" />}
          tone="danger"
        />
        <StatCard
          label="Tỷ lệ AI chính xác"
          value={`${accuracy}%`}
          hint={`${aiConfirmed}/${aiReviewed.length} hồ sơ AI được xác nhận`}
          icon={<ShieldCheck className="h-5 w-5" />}
          tone="info"
        />
        <StatCard
          label="Đã thu phạt"
          value={formatCurrency(revenue)}
          hint={`${paid.length} biên lai đã nộp`}
          icon={<CircleDollarSign className="h-5 w-5" />}
          tone="success"
        />
        <StatCard
          label="Tỷ lệ thu nộp"
          value={`${collectRate}%`}
          hint={`Còn ${formatCurrency(outstanding)} chưa thu`}
          icon={<TrendingUp className="h-5 w-5" />}
          tone="pending"
        />
      </div>
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="font-semibold text-slate-900">
          Diễn biến vi phạm và thu phạt{' '}
          <span className="text-sm font-normal text-slate-500">({daily ? 'theo ngày' : 'theo tháng'})</span>
        </h2>
        {!hasTrend ? (
          <EmptyState title="Không có dữ liệu trong kỳ này" />
        ) : (
          <div className="mt-3 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={byDay}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" fontSize={12} minTickGap={16} />
                <YAxis allowDecimals={false} fontSize={12} />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="violations" name="Vi phạm" stroke="#dc2626" strokeWidth={2} />
                <Line type="monotone" dataKey="paid" name="Biên lai đã nộp" stroke="#16a34a" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
      <div className="grid gap-4 xl:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="font-semibold text-slate-900">Cơ cấu loại vi phạm</h2>
          {pieData.length === 0 ? (
            <EmptyState title="Không có dữ liệu trong kỳ này" />
          ) : (
            <div className="mt-3 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieData} dataKey="value" nameKey="name" outerRadius={80} label>
                    {pieData.map((t) => (
                      <Cell key={t.type} fill={COLORS[byType.findIndex((x) => x.type === t.type) % COLORS.length]} />
                    ))}
                  </Pie>
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="font-semibold text-slate-900">Địa điểm nhiều vi phạm</h2>
          {byLocation.length === 0 ? (
            <EmptyState title="Không có dữ liệu trong kỳ này" />
          ) : (
            <div className="mt-3 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byLocation} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" allowDecimals={false} fontSize={12} />
                  <YAxis type="category" dataKey="name" width={160} fontSize={11} />
                  <Tooltip />
                  <Bar dataKey="value" name="Vi phạm" fill="#2563eb" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <h2 className="p-4 font-semibold text-slate-900">Bảng tổng hợp theo loại vi phạm</h2>
        <div className="overflow-x-auto border-t border-slate-100">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Loại vi phạm</th>
                <th className="px-4 py-3">Số vụ</th>
                <th className="px-4 py-3">Tỷ trọng</th>
                <th className="px-4 py-3 text-right">Tiền phạt theo biên lai</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {byType.map((t) => (
                <tr key={t.type}>
                  <td className="px-4 py-3 text-slate-900">{t.name}</td>
                  <td className="px-4 py-3">{t.value}</td>
                  <td className="px-4 py-3">{vList.length ? Math.round((t.value / vList.length) * 100) : 0}%</td>
                  <td className="px-4 py-3 text-right font-medium">{formatCurrency(t.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
