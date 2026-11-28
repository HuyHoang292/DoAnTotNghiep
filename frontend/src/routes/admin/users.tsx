import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Loader2, Lock, LockOpen, Plus, Search, ShieldCheck, UserCheck, Users, X } from 'lucide-react'
import {
  createOfficerRequest,
  getAdminUserLoginHistoryRequest,
  listAdminUsersRequest,
  updateUserStatusRequest,
} from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime } from '@/lib/format'
import type { AdminUser, LoginHistoryEntry, UserRole } from '@/lib/types'
import { EmptyState, Modal, PageHeader, StatCard } from '@/components/ui'

export const Route = createFileRoute('/admin/users')({
  component: AdminUsers,
})

const inputClass =
  'h-10 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100'

const ROLE_TABS: { key: 'ALL' | UserRole; label: string }[] = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'OFFICER', label: 'Công an' },
  { key: 'CITIZEN', label: 'Công dân' },
  { key: 'ADMIN', label: 'Quản trị viên' },
]

const ROLE_LABEL: Record<UserRole, string> = {
  CITIZEN: 'Công dân',
  OFFICER: 'Công an',
  ADMIN: 'Quản trị viên',
}

const ROLE_STYLE: Record<UserRole, string> = {
  CITIZEN: 'bg-blue-50 text-blue-700',
  OFFICER: 'bg-teal-50 text-teal-700',
  ADMIN: 'bg-violet-50 text-violet-700',
}

const FAILURE_REASON_LABEL: Record<string, string> = {
  WRONG_PASSWORD: 'Sai mật khẩu',
  ACCOUNT_LOCKED: 'Tài khoản bị khóa',
}

const PAGE_SIZE = 10

function AdminUsers() {
  const { user: me } = useAuth()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [roleTab, setRoleTab] = useState<'ALL' | UserRole>('ALL')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'LOCKED'>('ALL')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [viewing, setViewing] = useState<AdminUser | null>(null)
  const [statusTarget, setStatusTarget] = useState<AdminUser | null>(null)
  const [creating, setCreating] = useState(false)

  const load = async () => {
    const res = await listAdminUsersRequest()
    setUsers(res.users ?? [])
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        await load()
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

  const counts = useMemo(() => {
    const officers = users.filter((u) => u.role === 'OFFICER')
    const citizens = users.filter((u) => u.role === 'CITIZEN')
    return {
      officers: officers.length,
      officersOnline: officers.filter((u) => u.isOnline).length,
      citizens: citizens.length,
      citizensOnline: citizens.filter((u) => u.isOnline).length,
      locked: users.filter((u) => u.status !== 'ACTIVE').length,
      suspicious: users.filter((u) => (u.failedLogins7d ?? 0) >= 3).length,
    }
  }, [users])

  const filtered = useMemo(() => {
    const keyword = q.trim().toLowerCase()
    return users.filter((u) => {
      if (roleTab !== 'ALL' && u.role !== roleTab) return false
      if (statusFilter === 'ACTIVE' && u.status !== 'ACTIVE') return false
      if (statusFilter === 'LOCKED' && u.status === 'ACTIVE') return false
      if (!keyword) return true
      return [u.fullName, u.nationalId, u.phone, u.email, u.badgeNumber]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(keyword))
    })
  }, [users, roleTab, statusFilter, q])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const rows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  if (loading) return <p className="text-sm text-slate-500">Đang tải danh sách người dùng...</p>
  if (error) return <EmptyState title="Không tải được dữ liệu" description={error} />

  const canChangeStatus = (u: AdminUser) => u.role !== 'ADMIN' && u.id !== me?.id

  return (
    <>
      <PageHeader
        title="Quản lý người dùng"
        description="Tạo tài khoản công an, khóa hoặc mở khóa tài khoản công an và công dân."
        actions={
          <button
            type="button"
            onClick={() => {
              setCreating(true)
              setNotice('')
            }}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            Tạo tài khoản công an
          </button>
        }
      />

      {notice && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Đóng thông báo">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Công an"
          value={counts.officers}
          hint={`${counts.officersOnline} đang trực tuyến`}
          icon={<ShieldCheck className="h-5 w-5" />}
          tone="success"
        />
        <StatCard
          label="Công dân"
          value={counts.citizens}
          hint={`${counts.citizensOnline} đang trực tuyến`}
          icon={<Users className="h-5 w-5" />}
          tone="info"
        />
        <StatCard
          label="Tài khoản bị khóa"
          value={counts.locked}
          icon={<Lock className="h-5 w-5" />}
          tone="danger"
        />
        <StatCard
          label="Đăng nhập sai nhiều lần"
          value={counts.suspicious}
          hint="≥ 3 lần thất bại trong 7 ngày"
          icon={<UserCheck className="h-5 w-5" />}
          tone="pending"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {ROLE_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setRoleTab(t.key)
              setPage(1)
            }}
            className={`h-9 rounded-xl px-4 text-sm font-medium ${
              roleTab === t.key
                ? 'bg-blue-600 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:border-blue-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:flex-row sm:items-center">
        <div className="flex flex-1 items-center gap-2 px-2">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(1)
            }}
            placeholder="Tìm theo họ tên, CCCD, số điện thoại, email, số hiệu..."
            className="flex-1 bg-transparent py-1 text-sm outline-none placeholder:text-slate-400"
          />
          {q && (
            <button
              type="button"
              onClick={() => {
                setQ('')
                setPage(1)
              }}
            >
              <X className="h-4 w-4 text-slate-400 hover:text-slate-600" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 border-t border-slate-100 pt-2 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as typeof statusFilter)
              setPage(1)
            }}
            className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-600 outline-none focus:border-blue-500"
          >
            <option value="ALL">Mọi trạng thái</option>
            <option value="ACTIVE">Đang hoạt động</option>
            <option value="LOCKED">Đã khóa</option>
          </select>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {rows.length === 0 ? (
          <EmptyState title="Không tìm thấy người dùng" />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-slate-100 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-left">Họ tên</th>
                    <th className="px-4 py-3 text-left">Vai trò</th>
                    <th className="px-4 py-3 text-left">CCCD / Số hiệu</th>
                    <th className="px-4 py-3 text-left">Liên hệ</th>
                    <th className="px-4 py-3 text-left">Đăng nhập</th>
                    <th className="px-4 py-3 text-left">Trạng thái</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((u) => (
                    <tr key={u.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setViewing(u)}>
                      <td className="px-4 py-3">
                        <span className="font-medium text-slate-900">{u.fullName}</span>
                        {u.id === me?.id && <span className="ml-1.5 text-xs text-slate-400">(bạn)</span>}
                        <span className="block text-xs text-slate-400">
                          Tạo {u.createdAt ? formatDate(u.createdAt) : '—'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <RoleBadge role={u.role} />
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600">
                        {u.nationalId}
                        {u.badgeNumber && <span className="block text-xs text-teal-700">{u.badgeNumber}</span>}
                      </td>
                      <td className="px-4 py-3">
                        {u.phone}
                        {u.email && <span className="block text-xs text-slate-400">{u.email}</span>}
                      </td>
                      <td className="px-4 py-3">
                        <LoginStatusBadge user={u} />
                        <span className="block text-xs text-slate-400">
                          {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : ''}
                          {(u.failedLogins7d ?? 0) > 0 && (
                            <span className="text-amber-600"> · {u.failedLogins7d} lần sai (7 ngày)</span>
                          )}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <AccountStatusBadge status={u.status} />
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewing(u)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:border-blue-400 hover:text-blue-600"
                          >
                            Chi tiết
                          </button>
                          {canChangeStatus(u) && (
                            <StatusButton user={u} onClick={() => setStatusTarget(u)} />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
              <span>{filtered.length} người dùng</span>
              {totalPages > 1 && (
                <div className="flex gap-1">
                  <button
                    disabled={safePage === 1}
                    onClick={() => setPage(safePage - 1)}
                    className="rounded-lg border px-3 py-1 hover:bg-slate-50 disabled:opacity-40"
                  >
                    ‹
                  </button>
                  <span className="px-3 py-1">
                    {safePage}/{totalPages}
                  </span>
                  <button
                    disabled={safePage === totalPages}
                    onClick={() => setPage(safePage + 1)}
                    className="rounded-lg border px-3 py-1 hover:bg-slate-50 disabled:opacity-40"
                  >
                    ›
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {viewing && (
        <UserDetailModal
          user={viewing}
          canChangeStatus={canChangeStatus(viewing)}
          onClose={() => setViewing(null)}
          onChangeStatus={() => {
            setStatusTarget(viewing)
            setViewing(null)
          }}
        />
      )}

      {statusTarget && (
        <StatusModal
          user={statusTarget}
          onClose={() => setStatusTarget(null)}
          onDone={async (message) => {
            await load()
            setStatusTarget(null)
            setNotice(message)
          }}
        />
      )}

      {creating && (
        <OfficerFormModal
          onClose={() => setCreating(false)}
          onCreated={async (message) => {
            await load()
            setCreating(false)
            setRoleTab('OFFICER')
            setPage(1)
            setNotice(message)
          }}
        />
      )}
    </>
  )
}

function StatusButton({ user, onClick }: { user: AdminUser; onClick: () => void }) {
  if (user.status === 'ACTIVE') {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:border-red-400"
      >
        <Lock className="h-3.5 w-3.5" /> Khóa
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:border-emerald-400"
    >
      <LockOpen className="h-3.5 w-3.5" /> Mở khóa
    </button>
  )
}

function RoleBadge({ role }: { role: UserRole }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${ROLE_STYLE[role]}`}>
      {ROLE_LABEL[role] ?? role}
    </span>
  )
}

function AccountStatusBadge({ status }: { status: string }) {
  if (status === 'ACTIVE') {
    return (
      <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
        Hoạt động
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
      <Lock className="h-3 w-3" /> Đã khóa
    </span>
  )
}

function LoginStatusBadge({ user }: { user: AdminUser }) {
  if (user.isOnline) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Đang đăng nhập
      </span>
    )
  }
  if ((user.loginCount ?? 0) > 0) {
    return (
      <span className="inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
        Đã đăng nhập
      </span>
    )
  }
  return (
    <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
      Chưa đăng nhập
    </span>
  )
}

function StatusModal({
  user,
  onClose,
  onDone,
}: {
  user: AdminUser
  onClose: () => void
  onDone: (message: string) => Promise<void>
}) {
  const locking = user.status === 'ACTIVE'
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  return (
    <Modal
      title={locking ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
      description={
        locking
          ? `${ROLE_LABEL[user.role]} ${user.fullName} sẽ bị đăng xuất ngay và không thể đăng nhập cho đến khi được mở khóa.`
          : `${ROLE_LABEL[user.role]} ${user.fullName} sẽ có thể đăng nhập lại vào hệ thống.`
      }
      onClose={onClose}
    >
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault()
          setFormError('')
          if (locking && !reason.trim()) {
            setFormError('Vui lòng nhập lý do khóa tài khoản.')
            return
          }
          setSaving(true)
          try {
            const res = await updateUserStatusRequest(user.id, locking ? 'SUSPENDED' : 'ACTIVE', reason.trim())
            await onDone(res.message)
          } catch (err) {
            setFormError(err instanceof Error ? err.message : 'Không cập nhật được trạng thái.')
            setSaving(false)
          }
        }}
      >
        {!locking && user.lockReason && (
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">
            Lý do khóa trước đó: <span className="font-medium text-slate-900">{user.lockReason}</span>
          </p>
        )}
        <Field label={locking ? 'Lý do khóa *' : 'Ghi chú (không bắt buộc)'}>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={255}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            placeholder={locking ? 'VD: Cán bộ đã chuyển công tác / tài khoản có dấu hiệu bị xâm nhập...' : ''}
          />
        </Field>
        {formError && <p className="text-sm text-red-600">{formError}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${
              locking ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {locking ? 'Khóa tài khoản' : 'Mở khóa'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function OfficerFormModal({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (message: string) => Promise<void>
}) {
  const [form, setForm] = useState({
    fullName: '',
    badgeNumber: '',
    nationalId: '',
    phone: '',
    email: '',
    dateOfBirth: '',
    gender: 'MALE',
    address: '',
    ward: '',
    city: '',
    province: '',
  })
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }))

  return (
    <Modal
      title="Tạo tài khoản công an"
      description="Mật khẩu tạm thời là 123456; cán bộ bắt buộc đổi mật khẩu ở lần đăng nhập đầu tiên."
      onClose={onClose}
    >
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault()
          setFormError('')
          const data = Object.fromEntries(
            Object.entries(form).map(([k, v]) => [k, v.trim()]),
          ) as typeof form
          if (!data.fullName || !data.badgeNumber || !data.nationalId || !data.phone || !data.email) {
            setFormError('Vui lòng điền đầy đủ các trường bắt buộc (*).')
            return
          }
          if (!/^\d{12}$/.test(data.nationalId)) {
            setFormError('Số CCCD phải gồm đúng 12 chữ số.')
            return
          }
          if (!/^0\d{9}$/.test(data.phone)) {
            setFormError('Số điện thoại phải gồm 10 chữ số và bắt đầu bằng 0.')
            return
          }
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
            setFormError('Email không hợp lệ.')
            return
          }
          setSaving(true)
          try {
            const res = await createOfficerRequest(data)
            await onCreated(res.message || 'Đã tạo tài khoản công an.')
          } catch (err) {
            setFormError(err instanceof Error ? err.message : 'Không tạo được tài khoản.')
            setSaving(false)
          }
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <Field label="Họ và tên *">
            <input className={inputClass} value={form.fullName} onChange={(e) => set('fullName')(e.target.value)} placeholder="Nguyễn Văn A" />
          </Field>
          <Field label="Số hiệu công an *">
            <input className={inputClass} value={form.badgeNumber} onChange={(e) => set('badgeNumber')(e.target.value.toUpperCase())} placeholder="CA-12346" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Số CCCD * (12 chữ số)">
            <input
              className={inputClass}
              maxLength={12}
              value={form.nationalId}
              onChange={(e) => set('nationalId')(e.target.value.replace(/\D/g, ''))}
              placeholder="0010xxxxxxxx"
            />
          </Field>
          <Field label="Số điện thoại *">
            <input
              className={inputClass}
              maxLength={10}
              value={form.phone}
              onChange={(e) => set('phone')(e.target.value.replace(/\D/g, ''))}
              placeholder="09xxxxxxxx"
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Email công vụ *">
            <input type="email" className={inputClass} value={form.email} onChange={(e) => set('email')(e.target.value)} placeholder="canbo@traffic.gov.vn" />
          </Field>
          <Field label="Ngày sinh">
            <input type="date" className={inputClass} value={form.dateOfBirth} onChange={(e) => set('dateOfBirth')(e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Giới tính">
            <select className={inputClass} value={form.gender} onChange={(e) => set('gender')(e.target.value)}>
              <option value="MALE">Nam</option>
              <option value="FEMALE">Nữ</option>
              <option value="OTHER">Khác</option>
            </select>
          </Field>
          <Field label="Địa chỉ (số nhà, đường)">
            <input className={inputClass} value={form.address} onChange={(e) => set('address')(e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Phường / Xã">
            <input className={inputClass} value={form.ward} onChange={(e) => set('ward')(e.target.value)} />
          </Field>
          <Field label="Quận / Huyện">
            <input className={inputClass} value={form.city} onChange={(e) => set('city')(e.target.value)} />
          </Field>
          <Field label="Tỉnh / Thành phố">
            <input className={inputClass} value={form.province} onChange={(e) => set('province')(e.target.value)} />
          </Field>
        </div>

        {formError && <p className="text-sm text-red-600">{formError}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Tạo tài khoản
          </button>
        </div>
      </form>
    </Modal>
  )
}

function UserDetailModal({
  user,
  canChangeStatus,
  onClose,
  onChangeStatus,
}: {
  user: AdminUser
  canChangeStatus: boolean
  onClose: () => void
  onChangeStatus: () => void
}) {
  const gender = user.gender === 'MALE' ? 'Nam' : user.gender === 'FEMALE' ? 'Nữ' : user.gender ? 'Khác' : '—'
  const fullAddress = [user.address, user.ward, user.city, user.province].filter(Boolean).join(', ')

  return (
    <Modal title="Thông tin tài khoản" onClose={onClose} wide>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <InfoRow label="Họ và tên" value={user.fullName} />
        <InfoRow label="Vai trò" value={<RoleBadge role={user.role} />} />
        {user.badgeNumber && <InfoRow label="Số hiệu" value={user.badgeNumber} />}
        <InfoRow label="Số CCCD" value={user.nationalId} />
        <InfoRow label="Ngày sinh" value={user.dateOfBirth ? formatDate(user.dateOfBirth) : '—'} />
        <InfoRow label="Giới tính" value={gender} />
        <InfoRow label="Điện thoại" value={user.phone} />
        <InfoRow label="Email" value={user.email ?? '—'} />
        <InfoRow label="Địa chỉ" value={fullAddress || '—'} />
        <InfoRow label="Ngày tạo" value={user.createdAt ? formatDateTime(user.createdAt) : '—'} />
        <InfoRow label="Trạng thái" value={<AccountStatusBadge status={user.status} />} />
        <InfoRow label="Mật khẩu" value={user.mustChangePassword ? 'Chưa đổi mật khẩu tạm' : 'Đã đổi'} />
        <InfoRow
          label="Đăng nhập gần nhất"
          value={user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'Chưa từng đăng nhập'}
        />
        <InfoRow label="Số lần đăng nhập" value={String(user.loginCount ?? 0)} />
        {user.status !== 'ACTIVE' && (
          <InfoRow
            label="Lý do khóa"
            value={`${user.lockReason ?? '—'}${user.lockedAt ? ` (${formatDateTime(user.lockedAt)})` : ''}`}
          />
        )}
      </dl>

      <LoginHistorySection userId={user.id} />

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
        >
          Đóng
        </button>
        {canChangeStatus && (
          <button
            type="button"
            onClick={onChangeStatus}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium text-white ${
              user.status === 'ACTIVE' ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {user.status === 'ACTIVE' ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
            {user.status === 'ACTIVE' ? 'Khóa tài khoản' : 'Mở khóa'}
          </button>
        )}
      </div>
    </Modal>
  )
}

function LoginHistorySection({ userId }: { userId: string }) {
  const [history, setHistory] = useState<LoginHistoryEntry[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    getAdminUserLoginHistoryRequest(userId)
      .then((res) => {
        if (!cancelled) setHistory(res.history ?? [])
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Không tải được lịch sử đăng nhập.')
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  return (
    <div className="mt-4">
      <p className="mb-2 text-sm font-semibold text-slate-700">Lịch sử đăng nhập</p>
      {error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : history === null ? (
        <p className="text-sm text-slate-400">Đang tải...</p>
      ) : history.length === 0 ? (
        <p className="text-sm text-slate-400">Tài khoản chưa từng đăng nhập.</p>
      ) : (
        <ul className="max-h-60 space-y-1 overflow-y-auto">
          {history.map((h) => (
            <li key={h.id} className="flex items-start justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-slate-900">{h.loggedInAt ? formatDateTime(h.loggedInAt) : '—'}</p>
                <p className="truncate text-xs text-slate-400">
                  {h.ipAddress || 'Không rõ IP'}
                  {h.loggedOutAt && ` · Đăng xuất lúc ${formatDateTime(h.loggedOutAt)}`}
                </p>
              </div>
              {h.status === 'FAILED' ? (
                <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600">
                  Thất bại{h.failureReason ? ` · ${FAILURE_REASON_LABEL[h.failureReason] ?? h.failureReason}` : ''}
                </span>
              ) : h.isActive ? (
                <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                  Đang hoạt động
                </span>
              ) : (
                <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
                  Thành công
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-500">{label}</span>
      {children}
    </label>
  )
}

function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="font-medium text-slate-900">{value}</dd>
    </div>
  )
}
