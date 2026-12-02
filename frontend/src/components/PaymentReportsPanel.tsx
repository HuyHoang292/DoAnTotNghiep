import { useEffect, useState } from 'react'
import { Inbox, Loader2 } from 'lucide-react'
import { confirmPaymentReportRequest, listPaymentReportsRequest, rejectPaymentReportRequest } from '@/lib/api'
import { formatCurrency, formatDateTime } from '@/lib/format'
import { VIOLATION_TYPE_LABEL, type Invoice, type PaymentReport } from '@/lib/types'
import { Modal, PlateTag } from '@/components/ui'

/**
 * Danh sách báo nộp phạt chuyển khoản đang chờ cán bộ đối chiếu.
 * Cán bộ xem ảnh bill, so với sao kê ngân hàng (theo số tiền và nội dung chuẩn), rồi xác nhận hoặc từ chối.
 */
export function PaymentReportsPanel({ onInvoicePaid }: { onInvoicePaid: (invoice: Invoice, message: string) => void }) {
  const [reports, setReports] = useState<PaymentReport[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [viewing, setViewing] = useState<PaymentReport | null>(null)
  const [confirming, setConfirming] = useState<PaymentReport | null>(null)
  const [rejecting, setRejecting] = useState<PaymentReport | null>(null)

  useEffect(() => {
    listPaymentReportsRequest('PENDING')
      .then((r) => setReports(r.reports))
      .catch((err) => setError(err instanceof Error ? err.message : 'Không tải được báo nộp.'))
      .finally(() => setLoading(false))
  }, [])

  const remove = (id: string) => setReports((list) => list.filter((r) => r.id !== id))

  if (loading) return null

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 flex items-center gap-2 font-semibold text-slate-900">
        <Inbox className="h-5 w-5 text-blue-600" />
        Báo nộp chuyển khoản chờ xác nhận
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{reports.length}</span>
      </h2>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!error && reports.length === 0 && <p className="text-sm text-slate-500">Không có báo nộp nào đang chờ.</p>}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {reports.map((r) => (
          <article key={r.id} className="flex gap-3 rounded-xl border border-slate-100 p-3 text-sm">
            <button type="button" onClick={() => setViewing(r)} className="shrink-0" title="Xem ảnh bill">
              <img src={r.receiptUrl} alt="Bill chuyển khoản" className="h-24 w-20 rounded-lg border object-cover" />
            </button>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-slate-900">{r.invoiceCode}</span>
                {r.licensePlate && <PlateTag value={r.licensePlate} />}
              </div>
              <p className="text-slate-700">
                {r.ownerName} · <span className="font-semibold">{formatCurrency(r.amount)}</span>
              </p>
              {r.violationType && <p className="text-xs text-slate-500">{VIOLATION_TYPE_LABEL[r.violationType]}</p>}
              <p className="break-all font-mono text-[11px] text-slate-500">ND: {r.transferContent}</p>
              {r.citizenNote && <p className="text-xs text-slate-500">Ghi chú: {r.citizenNote}</p>}
              <p className="text-xs text-slate-400">{r.createdAt && formatDateTime(r.createdAt)}</p>
              <div className="flex gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirming(r)}
                  className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Xác nhận
                </button>
                <button
                  type="button"
                  onClick={() => setRejecting(r)}
                  className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:border-red-400"
                >
                  Từ chối
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>

      {viewing && (
        <Modal title={`Bill chuyển khoản ${viewing.invoiceCode ?? ''}`} onClose={() => setViewing(null)} wide>
          <img src={viewing.receiptUrl} alt="Bill chuyển khoản" className="mx-auto max-h-[70vh] rounded-lg" />
          <p className="mt-3 text-center text-sm text-slate-600">
            Cần khớp: <b>{formatCurrency(viewing.amount)}</b> · nội dung <span className="font-mono">{viewing.transferContent}</span>
          </p>
        </Modal>
      )}

      {confirming && (
        <TextModal
          title="Xác nhận đã nhận tiền"
          description="Đối chiếu bill với sao kê ngân hàng, nhập mã giao dịch trên sao kê để lưu hồ sơ."
          report={confirming}
          label="Mã giao dịch trên sao kê"
          placeholder="Ví dụ: FT26334123456789"
          minLength={4}
          submitLabel="Xác nhận đã nộp"
          tone="success"
          onClose={() => setConfirming(null)}
          onSubmit={async (bankRef) => {
            const res = await confirmPaymentReportRequest(confirming.id, bankRef)
            remove(confirming.id)
            setConfirming(null)
            onInvoicePaid(res.invoice, res.message)
          }}
        />
      )}

      {rejecting && (
        <TextModal
          title="Từ chối báo nộp"
          description="Công dân sẽ nhận thông báo kèm lý do và có thể gửi lại."
          report={rejecting}
          label="Lý do từ chối"
          placeholder="Ví dụ: Chưa thấy khoản tiền trên sao kê / số tiền không khớp"
          minLength={5}
          multiline
          submitLabel="Từ chối"
          tone="danger"
          onClose={() => setRejecting(null)}
          onSubmit={async (reason) => {
            await rejectPaymentReportRequest(rejecting.id, reason)
            remove(rejecting.id)
            setRejecting(null)
          }}
        />
      )}
    </section>
  )
}

/** Modal nhập một trường văn bản (dùng cho nhập mã giao dịch / lý do). */
export function TextModal({
  title,
  description,
  report,
  invoice,
  label,
  placeholder,
  minLength,
  multiline,
  submitLabel,
  tone,
  onClose,
  onSubmit,
}: {
  title: string
  description: string
  report?: PaymentReport
  invoice?: Invoice
  label: string
  placeholder: string
  minLength: number
  multiline?: boolean
  submitLabel: string
  tone: 'success' | 'danger'
  onClose: () => void
  onSubmit: (value: string) => Promise<void>
}) {
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const code = report?.invoiceCode ?? invoice?.invoiceCode
  const amount = report?.amount ?? invoice?.amount ?? 0

  return (
    <Modal title={title} description={description} onClose={onClose}>
      <div className="mb-3 rounded-xl bg-slate-50 px-3 py-2 text-sm">
        <p className="font-mono font-semibold text-slate-900">{code}</p>
        <p className="text-slate-500">Số tiền: {formatCurrency(amount)}</p>
      </div>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault()
          setFormError('')
          if (value.trim().length < minLength) {
            setFormError(`${label} tối thiểu ${minLength} ký tự.`)
            return
          }
          setSaving(true)
          try {
            await onSubmit(value.trim())
          } catch (err) {
            setFormError(err instanceof Error ? err.message : 'Thao tác không thành công.')
          } finally {
            setSaving(false)
          }
        }}
      >
        <label className="block text-sm font-medium text-slate-700">{label}</label>
        {multiline ? (
          <textarea
            value={value}
            onChange={(e) => setValue(e.target.value)}
            rows={3}
            maxLength={255}
            placeholder={placeholder}
            className="w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-blue-500"
          />
        ) : (
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={100}
            placeholder={placeholder}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-blue-500"
          />
        )}
        {formError && <p className="text-sm text-red-600">{formError}</p>}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Đóng
          </button>
          <button
            type="submit"
            disabled={saving}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${
              tone === 'success' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
            }`}
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  )
}
