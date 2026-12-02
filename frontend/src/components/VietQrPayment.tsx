import { useEffect, useRef, useState } from 'react'
import { Check, Copy, ImagePlus, Loader2, QrCode, Send } from 'lucide-react'
import { createPaymentReportRequest, getInvoiceVietQrRequest, listMyPaymentReportsRequest } from '@/lib/api'
import { formatCurrency, formatDateTime } from '@/lib/format'
import { PAYMENT_REPORT_STATUS_LABEL, type Invoice, type PaymentReport, type VietQrInfo } from '@/lib/types'
import { fileToResizedDataUrl } from '@/components/PlateImageUpload'

/**
 * Khung nộp phạt bằng chuyển khoản VietQR cho công dân:
 * hiện mã QR (số tài khoản, số tiền, nội dung chuẩn đã điền sẵn), sau khi chuyển khoản
 * thì đính kèm ảnh bill để gửi báo nộp cho cán bộ đối chiếu.
 */
export function VietQrPayment({ invoice }: { invoice: Invoice }) {
  const payable = invoice.status === 'UNPAID' || invoice.status === 'OVERDUE'
  const [qr, setQr] = useState<VietQrInfo | null>(null)
  const [qrError, setQrError] = useState('')
  const [reports, setReports] = useState<PaymentReport[]>([])

  useEffect(() => {
    let cancelled = false
    listMyPaymentReportsRequest(invoice.id)
      .then((r) => !cancelled && setReports(r.reports))
      .catch(() => {})
    if (payable) {
      getInvoiceVietQrRequest(invoice.id)
        .then((r) => !cancelled && setQr(r))
        .catch((err) => !cancelled && setQrError(err instanceof Error ? err.message : 'Không tạo được mã QR.'))
    }
    return () => {
      cancelled = true
    }
  }, [invoice.id, payable])

  const pending = reports.find((r) => r.status === 'PENDING')

  return (
    <div className="space-y-4">
      {payable && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-1 flex items-center gap-2 font-semibold text-slate-900">
            <QrCode className="h-5 w-5 text-blue-600" /> Nộp phạt bằng chuyển khoản
          </h2>
          <p className="mb-4 text-sm text-slate-500">
            Mở app ngân hàng, quét mã VietQR. Số tiền và nội dung đã được điền sẵn, vui lòng không sửa nội dung.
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
                Nội dung theo mẫu <span className="font-mono">CSGT &lt;mã biên lai&gt; &lt;lỗi vi phạm&gt; &lt;họ tên&gt;</span> để
                cán bộ đối chiếu trên sao kê.
              </p>
            </>
          )}

          <div className="mt-5 border-t border-slate-100 pt-4">
            {pending ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                Bạn đã gửi báo nộp lúc {pending.createdAt && formatDateTime(pending.createdAt)}. Cán bộ đang đối chiếu
                sao kê, bạn sẽ nhận thông báo khi được xác nhận.
              </div>
            ) : (
              <ReportForm invoiceId={invoice.id} onSent={(r) => setReports((list) => [r, ...list])} />
            )}
          </div>
        </section>
      )}

      {reports.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 font-semibold text-slate-900">Lịch sử báo nộp</h2>
          <ul className="space-y-3">
            {reports.map((r) => (
              <li key={r.id} className="flex gap-3 rounded-xl border border-slate-100 p-3 text-sm">
                <a href={r.receiptUrl} target="_blank" rel="noreferrer" className="shrink-0">
                  <img src={r.receiptUrl} alt="Bill chuyển khoản" className="h-16 w-16 rounded-lg border object-cover" />
                </a>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <ReportStatusBadge status={r.status} />
                    <span className="text-xs text-slate-500">{r.createdAt && formatDateTime(r.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-slate-700">{formatCurrency(r.amount)}</p>
                  {r.citizenNote && <p className="text-xs text-slate-500">Ghi chú: {r.citizenNote}</p>}
                  {r.status === 'REJECTED' && r.rejectReason && (
                    <p className="mt-1 text-xs text-red-600">Lý do từ chối: {r.rejectReason}</p>
                  )}
                  {r.status === 'CONFIRMED' && r.bankRef && (
                    <p className="mt-1 text-xs text-emerald-700">Mã giao dịch: {r.bankRef}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function ReportForm({ invoiceId, onSent }: { invoiceId: string; onSent: (r: PaymentReport) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [image, setImage] = useState('')
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const pick = async (file?: File) => {
    if (!file) return
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setError('Chỉ hỗ trợ ảnh JPG, PNG hoặc WEBP.')
      return
    }
    setError('')
    try {
      setImage(await fileToResizedDataUrl(file))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không đọc được ảnh.')
    }
  }

  const submit = async () => {
    if (!image) {
      setError('Vui lòng đính kèm ảnh bill chuyển khoản.')
      return
    }
    setSending(true)
    setError('')
    try {
      const res = await createPaymentReportRequest(invoiceId, image, note.trim() || undefined)
      setDone(res.message)
      onSent(res.report)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi được báo nộp.')
    } finally {
      setSending(false)
    }
  }

  if (done) {
    return <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{done}</p>
  }

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-slate-800">Đã chuyển khoản? Gửi ảnh bill để cán bộ xác nhận</p>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 p-4 text-sm text-slate-500 hover:border-blue-400 hover:text-blue-600"
      >
        {image ? (
          <img src={image} alt="Bill chuyển khoản" className="max-h-48 rounded-lg object-contain" />
        ) : (
          <>
            <ImagePlus className="h-6 w-6" />
            Chọn ảnh bill chuyển khoản (chụp màn hình app ngân hàng)
          </>
        )}
      </button>
      {image && (
        <button type="button" onClick={() => inputRef.current?.click()} className="text-xs text-blue-600 hover:underline">
          Chọn ảnh khác
        </button>
      )}
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={255}
        rows={2}
        placeholder="Ghi chú (không bắt buộc), vd: chuyển từ tài khoản của người thân"
        className="w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-blue-500"
      />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button
        type="button"
        onClick={submit}
        disabled={sending}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
      >
        {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        Tôi đã chuyển khoản
      </button>
    </div>
  )
}

export function ReportStatusBadge({ status }: { status: PaymentReport['status'] }) {
  const style: Record<PaymentReport['status'], string> = {
    PENDING: 'bg-amber-100 text-amber-800',
    CONFIRMED: 'bg-emerald-100 text-emerald-800',
    REJECTED: 'bg-red-100 text-red-800',
  }
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${style[status]}`}>
      {PAYMENT_REPORT_STATUS_LABEL[status]}
    </span>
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
