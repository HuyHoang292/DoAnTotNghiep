import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, KeyRound, Loader2, MailCheck, ShieldCheck } from 'lucide-react'
import { forgotPasswordRequest, resetPasswordRequest, verifyOtpRequest } from '@/lib/api'
import { Modal } from '@/components/ui'

export const Route = createFileRoute('/forgot_password')({
  component: ForgotPasswordPage,
})

// Các bước: nhập email → nhập mã OTP → cửa sổ đặt mật khẩu mới → thành công, quay về đăng nhập
type Step = 'email' | 'otp' | 'done'

const RESEND_SECONDS = 60
const REDIRECT_SECONDS = 3

const inputCls =
  'h-11 w-full rounded-xl border border-slate-200 px-3 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100'
const buttonCls =
  'flex h-11 w-full items-center justify-center rounded-xl bg-blue-600 text-sm font-medium text-white hover:bg-blue-700 disabled:bg-blue-400'

function ErrorText({ message }: { message: string }) {
  if (!message) return null
  return <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">{message}</p>
}

function ForgotPasswordPage() {
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>('email')
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [resetToken, setResetToken] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [resendIn, setResendIn] = useState(0)
  const [redirectIn, setRedirectIn] = useState(REDIRECT_SECONDS)

  // Đếm ngược cho phép gửi lại mã
  useEffect(() => {
    if (resendIn <= 0) return
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendIn])

  // Đặt mật khẩu thành công thì tự chuyển về trang đăng nhập
  useEffect(() => {
    if (step !== 'done') return
    if (redirectIn <= 0) {
      navigate({ to: '/login' })
      return
    }
    const timer = setTimeout(() => setRedirectIn((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [step, redirectIn, navigate])

  const sendOtp = async () => {
    setError('')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Vui lòng nhập email hợp lệ.')
      return
    }
    setLoading(true)
    try {
      await forgotPasswordRequest(email.trim())
      setStep('otp')
      setOtp('')
      setResendIn(RESEND_SECONDS)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi được mã OTP. Vui lòng thử lại.')
    } finally {
      setLoading(false)
    }
  }

  const handleEmailSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void sendOtp()
  }

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!/^\d{6}$/.test(otp)) {
      setError('Mã OTP gồm đúng 6 chữ số.')
      return
    }
    setLoading(true)
    try {
      const res = await verifyOtpRequest(email.trim(), otp)
      setResetToken(res.resetToken)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xác thực được mã OTP.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 p-4">
      {/* Background gradient — nhất quán với trang login */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_#1d4ed8_0%,_transparent_45%),radial-gradient(circle_at_bottom_right,_#0f172a_0%,_#020617_55%)]" />

      <div className="relative w-full max-w-md rounded-2xl border border-white/10 bg-white p-7 shadow-2xl">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 text-white">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">CSGT AI TRAFFIC</h1>
          <p className="mt-1 text-sm text-slate-500">Hệ thống xử lý vi phạm giao thông</p>
        </div>

        {step === 'done' ? (
          <div className="space-y-4 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-7 w-7 text-emerald-600" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">Đặt lại mật khẩu thành công</h2>
            <p className="text-sm text-slate-500">
              Bạn có thể đăng nhập bằng mật khẩu mới. Tự động chuyển về trang đăng nhập sau{' '}
              <span className="font-semibold text-slate-800">{redirectIn}</span> giây.
            </p>
            <Link to="/login" className={buttonCls}>
              Đăng nhập ngay
            </Link>
          </div>
        ) : step === 'otp' ? (
          <>
            <div className="mb-5 flex items-center gap-2">
              <MailCheck className="h-5 w-5 text-blue-600" />
              <div>
                <h2 className="font-bold text-slate-900">Nhập mã OTP</h2>
                <p className="text-xs text-slate-500">
                  Nếu <span className="font-semibold text-slate-700">{email.trim()}</span> là email của một tài khoản
                  đang hoạt động, mã OTP 6 chữ số đã được gửi tới email đó. Mã có hiệu lực trong 10 phút.
                </p>
              </div>
            </div>

            <form onSubmit={handleOtpSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">Mã OTP</label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="______"
                  className={`${inputCls} text-center text-lg font-semibold tracking-[0.5em]`}
                  autoFocus
                />
              </div>

              <ErrorText message={error} />

              <button type="submit" disabled={loading} className={buttonCls}>
                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Xác nhận mã
              </button>
            </form>

            <div className="mt-4 flex items-center justify-between text-sm">
              <button
                type="button"
                onClick={() => {
                  setStep('email')
                  setError('')
                }}
                className="text-slate-500 hover:text-blue-600 hover:underline"
              >
                Đổi email
              </button>
              <button
                type="button"
                disabled={resendIn > 0 || loading}
                onClick={() => void sendOtp()}
                className="font-medium text-blue-600 hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline"
              >
                {resendIn > 0 ? `Gửi lại mã sau ${resendIn}s` : 'Gửi lại mã'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="mb-5 flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-blue-600" />
              <div>
                <h2 className="font-bold text-slate-900">Quên mật khẩu</h2>
                <p className="text-xs text-slate-500">Nhập email đã đăng ký để nhận mã OTP đặt lại mật khẩu.</p>
              </div>
            </div>

            <form onSubmit={handleEmailSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">Email đã đăng ký</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="email@example.com"
                  autoComplete="email"
                  className={inputCls}
                  autoFocus
                />
              </div>

              <ErrorText message={error} />

              <button type="submit" disabled={loading} className={buttonCls}>
                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Gửi mã OTP
              </button>
            </form>
          </>
        )}

        {step !== 'done' && (
          <Link
            to="/login"
            className="mt-5 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-600 hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Quay lại đăng nhập
          </Link>
        )}
      </div>

      {resetToken && (
        <ResetPasswordModal
          resetToken={resetToken}
          onExpired={(message) => {
            setResetToken(null)
            setStep('email')
            setError(message)
          }}
          onSuccess={() => {
            setResetToken(null)
            setRedirectIn(REDIRECT_SECONDS)
            setStep('done')
          }}
        />
      )}
    </div>
  )
}

function ResetPasswordModal({
  resetToken,
  onSuccess,
  onExpired,
}: {
  resetToken: string
  onSuccess: () => void
  onExpired: (message: string) => void
}) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (password.length < 6) {
      setError('Mật khẩu mới tối thiểu 6 ký tự.')
      return
    }
    if (password !== confirm) {
      setError('Mật khẩu nhập lại không khớp.')
      return
    }
    setLoading(true)
    try {
      await resetPasswordRequest(resetToken, password)
      onSuccess()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không đặt lại được mật khẩu.'
      // Phiên đặt lại đã hết hạn thì phải xin mã mới, đóng cửa sổ và quay về bước nhập email
      if (message.includes('hết hạn')) onExpired(message)
      else setError(message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal title="Đặt mật khẩu mới" description="Mã OTP đã được xác thực. Nhập mật khẩu mới cho tài khoản của bạn.">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700">Mật khẩu mới</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Tối thiểu 6 ký tự"
            autoComplete="new-password"
            className={inputCls}
            autoFocus
          />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700">Nhập lại mật khẩu mới</label>
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            className={inputCls}
          />
        </div>

        <ErrorText message={error} />

        <button type="submit" disabled={loading} className={buttonCls}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Đổi mật khẩu
        </button>
      </form>
    </Modal>
  )
}
