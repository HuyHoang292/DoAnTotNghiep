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
  Car,
  CircleDollarSign,
  Download,
  FileText,
  Lock,
  LogIn,
  ShieldCheck,
  TriangleAlert,
  Users,
} from 'lucide-react'
import { getAdminStatsRequest } from '@/lib/api'
import { formatCurrency, formatDateTime, formatRangeLabel } from '@/lib/format'
import type { AdminStats } from '@/lib/types'
import { EmptyState, PageHeader, StatCard } from '@/components/ui'

export const Route = createFileRoute('/admin/dashboard')({
  component: AdminDashboard,
})

const RANGES = [
  { key: 7, label: '7 ngày' },
  { key: 30, label: '30 ngày' },
  { key: 90, label: '90 ngày' },
  { key: 365, label: '1 năm' },
] as const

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
  const [range, setRange] = useState<number>(30)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    getAdminStatsRequest(range)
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
  }, [range])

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

  const exportCsv = () => {
    const rows: string[][] = [
      ['Chỉ tiêu', 'Giá trị'],
      ['Kỳ thống kê', `${RANGES.find((r) => r.key === range)?.label ?? ''} (${formatRangeLabel(range)})`],
      ['Tổng tài khoản', String(totalAccounts)],
      ['Công dân (hoạt động / bị khóa)', `${citizen.active} / ${citizen.locked}`],
      ['Công an (hoạt động / bị khóa)', `${officer.active} / ${officer.locked}`],
      ['Người dùng đăng nhập trong kỳ', String(stats.users.activeInRange)],
      ['Lượt đăng nhập thành công', String(stats.logins.success)],
      ['Lượt đăng nhập thất bại', String(stats.logins.failed)],
      ['Phương tiện', String(stats.system.vehicles)],
      ['Vi phạm', String(stats.system.violations)],
      ['Biên lai', String(stats.system.invoices)],
      ['Đã thu (đ)', String(stats.system.paidAmount)],
      [],
      ['Cán bộ', 'Số hiệu', 'Hồ sơ đã xử lý', 'Bác bỏ'],
      ...stats.officerWork.map((o) => [o.fullName, o.badgeNumber ?? '', String(o.total), String(o.rejected)]),
    ]
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `thong-ke-he-thong-${range}-ngay.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <PageHeader
        title="Thống kê hệ thống"
        description="Tổng quan tài khoản, hoạt động đăng nhập và năng suất xử lý của cán bộ."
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
              onClick={exportCsv}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-600"
            >
              <Download className="h-4 w-4" /> Xuất CSV
            </button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        {RANGES.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={() => setRange(r.key)}
            className={`h-9 rounded-xl px-4 text-sm font-medium ${
              range === r.key
                ? 'bg-blue-600 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:border-blue-400'
            }`}
          >
            {r.label}
          </button>
        ))}
        <span className="text-sm text-slate-500">
          Kỳ thống kê: <span className="font-semibold text-slate-700">{formatRangeLabel(range)}</span>
        </span>
        {loading && <span className="text-xs text-slate-400">Đang cập nhật...</span>}
      </div>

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
          label="Phương tiện · Vi phạm"
          value={`${stats.system.vehicles} · ${stats.system.violations}`}
          hint={`${stats.system.invoices} biên lai đã lập`}
          icon={<Car className="h-5 w-5" />}
          tone="default"
        />
        <StatCard
          label="Tổng tiền phạt đã thu"
          value={formatCurrency(stats.system.paidAmount)}
          icon={<CircleDollarSign className="h-5 w-5" />}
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
          <h2 className="font-semibold text-slate-900">Thao tác quản trị gần đây</h2>
          <FileText className="h-4 w-4 text-slate-400" />
        </div>
        {stats.recentActions.length === 0 ? (
          <EmptyState title="Chưa có thao tác nào" />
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
