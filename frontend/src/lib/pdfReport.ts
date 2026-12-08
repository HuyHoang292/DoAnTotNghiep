import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces'
import { formatDateTime } from './format'

/** Một mục của báo cáo PDF: bảng chỉ tiêu – giá trị, hoặc bảng dữ liệu nhiều cột. */
export type PdfSection =
  | { kind: 'summary'; heading: string; items: [string, string][] }
  | {
      kind: 'table'
      heading: string
      head: string[]
      rows: string[][]
      /** Căn lề từng cột, mặc định trái. */
      align?: ('left' | 'right' | 'center')[]
      widths?: (string | number)[]
      /** Hiện khi bảng không có dòng nào. */
      empty?: string
      note?: string
    }

export type PdfReport = {
  title: string
  /** Kỳ báo cáo, ví dụ "01/11/2026 – 30/11/2026". */
  period: string
  exportedBy?: string
  sections: PdfSection[]
  filename: string
}

const SYSTEM_NAME = 'HỆ THỐNG XỬ LÝ VI PHẠM GIAO THÔNG BẰNG AI'

// pdfmake (~2 MB kèm font) chỉ được tải khi người dùng bấm xuất PDF
export async function loadPdfMake() {
  const [{ default: pdfMake }, fonts] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/vfs_fonts'),
  ])
  // vfs_fonts 0.2.x xuất thẳng đối tượng vfs; các bản cũ bọc trong { pdfMake: { vfs } }
  const mod = (fonts as { default?: unknown }).default ?? fonts
  const vfs = (mod as { pdfMake?: { vfs: Record<string, string> } }).pdfMake?.vfs ?? (mod as Record<string, string>)
  pdfMake.vfs = vfs
  return pdfMake
}

function sectionContent(section: PdfSection): Content[] {
  const heading: Content = { text: section.heading, style: 'h2' }
  if (section.kind === 'summary') {
    return [
      heading,
      {
        table: {
          widths: ['*', 'auto'],
          body: section.items.map(([label, value]) => [
            { text: label, preserveLeadingSpaces: true },
            { text: value, bold: true, alignment: 'right' },
          ]),
        },
        layout: 'lightHorizontalLines',
      },
    ]
  }
  const align = (i: number) => section.align?.[i] ?? 'left'
  const body = section.rows.length
    ? section.rows.map((row) => row.map((cell, i) => ({ text: cell, alignment: align(i) })))
    : [
        [
          { text: section.empty ?? 'Không có dữ liệu trong kỳ này.', colSpan: section.head.length, italics: true, color: '#64748b', alignment: 'center' as const },
          ...section.head.slice(1).map(() => ({})),
        ],
      ]
  return [
    heading,
    {
      table: {
        headerRows: 1,
        widths: section.widths ?? section.head.map((_, i) => (i === 0 ? '*' : 'auto')),
        body: [section.head.map((h, i) => ({ text: h, style: 'th', alignment: align(i) })), ...body],
      },
      layout: {
        fillColor: (row: number) => (row === 0 ? '#e2e8f0' : row % 2 === 0 ? '#f8fafc' : null),
        hLineColor: () => '#cbd5e1',
        vLineColor: () => '#cbd5e1',
      },
    },
    ...(section.note ? [{ text: section.note, style: 'note' } as Content] : []),
  ]
}

export function buildPdfDefinition(report: PdfReport, exportedAt = new Date()): TDocumentDefinitions {
  return {
    pageSize: 'A4',
    pageMargins: [40, 50, 40, 50],
    info: { title: report.title },
    defaultStyle: { font: 'Roboto', fontSize: 10, color: '#0f172a' },
    styles: {
      system: { fontSize: 9, bold: true, color: '#1d4ed8' },
      h1: { fontSize: 16, bold: true, alignment: 'center', margin: [0, 12, 0, 4] },
      meta: { fontSize: 10, alignment: 'center', color: '#334155' },
      h2: { fontSize: 12, bold: true, margin: [0, 16, 0, 6], color: '#1e3a8a' },
      th: { bold: true, fontSize: 9.5 },
      note: { fontSize: 8.5, italics: true, color: '#64748b', margin: [0, 4, 0, 0] },
    },
    footer: (page, pages) => ({
      columns: [
        { text: `Xuất lúc ${formatDateTime(exportedAt)}`, fontSize: 8, color: '#64748b' },
        { text: `Trang ${page}/${pages}`, fontSize: 8, color: '#64748b', alignment: 'right' },
      ],
      margin: [40, 16, 40, 0],
    }),
    content: [
      { text: SYSTEM_NAME, style: 'system' },
      { text: report.title.toUpperCase(), style: 'h1' },
      { text: `Kỳ báo cáo: ${report.period}`, style: 'meta' },
      ...(report.exportedBy ? [{ text: `Người xuất: ${report.exportedBy}`, style: 'meta' } as Content] : []),
      ...report.sections.flatMap(sectionContent),
    ],
  }
}

/** Tạo và tải xuống file PDF của báo cáo. */
export async function exportPdfReport(report: PdfReport) {
  const pdfMake = await loadPdfMake()
  pdfMake.createPdf(buildPdfDefinition(report)).download(report.filename)
}
