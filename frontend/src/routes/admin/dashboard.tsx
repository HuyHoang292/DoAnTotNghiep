import { createFileRoute, Link } from '@tanstack/react-router'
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
import {
  ClipboardList,
  FileDown,
  FileText,
  Lock,
  LogIn,
  ShieldCheck,
  TriangleAlert,
  UserPlus,
  Users,
} from 'lucide-react'
import { getAdminStatsRequest } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime } from '@/lib/format'
import { exportPdfReport } from '@/lib/pdfReport'
import type { AdminStats } from '@/lib/types'
import { EmptyState, PageHeader, StatCard } from '@/components/ui'
import { PeriodFilter, periodLabel, periodSlug, type Period, type PeriodPreset } from '@/components/PeriodFilter'

export const Route = createFileRoute('/admin/dashboard')({
  component: AdminDashboard,
})

const RANGES: readonly PeriodPreset[] = [
  { key: '7', label: '7 ngày', days: 7 },
  { key: '30', label: '30 ngày', days: 30 },
  { key: '90', label: '90 ngày', days: 90 },
  { key: '365', label: '1 năm', days: 365 },
]
// Giới hạn khoảng tùy chọn của máy chủ (adminController.resolveRange)
const MAX_CUSTOM_DAYS = 366

const FAILURE_REASON_LABEL: Record<string, string> = {
  WRONG_PASSWORD: 'Sai mật khẩu',
  ACCOUNT_LOCKED: 'Tài khoản bị khóa',
  OTHER: 'Khác',
}

const ACTION_LABEL: Record<string, string> = {
  LOCK_USER: 'Khóa tài khoản',
  UNLOCK_USER: 'Mở khóa tài khoản',
  CREATE_OFFICER: 'Tạo tài khoản công an',
}

const ROLE_LABEL: Record<string, string> = {
  CITIZEN: 'Công dân',
  OFFICER: 'Công an',
  ADMIN: 'Quản trị viên',
}

function AdminDashboard() {
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [period, setPeriod] = useState<Period>({ kind: 'preset', key: '30' })
  const [exporting, setExporting] = useState(false)
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    getAdminStatsRequest(
      period.kind === 'custom' ? { from: period.from, to: period.to } : Number(period.key),
    )
      .then((data) => {
        if (!cancelled) {
          setStats(data)
          setError('')
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Không tải được thống kê.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [period])

  const loginChart = useMemo(
    () =>
      (stats?.logins.byDay ?? []).map((d) => {
        const [, m, day] = d.date.split('-')
        return { name: `${day}/${m}`, success: d.success, failed: d.failed }
      }),
    [stats],
  )

  const registrationChart = useMemo(
    () =>
      (stats?.registrations ?? []).map((r) => {
        const [y, m] = r.month.split('-')
        return { name: `${m}/${y.slice(2)}`, citizen: r.CITIZEN, officer: r.OFFICER }
      }),
    [stats],
  )

  if (loading && !stats) return <p className="text-sm text-slate-500">Đang tải thống kê hệ thống...</p>
  if (error && !stats) return <EmptyState title="Không tải được dữ liệu" description={error} />
  if (!stats) return null

  const { byRole, online } = stats.users
  const citizen = byRole.CITIZEN
  const officer = byRole.OFFICER
  const totalAccounts = citizen.total + officer.total + byRole.ADMIN.total
  const totalLocked = citizen.locked + officer.locked
  const totalLogins = stats.logins.success + stats.logins.failed
  const failRate = totalLogins ? Math.round((stats.logins.failed / totalLogins) * 100) : 0
  const newAccounts = citizen.newInRange + officer.newInRange
  const { LOCK_USER: locks, UNLOCK_USER: unlocks, CREATE_OFFICER: createdOfficers } = stats.adminActions
  const totalActions = locks + unlocks + createdOfficers
  const rangeText = periodLabel(period, RANGES)

  const statusPie = [
    { name: 'Công dân hoạt động', value: citizen.active, color: '#2563eb' },
    { name: 'Công dân bị khóa', value: citizen.locked, color: '#93c5fd' },
    { name: 'Công an hoạt động', value: officer.active, color: '#0f766e' },
    { name: 'Công an bị khóa', value: officer.locked, color: '#5eead4' },
  ].filter((s) => s.value > 0)

  const failurePie = Object.entries(stats.logins.failureReasons).map(([reason, value], i) => ({
    name: FAILURE_REASON_LABEL[reason] ?? reason,
    value,
    color: ['#dc2626', '#f59e0b', '#64748b'][i % 3],
  }))

  const exportPdf = async () => {
    setExporting(true)
    try {
      const roleRow = (label: string, r: typeof citizen) => [
        label,
        String(r.total),
        String(r.active),
        String(r.locked),
        String(r.neverChangedPassword),
        String(r.newInRange),
      ]
      await exportPdfReport({
        title: 'Báo cáo thống kê quản trị hệ thống',
        period: rangeText,
        exportedBy: user ? `${user.fullName} (Quản trị viên)` : undefined,
        filename: `thong-ke-he-thong-${periodSlug(period, RANGES)}.pdf`,
        sections: [
          {
            kind: 'summary',
            heading: '1. Tổng hợp chung',
            items: [
              ['Tổng số tài khoản', String(totalAccounts)],
              ['Tài khoản đang bị khóa', String(totalLocked)],
              ['Đang trực tuyến (công dân / công an)', `${online.CITIZEN} / ${online.OFFICER}`],
              ['Tài khoản mới trong kỳ', String(newAccounts)],
              ['Người dùng đăng nhập trong kỳ', String(stats.users.activeInRange)],
              ['Lượt đăng nhập thành công', String(stats.logins.success)],
              ['Lượt đăng nhập thất bại', `${stats.logins.failed} (${failRate}%)`],
              ['Thao tác quản trị trong kỳ', String(totalActions)],
              ['   – Khóa tài khoản', String(locks)],
              ['   – Mở khóa tài khoản', String(unlocks)],
              ['   – Tạo tài khoản công an', String(createdOfficers)],
            ],
          },
          {
            kind: 'table',
            heading: '2. Tài khoản theo vai trò',
            head: ['Vai trò', 'Tổng', 'Hoạt động', 'Bị khóa', 'Chưa đổi mật khẩu', 'Mới trong kỳ'],
            align: ['left', 'right', 'right', 'right', 'right', 'right'],
            rows: [
              roleRow('Công dân', citizen),
              roleRow('Công an', officer),
              roleRow('Quản trị viên', byRole.ADMIN),
            ],
          },
          {
            kind: 'table',
            heading: '3. Hoạt động đăng nhập theo ngày',
            head: ['Ngày', 'Thành công', 'Thất bại'],
            align: ['left', 'right', 'right'],
            widths: ['*', 90, 90],
            rows: stats.logins.byDay
              .filter((d) => d.success || d.failed)
              .map((d) => [formatDate(d.date), String(d.success), String(d.failed)]),
            empty: 'Không có lượt đăng nhập trong kỳ này.',
            note: 'Chỉ liệt kê các ngày có lượt đăng nhập.',
          },
          {
            kind: 'table',
            heading: '4. Nguyên nhân đăng nhập thất bại',
            head: ['Nguyên nhân', 'Số lượt'],
            align: ['left', 'right'],
            rows: failurePie.map((f) => [f.name, String(f.value)]),
            empty: 'Không có lượt đăng nhập thất bại.',
          },
          {
            kind: 'table',
            heading: '5. Năng suất xử lý vi phạm của cán bộ',
            head: ['Cán bộ', 'Số hiệu', 'Đã xử lý', 'Xác nhận', 'Bác bỏ'],
            align: ['left', 'left', 'right', 'right', 'right'],
            rows: stats.officerWork.map((o) => [
              o.fullName,
              o.badgeNumber || '—',
              String(o.total),
              String(o.total - o.rejected),
              String(o.rejected),
            ]),
            empty: 'Chưa có hồ sơ nào được xử lý trong kỳ này.',
          },
          {
            kind: 'table',
            heading: '6. Thao tác quản trị gần đây trong kỳ',
            head: ['Thời điểm', 'Người thực hiện', 'Thao tác', 'Tài khoản', 'Lý do'],
            widths: [72, 'auto', 'auto', '*', '*'],
            rows: stats.recentActions.map((a) => [
              a.createdAt ? formatDateTime(a.createdAt) : '',
              a.actorName ?? 'Hệ thống',
              ACTION_LABEL[a.action] ?? a.action,
              `${a.targetName ?? '—'}${a.targetRole ? ` (${ROLE_LABEL[a.targetRole] ?? a.targetRole})` : ''}`,
              a.reason ?? '',
            ]),
            empty: 'Không có thao tác quản trị nào trong kỳ này.',
          },
        ],
      })
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Không xuất được file PDF.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Thống kê hệ thống"
        description="Quản trị tài khoản: trạng thái tài khoản, hoạt động đăng nhập, thao tác quản trị và năng suất cán bộ. Số liệu vi phạm và thu phạt xem tại trang báo cáo của công an."
        actions={
          <div className="flex gap-2">
            <Link
              to="/admin/users"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
            >
              <Users className="h-4 w-4" /> Quản lý người dùng
            </Link>
            <button
              type="button"
              onClick={exportPdf}
              // Khi đang tải hoặc lỗi, số liệu trên màn hình chưa khớp với kỳ đang chọn
              disabled={exporting || loading || Boolean(error)}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-600 disabled:opacity-60"
            >
              <FileDown className="h-4 w-4" /> {exporting ? 'Đang tạo PDF...' : 'Xuất PDF'}
            </button>
          </div>
        }
      />

      <PeriodFilter
        presets={RANGES}
        value={period}
        onChange={setPeriod}
        maxDays={MAX_CUSTOM_DAYS}
        extra={
          <>
            {loading && <span className="text-xs text-slate-400">Đang cập nhật...</span>}
            {!loading && error && <span className="text-xs text-red-600">{error}</span>}
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Tổng tài khoản"
          value={totalAccounts}
          hint={`${online.CITIZEN + online.OFFICER} người đang trực tuyến`}
          icon={<Users className="h-5 w-5" />}
          tone="info"
        />
        <StatCard
          label="Công dân"
          value={citizen.total}
          hint={`${citizen.active} hoạt động · ${citizen.locked} bị khóa`}
          icon={<Users className="h-5 w-5" />}
          tone="default"
        />
        <StatCard
          label="Công an"
          value={officer.total}
          hint={`${officer.active} hoạt động · ${online.OFFICER} đang trực tuyến`}
          icon={<ShieldCheck className="h-5 w-5" />}
          tone="success"
        />
        <StatCard
          label="Tài khoản bị khóa"
          value={totalLocked}
          hint={`${citizen.neverChangedPassword + officer.neverChangedPassword} tài khoản chưa đổi mật khẩu`}
          icon={<Lock className="h-5 w-5" />}
          tone="danger"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Lượt đăng nhập trong kỳ"
          value={stats.logins.success}
          hint={`${stats.users.activeInRange} người dùng khác nhau`}
          icon={<LogIn className="h-5 w-5" />}
          tone="info"
        />
        <StatCard
          label="Đăng nhập thất bại"
          value={stats.logins.failed}
          hint={`${failRate}% tổng lượt đăng nhập`}
          icon={<TriangleAlert className="h-5 w-5" />}
          tone="pending"
        />
        <StatCard
          label="Tài khoản mới trong kỳ"
          value={newAccounts}
          hint={`${citizen.newInRange} công dân · ${officer.newInRange} công an`}
          icon={<UserPlus className="h-5 w-5" />}
          tone="default"
        />
        <StatCard
          label="Thao tác quản trị trong kỳ"
          value={totalActions}
          hint={`${locks} khóa · ${unlocks} mở khóa · ${createdOfficers} tạo cán bộ`}
          icon={<ClipboardList className="h-5 w-5" />}
          tone="success"
        />
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="font-semibold text-slate-900">Hoạt động đăng nhập theo ngày</h2>
        {totalLogins === 0 ? (
          <EmptyState title="Không có lượt đăng nhập trong kỳ này" />
        ) : (
          <div className="mt-3 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={loginChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" fontSize={12} minTickGap={16} />
                <YAxis allowDecimals={false} fontSize={12} />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="success" name="Thành công" stroke="#2563eb" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="failed" name="Thất bại" stroke="#dc2626" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <div className="grid gap-4 xl:grid-cols-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-2">
          <h2 className="font-semibold text-slate-900">Tài khoản mới theo tháng (12 tháng)</h2>
          <div className="mt-3 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={registrationChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" fontSize={12} />
                <YAxis allowDecimals={false} fontSize={12} />
                <Tooltip />
                <Legend />
                <Bar dataKey="citizen" name="Công dân" stackId="a" fill="#2563eb" />
                <Bar dataKey="officer" name="Công an" stackId="a" fill="#0f766e" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="font-semibold text-slate-900">Trạng thái tài khoản</h2>
          {statusPie.length === 0 ? (
            <EmptyState title="Chưa có tài khoản" />
          ) : (
            <div className="mt-3 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={statusPie} dataKey="value" nameKey="name" innerRadius={45} outerRadius={80} label>
                    {statusPie.map((s) => (
                      <Cell key={s.name} fill={s.color} />
                    ))}
                  </Pie>
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm xl:col-span-2">
          <h2 className="p-4 font-semibold text-slate-900">Năng suất xử lý vi phạm của cán bộ</h2>
          {stats.officerWork.length === 0 ? (
            <EmptyState title="Chưa có hồ sơ nào được xử lý trong kỳ này" />
          ) : (
            <div className="overflow-x-auto border-t border-slate-100">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Cán bộ</th>
                    <th className="px-4 py-3">Số hiệu</th>
                    <th className="px-4 py-3 text-right">Hồ sơ đã xử lý</th>
                    <th className="px-4 py-3 text-right">Xác nhận</th>
                    <th className="px-4 py-3 text-right">Bác bỏ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stats.officerWork.map((o) => (
                    <tr key={o.id}>
                      <td className="px-4 py-3 font-medium text-slate-900">{o.fullName}</td>
                      <td className="px-4 py-3 font-mono text-slate-600">{o.badgeNumber || '—'}</td>
                      <td className="px-4 py-3 text-right font-semibold">{o.total}</td>
                      <td className="px-4 py-3 text-right text-emerald-700">{o.total - o.rejected}</td>
                      <td className="px-4 py-3 text-right text-slate-500">{o.rejected}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="font-semibold text-slate-900">Nguyên nhân đăng nhập thất bại</h2>
          {failurePie.length === 0 ? (
            <EmptyState title="Không có lượt thất bại" />
          ) : (
            <div className="mt-3 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={failurePie} dataKey="value" nameKey="name" outerRadius={70} label>
                    {failurePie.map((s) => (
                      <Cell key={s.name} fill={s.color} />
                    ))}
                  </Pie>
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">Thao tác quản trị gần đây trong kỳ</h2>
          <FileText className="h-4 w-4 text-slate-400" />
        </div>
        {stats.recentActions.length === 0 ? (
          <EmptyState title="Không có thao tác quản trị nào trong kỳ này" />
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {stats.recentActions.map((a) => (
              <li key={a.id} className="flex flex-col gap-1 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-slate-900">
                    <span className="font-medium">{a.actorName ?? 'Hệ thống'}</span>{' '}
                    <span className="text-slate-500">{(ACTION_LABEL[a.action] ?? a.action).toLowerCase()}</span>{' '}
                    <span className="font-medium">{a.targetName ?? '—'}</span>
                    {a.targetRole && (
                      <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
                        {ROLE_LABEL[a.targetRole] ?? a.targetRole}
                      </span>
                    )}
                  </p>
                  {a.reason && <p className="truncate text-xs text-slate-400">Lý do: {a.reason}</p>}
                </div>
                <span className="shrink-0 text-xs text-slate-400">
                  {a.createdAt ? formatDateTime(a.createdAt) : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
