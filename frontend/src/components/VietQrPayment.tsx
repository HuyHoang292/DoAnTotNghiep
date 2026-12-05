import { useEffect, useState } from 'react'
import { Check, CheckCircle2, Copy, Loader2, QrCode } from 'lucide-react'
import { getInvoicePaymentStatusRequest, getInvoiceVietQrRequest } from '@/lib/api'
import { formatCurrency, formatDateTime } from '@/lib/format'
import type { Invoice, InvoicePaymentStatus, VietQrInfo } from '@/lib/types'

// Hỏi trạng thái thanh toán mỗi 5 giây khi tab đang mở
const POLL_MS = 5000

/**
 * Khung nộp phạt bằng chuyển khoản VietQR cho công dân.
 * Hiện mã QR (số tài khoản, số tiền, nội dung chuẩn đã điền sẵn) rồi tự theo dõi trạng thái:
 * SePay báo tiền về khớp mã biên lai và số tiền thì backend tự xác nhận hóa đơn,
 * trang này nhận ra và báo thành công. Không cần gửi bill, không cần cán bộ duyệt.
 */
export function VietQrPayment({ invoice, onPaid }: { invoice: Invoice; onPaid?: (status: InvoicePaymentStatus) => void }) {
  const payable = invoice.status === 'UNPAID' || invoice.status === 'OVERDUE'
  const [qr, setQr] = useState<VietQrInfo | null>(null)
  const [qrError, setQrError] = useState('')
  const [paid, setPaid] = useState<InvoicePaymentStatus | null>(null)

  useEffect(() => {
    if (!payable) return
    let cancelled = false
    getInvoiceVietQrRequest(invoice.id)
      .then((r) => !cancelled && setQr(r))
      .catch((err) => !cancelled && setQrError(err instanceof Error ? err.message : 'Không tạo được mã QR.'))
    return () => {
      cancelled = true
    }
  }, [invoice.id, payable])

  // Chờ SePay: hỏi định kỳ, dừng khi đã nộp hoặc rời trang; tab ẩn thì tạm nghỉ, quay lại thì hỏi ngay
  useEffect(() => {
    if (!payable || paid) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const check = async () => {
      clearTimeout(timer)
      if (cancelled) return
      if (document.visibilityState === 'visible') {
        try {
          const s = await getInvoicePaymentStatusRequest(invoice.id)
          if (cancelled) return
          if (s.paid) {
            setPaid(s)
            onPaid?.(s)
            return
          }
        } catch {
          // Lỗi mạng tạm thời: thử lại ở lượt sau
        }
      }
      if (!cancelled) timer = setTimeout(check, POLL_MS)
    }
    const onVisible = () => document.visibilityState === 'visible' && check()

    timer = setTimeout(check, POLL_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [invoice.id, payable, paid, onPaid])

  if (paid) {
    return (
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-800 shadow-sm">
        <h2 className="mb-1 flex items-center gap-2 font-semibold">
          <CheckCircle2 className="h-5 w-5" /> Đã nhận tiền nộp phạt
        </h2>
        <p>
          Hệ thống đã tự xác nhận khoản chuyển khoản của bạn
          {paid.paidAt && <> lúc {formatDateTime(paid.paidAt)}</>}.
        </p>
        {paid.transactionId && <p className="mt-1 font-mono text-xs">Mã giao dịch: {paid.transactionId}</p>}
      </section>
    )
  }

  if (!payable) return null

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="mb-1 flex items-center gap-2 font-semibold text-slate-900">
        <QrCode className="h-5 w-5 text-blue-600" /> Nộp phạt bằng chuyển khoản
      </h2>
      <p className="mb-4 text-sm text-slate-500">
        Mở app ngân hàng, quét mã VietQR. Số tiền và nội dung đã được điền sẵn, vui lòng không sửa.
      </p>

      {!qr && !qrError && (
        <div className="flex justify-center py-10 text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      )}
      {qrError && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{qrError}</p>}

      {qr && (
        <>
          <div className="flex justify-center">
            <img
              src={qr.qrDataUrl}
              alt="Mã VietQR nộp phạt"
              className="h-56 w-56 rounded-xl border border-slate-200 bg-white p-1"
            />
          </div>
          <dl className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-100 text-sm">
            <Info label="Ngân hàng" value={qr.bank.name} />
            <Info label="Số tài khoản" value={qr.bank.accountNo} copy mono />
            {qr.bank.accountName && <Info label="Chủ tài khoản" value={qr.bank.accountName} />}
            <Info label="Số tiền" value={formatCurrency(qr.amount)} copyValue={String(qr.amount)} copy strong />
            <Info label="Nội dung" value={qr.content} copy mono />
          </dl>
          <p className="mt-2 text-xs text-slate-500">
            Chuyển đúng số tiền và giữ nguyên nội dung để hệ thống tự nhận diện biên lai.
          </p>

          <div className="mt-4 flex items-start gap-2 rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800">
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
            <span>
              Đang chờ ngân hàng báo giao dịch. Sau khi chuyển khoản, hóa đơn sẽ tự được xác nhận trong ít phút,
              bạn không cần gửi ảnh bill. Có thể rời trang, bạn sẽ nhận thông báo khi hoàn tất.
            </span>
          </div>
        </>
      )}
    </section>
  )
}

function Info({
  label,
  value,
  copy,
  copyValue,
  mono,
  strong,
}: {
  label: string
  value: string
  copy?: boolean
  copyValue?: string
  mono?: boolean
  strong?: boolean
}) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd className={`flex min-w-0 items-center gap-1.5 text-right text-slate-900 ${mono ? 'font-mono text-xs' : ''} ${strong ? 'font-bold' : 'font-medium'}`}>
        <span className="break-all">{value}</span>
        {copy && (
          <button
            type="button"
            title="Sao chép"
            onClick={() => {
              navigator.clipboard?.writeText(copyValue ?? value).then(() => {
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              }).catch(() => {})
            }}
            className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        )}
      </dd>
    </div>
  )
}
