import { createFileRoute, Outlet, useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { AppShell } from '@/components/AppShell'
import { useAuth } from '@/lib/auth'

export const Route = createFileRoute('/admin')({
  component: AdminLayout,
})

function AdminLayout() {
  const { user, loading } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    if (loading) return
    if (!user) {
      navigate({ to: '/login' })
      return
    }
    if (user.role === 'CITIZEN') navigate({ to: '/citizen/dashboard' })
    else if (user.role === 'OFFICER') navigate({ to: '/officer/dashboard' })
  }, [loading, user, navigate])

  if (loading || !user || user.role !== 'ADMIN') {
    return <div className="p-6 text-slate-500">Đang tải trang quản trị...</div>
  }

  return (
    <AppShell role={user.role}>
      <Outlet />
    </AppShell>
  )
}
