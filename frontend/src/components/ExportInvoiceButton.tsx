import { useState } from 'react'
import { FileDown, Loader2 } from 'lucide-react'
import { cn } from '@/lib/cn'
import { exportInvoicePdf, type InvoicePdfData } from '@/lib/pdfInvoice'

/** Nút xuất hoá đơn / biên lai ra PDF (pdfmake chỉ tải khi bấm). */
export function ExportInvoiceButton({
  data,
  compact = false,
  className,
}: {
  data: InvoicePdfData
  compact?: boolean
  className?: string
}) {
  const [busy, setBusy] = useState(false)

  const handle = async () => {
    setBusy(true)
    try {
      await exportInvoicePdf(data)
    } catch (err) {
      console.error('Xuất hoá đơn lỗi:', err)
      alert('Không xuất được hoá đơn, vui lòng thử lại.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handle}
      disabled={busy}
      title="Xuất hoá đơn PDF"
      className={cn(
        compact
          ? 'inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:border-blue-400 hover:text-blue-600'
          : 'inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700 hover:border-blue-400',
        'disabled:opacity-60',
        className,
      )}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
      {compact ? 'PDF' : 'Xuất hoá đơn'}
    </button>
  )
}
