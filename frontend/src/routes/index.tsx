import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import {
  AlertTriangle,
  BadgeCheck,
  CalendarClock,
  Camera,
  CheckCircle2,
  Loader2,
  LogIn,
  MapPin,
  PartyPopper,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { publicLookupRequest } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format'
import { VIOLATION_TYPE_LABEL, type PublicLookupResult, type PublicViolation } from '@/lib/types'
import { cn } from '@/lib/cn'

export const Route = createFileRoute('/')({
  component: HomePage,
})

const VEHICLE_TYPE_LABEL: Record<string, string> = {
  CAR: 'Ô tô',
  MOTORBIKE: 'Xe máy',
  TRUCK: 'Xe tải',
  BUS: 'Xe khách',
  OTHER: 'Khác',
}

const PLATE_PATTERN = /^[0-9]{2}[A-Z][A-Z0-9]{0,2}[0-9]{4,6}$/

function dashboardPath(role: string) {
  if (role === 'CITIZEN') return '/citizen/dashboard' as const
  if (role === 'ADMIN') return '/admin/dashboard' as const
  return '/officer/dashboard' as const
}

function HomePage() {
  const { user } = useAuth()
  const [plate, setPlate] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<PublicLookupResult | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    const key = plate.toUpperCase().replace(/[\s.-]/g, '')
    if (!PLATE_PATTERN.test(key)) {
      setResult(null)
      setError('Biển số không hợp lệ. Ví dụ: 51A-602.16 hoặc 75G1-076.82')
      return
    }
    setLoading(true)
    try {
      setResult(await publicLookupRequest(plate.trim()))
    } catch (err) {
      setResult(null)
      setError(err instanceof Error ? err.message : 'Không tra cứu được, vui lòng thử lại.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Hero */}
      <div className="relative overflow-hidden bg-slate-950 pb-28">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_#1d4ed8_0%,_transparent_50%),radial-gradient(circle_at_bottom_right,_#0f172a_0%,_#020617_60%)]" />

        <header className="relative mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
          <Link to="/" className="flex items-center gap-2 text-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <span className="text-sm font-bold tracking-wide sm:text-base">CSGT AI TRAFFIC</span>
          </Link>
          {user ? (
            <Link
              to={dashboardPath(user.role)}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 shadow hover:bg-blue-50"
            >
              <span className="hidden max-w-[10rem] truncate sm:inline">{user.fullName}</span>
              <span className="sm:hidden">Vào hệ thống</span>
              <LogIn className="h-4 w-4" />
            </Link>
          ) : (
            <Link
              to="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 shadow hover:bg-blue-50"
            >
              <LogIn className="h-4 w-4" />
              Đăng nhập
            </Link>
          )}
        </header>

        <div className="relative mx-auto max-w-2xl px-4 pt-10 text-center sm:pt-16">
          <h1 className="text-2xl font-bold text-white sm:text-4xl">Tra cứu phạt nguội</h1>
          <p className="mt-3 text-sm text-slate-300 sm:text-base">
            Nhập biển số xe để kiểm tra các lỗi vi phạm giao thông được camera AI ghi nhận và đã được cơ quan chức năng
            xác minh.
          </p>

          <form
            onSubmit={handleSubmit}
            className="mt-8 flex flex-col gap-2 rounded-2xl bg-white p-2 shadow-2xl sm:flex-row"
          >
            <div className="flex flex-1 items-center gap-2 rounded-xl px-3">
              <Search className="h-5 w-5 shrink-0 text-slate-400" />
              <input
                value={plate}
                onChange={(e) => setPlate(e.target.value.toUpperCase())}
                placeholder="Nhập biển số, ví dụ 51A-602.16"
                maxLength={15}
                autoFocus
                className="h-12 w-full bg-transparent font-mono text-lg font-semibold uppercase tracking-wider text-slate-900 outline-none placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400"
              />
              {plate && (
                <button
                  type="button"
                  onClick={() => {
                    setPlate('')
                    setResult(null)
                    setError('')
                  }}
                  aria-label="Xoá biển số"
                >
                  <X className="h-4 w-4 text-slate-400" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 font-semibold text-white hover:bg-blue-700 disabled:bg-blue-400"
            >
              {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Search className="h-5 w-5" />}
              Kiểm tra vi phạm
            </button>
          </form>
          {error && <p className="mt-3 text-sm font-medium text-red-300">{error}</p>}
        </div>
      </div>

      {/* Kết quả */}
      <main className="relative mx-auto -mt-16 max-w-3xl px-4 pb-16">
        {result ? <LookupResult result={result} /> : <Intro />}
      </main>

      <footer className="border-t border-slate-200 py-6 text-center text-xs text-slate-500">
        Hệ thống xử lý vi phạm giao thông bằng AI · Kết quả tra cứu chỉ mang tính tham khảo
      </footer>
    </div>
  )
}

function LookupResult({ result }: { result: PublicLookupResult }) {
  if (result.total === 0) {
    return (
      <section className="rounded-2xl border border-emerald-200 bg-white p-8 text-center shadow-card">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
          <PartyPopper className="h-8 w-8" />
        </div>
        <h2 className="mt-4 text-xl font-bold text-slate-900">Chúc mừng!</h2>
        <p className="mt-1 text-slate-600">
          Phương tiện <span className="plate text-sm">{result.plate}</span> không có lỗi phạt nguội.
        </p>
        <p className="mt-3 text-sm text-slate-500">Hãy tiếp tục chấp hành tốt luật giao thông nhé.</p>
      </section>
    )
  }

  const allResolved = result.unresolved === 0

  return (
    <section className="space-y-3">
      <div
        className={cn(
          'flex items-start gap-3 rounded-2xl border bg-white p-5 shadow-card',
          allResolved ? 'border-emerald-200' : 'border-red-200',
        )}
      >
        <div
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-full',
            allResolved ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600',
          )}
        >
          {allResolved ? <CheckCircle2 className="h-6 w-6" /> : <AlertTriangle className="h-6 w-6" />}
        </div>
        <div className="min-w-0">
          <h2 className="font-bold text-slate-900">
            Biển số <span className="plate text-sm">{result.plate}</span>
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {allResolved ? (
              <>Có {result.total} vi phạm, tất cả đã nộp phạt. Không còn lỗi phạt nguội cần xử lý.</>
            ) : (
              <>
                Có <b className="text-red-600">{result.unresolved}</b> vi phạm chưa xử lý
                {result.total > result.unresolved && <> (tổng {result.total} vi phạm)</>}. Chủ phương tiện đăng nhập để
                xem chi tiết và nộp phạt trực tuyến.
              </>
            )}
          </p>
        </div>
      </div>

      {result.violations.map((v) => (
        <ViolationCard key={v.id} v={v} />
      ))}

      {!allResolved && (
        <div className="rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-800">
          Nộp phạt trực tuyến qua VietQR sau khi đăng nhập bằng số CCCD, hoặc nộp trực tiếp tại cơ quan CSGT.{' '}
          <Link to="/login" className="font-semibold underline">
            Đăng nhập ngay
          </Link>
        </div>
      )}
    </section>
  )
}

function ViolationCard({ v }: { v: PublicViolation }) {
  const status = v.resolved
    ? { label: 'Đã xử phạt', cls: 'bg-emerald-100 text-emerald-800' }
    : v.invoice?.status === 'OVERDUE'
      ? { label: 'Quá hạn nộp', cls: 'bg-red-100 text-red-800' }
      : v.invoice
        ? { label: 'Chưa nộp phạt', cls: 'bg-amber-100 text-amber-800' }
        : { label: 'Chưa xử phạt', cls: 'bg-amber-100 text-amber-800' }

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col sm:flex-row">
        {v.evidenceImageUrl && (
          <a
            href={v.evidenceImageUrl}
            target="_blank"
            rel="noreferrer"
            className="block shrink-0 bg-slate-100 sm:w-56"
            title="Xem ảnh bằng chứng"
          >
            <img src={v.evidenceImageUrl} alt="Ảnh bằng chứng vi phạm" className="h-44 w-full object-cover sm:h-full" />
          </a>
        )}
        <div className="flex-1 space-y-3 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-semibold text-slate-900">
                {VIOLATION_TYPE_LABEL[v.violationType] ?? v.violationTitle ?? v.violationType}
              </h3>
              {v.violationTitle && v.violationTitle !== VIOLATION_TYPE_LABEL[v.violationType] && (
                <p className="text-xs text-slate-500">{v.violationTitle}</p>
              )}
            </div>
            <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', status.cls)}>{status.label}</span>
          </div>

          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <Info icon={<CalendarClock className="h-4 w-4" />} label="Thời gian">
              {v.detectedAt ? formatDateTime(v.detectedAt) : '—'}
            </Info>
            <Info icon={<MapPin className="h-4 w-4" />} label="Địa điểm">
              {v.location || '—'}
            </Info>
            <Info icon={<Camera className="h-4 w-4" />} label="Phương tiện">
              {[v.vehicleType ? VEHICLE_TYPE_LABEL[v.vehicleType] ?? v.vehicleType : null, v.vehicleColor]
                .filter(Boolean)
                .join(' · ') || '—'}
            </Info>
            <Info icon={<BadgeCheck className="h-4 w-4" />} label="Mức phạt">
              {v.amount != null ? <b>{formatCurrency(v.amount)}</b> : '—'}
            </Info>
          </dl>

          {v.invoice && (
            <p className="text-xs text-slate-500">
              Biên lai <span className="font-mono font-semibold text-slate-700">{v.invoice.invoiceCode}</span>
              {v.resolved && v.invoice.paidAt
                ? ` · đã nộp lúc ${formatDateTime(v.invoice.paidAt)}`
                : v.invoice.dueDate
                  ? ` · hạn nộp ${formatDate(v.invoice.dueDate)}`
                  : ''}
            </p>
          )}
        </div>
      </div>
    </article>
  )
}

function Info({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <span className="mt-0.5 text-slate-400">{icon}</span>
      <div className="min-w-0">
        <dt className="text-xs text-slate-500">{label}</dt>
        <dd className="text-slate-900">{children}</dd>
      </div>
    </div>
  )
}

function Intro() {
  const steps = [
    { title: 'Nhập biển số', desc: 'Có hoặc không có dấu gạch, dấu chấm đều được.' },
    { title: 'Kiểm tra vi phạm', desc: 'Hệ thống tìm các lỗi đã được cán bộ xác minh.' },
    { title: 'Đăng nhập để nộp phạt', desc: 'Chủ xe đăng nhập bằng CCCD để xem biên lai và nộp qua VietQR.' },
  ]
  return (
    <section className="grid gap-3 sm:grid-cols-3">
      {steps.map((s, i) => (
        <div key={s.title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white">
            {i + 1}
          </span>
          <h3 className="mt-3 font-semibold text-slate-900">{s.title}</h3>
          <p className="mt-1 text-sm text-slate-500">{s.desc}</p>
        </div>
      ))}
    </section>
  )
}
