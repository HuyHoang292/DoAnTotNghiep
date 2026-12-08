import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces'
import { amountInWords, formatCurrency, formatDate, formatDateTime } from './format'
import { loadPdfMake } from './pdfReport'
import {
  INVOICE_STATUS_LABEL,
  PAYMENT_METHOD_LABEL,
  VIOLATION_TYPE_LABEL,
  type Invoice,
  type InvoiceStatus,
  type Violation,
} from './types'

export type InvoicePdfData = {
  invoice: Invoice
  violation?: Violation | null
  plate?: string | null
  ownerName?: string | null
  ownerNationalId?: string | null
  vehicleLabel?: string | null
  /** Người bấm xuất (cán bộ hoặc công dân), in ở chân biên lai. */
  exportedBy?: string | null
}

function effectiveStatus(invoice: Invoice): InvoiceStatus {
  if (invoice.status === 'UNPAID' && invoice.dueDate && new Date(invoice.dueDate) < new Date()) return 'OVERDUE'
  return invoice.status
}

const STATUS_COLOR: Record<InvoiceStatus, string> = {
  PAID: '#047857',
  UNPAID: '#b45309',
  OVERDUE: '#b91c1c',
  CANCELLED: '#475569',
}

function infoTable(rows: [string, string][]): Content {
  return {
    table: {
      widths: [150, '*'],
      body: rows.map(([label, value]) => [
        { text: label, color: '#475569' },
        { text: value || '—', bold: true },
      ]),
    },
    layout: 'lightHorizontalLines',
  }
}

export function buildInvoicePdfDefinition(data: InvoicePdfData, exportedAt = new Date()): TDocumentDefinitions {
  const { invoice, violation } = data
  const status = effectiveStatus(invoice)
  const code = invoice.invoiceCode || invoice.id
  const paid = status === 'PAID'
  const plate = data.plate || violation?.licensePlate || violation?.detectedPlateText || ''

  const violationRows: [string, string][] = violation
    ? [
        ['Hành vi vi phạm', violation.fineTitle || VIOLATION_TYPE_LABEL[violation.violationType] || violation.violationType],
        ['Thời điểm vi phạm', formatDateTime(violation.detectedAt)],
        ['Địa điểm', violation.cameraLocation || ''],
        ...(violation.fineDescription ? ([['Căn cứ xử phạt', violation.fineDescription]] as [string, string][]) : []),
      ]
    : [['Mã vi phạm', invoice.violationId]]

  const paymentRows: [string, string][] = [
    ['Số tiền phạt', formatCurrency(invoice.amount)],
    ['Bằng chữ', amountInWords(invoice.amount)],
    ['Trạng thái', INVOICE_STATUS_LABEL[status]],
    ...(paid
      ? ([
          ['Hình thức nộp', invoice.paymentMethod ? PAYMENT_METHOD_LABEL[invoice.paymentMethod] ?? invoice.paymentMethod : ''],
          ['Thời điểm nộp', invoice.paidAt ? formatDateTime(invoice.paidAt) : ''],
        ] as [string, string][])
      : []),
  ]

  return {
    pageSize: 'A4',
    pageMargins: [48, 48, 48, 56],
    info: { title: `Biên lai ${code}` },
    defaultStyle: { font: 'Roboto', fontSize: 10.5, color: '#0f172a', lineHeight: 1.2 },
    styles: {
      nation: { fontSize: 10, bold: true, alignment: 'center' },
      motto: { fontSize: 10, bold: true, alignment: 'center', decoration: 'underline' },
      agency: { fontSize: 9.5, bold: true, color: '#1d4ed8' },
      h1: { fontSize: 16, bold: true, alignment: 'center', margin: [0, 18, 0, 2] },
      meta: { fontSize: 10, alignment: 'center', color: '#334155' },
      h2: { fontSize: 11.5, bold: true, margin: [0, 14, 0, 4], color: '#1e3a8a' },
      note: { fontSize: 8.5, italics: true, color: '#64748b' },
    },
    footer: (page, pages) => ({
      columns: [
        { text: `Xuất lúc ${formatDateTime(exportedAt)}${data.exportedBy ? ` · ${data.exportedBy}` : ''}`, fontSize: 8, color: '#64748b' },
        { text: `Trang ${page}/${pages}`, fontSize: 8, color: '#64748b', alignment: 'right' },
      ],
      margin: [48, 20, 48, 0],
    }),
    content: [
      {
        columns: [
          {
            width: '*',
            stack: [
              { text: 'HỆ THỐNG XỬ LÝ VI PHẠM', style: 'agency' },
              { text: 'GIAO THÔNG BẰNG AI', style: 'agency' },
            ],
          },
          {
            width: 'auto',
            stack: [
              { text: 'CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM', style: 'nation' },
              { text: 'Độc lập - Tự do - Hạnh phúc', style: 'motto' },
            ],
          },
        ],
      },
      { text: paid ? 'BIÊN LAI THU TIỀN PHẠT' : 'HOÁ ĐƠN XỬ PHẠT VI PHẠM GIAO THÔNG', style: 'h1' },
      { text: `Số: ${code}`, style: 'meta' },
      {
        text: [
          invoice.issueDate ? `Ngày lập: ${formatDate(invoice.issueDate)}` : '',
          invoice.dueDate ? `   ·   Hạn nộp: ${formatDate(invoice.dueDate)}` : '',
        ].join(''),
        style: 'meta',
      },
      {
        text: INVOICE_STATUS_LABEL[status].toUpperCase(),
        alignment: 'center',
        bold: true,
        fontSize: 11,
        color: STATUS_COLOR[status],
        margin: [0, 8, 0, 0],
      },

      { text: 'I. Thông tin phương tiện và chủ xe', style: 'h2' },
      infoTable([
        ['Biển kiểm soát', plate],
        ...(data.vehicleLabel ? ([['Phương tiện', data.vehicleLabel]] as [string, string][]) : []),
        ['Chủ phương tiện', data.ownerName || ''],
        ...(data.ownerNationalId ? ([['Số CCCD', data.ownerNationalId]] as [string, string][]) : []),
      ]),

      { text: 'II. Nội dung vi phạm', style: 'h2' },
      infoTable(violationRows),

      { text: 'III. Khoản tiền phạt', style: 'h2' },
      infoTable(paymentRows),

      ...(status === 'CANCELLED'
        ? [{ text: 'Biên lai này đã bị huỷ và không còn giá trị thu nộp.', style: 'note', margin: [0, 8, 0, 0] } as Content]
        : !paid
          ? [
              {
                text: 'Vui lòng nộp phạt trước hạn bằng chuyển khoản VietQR trên hệ thống (giữ nguyên số tiền và nội dung chuyển khoản là mã biên lai) hoặc nộp trực tiếp tại cơ quan CSGT.',
                style: 'note',
                margin: [0, 8, 0, 0],
              } as Content,
            ]
          : []),

      {
        columns: [
          {
            width: '*',
            stack: [
              { text: 'NGƯỜI NỘP TIỀN', bold: true, alignment: 'center' },
              { text: '(Ký, ghi rõ họ tên)', style: 'note', alignment: 'center' },
              { text: data.ownerName || '', alignment: 'center', margin: [0, 48, 0, 0] },
            ],
          },
          {
            width: '*',
            stack: [
              { text: 'ĐƠN VỊ THU', bold: true, alignment: 'center' },
              { text: paid ? '(Đã xác nhận trên hệ thống)' : '(Ký, đóng dấu)', style: 'note', alignment: 'center' },
            ],
          },
        ],
        margin: [0, 28, 0, 0],
      },
    ],
  }
}

/** Tạo và tải file PDF hoá đơn / biên lai. */
export async function exportInvoicePdf(data: InvoicePdfData) {
  const pdfMake = await loadPdfMake()
  const code = (data.invoice.invoiceCode || data.invoice.id).replace(/[^\w-]+/g, '_')
  pdfMake.createPdf(buildInvoicePdfDefinition(data)).download(`bien-lai-${code}.pdf`)
}
