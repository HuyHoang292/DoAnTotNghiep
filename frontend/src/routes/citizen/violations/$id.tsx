import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ArrowLeft, MapPin, ScanLine, CalendarClock } from 'lucide-react'
import { getCitizenDashboard } from '@/lib/api'
import {
  EmptyState,
  PageHeader,
  EvidenceImage,
  PlateTag,
  ViolationStatusBadge,
} from '@/components/ui'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format'
import { VEHICLE_TYPE_LABEL, VIOLATION_TYPE_LABEL } from '@/lib/types'
import type { Vehicle, Violation, Invoice } from '@/lib/types'

export const Route = createFileRoute('/citizen/violations/$id')({
  component: ViolationDetail,
})

// Mã lỗi hiển thị cho công dân; số tiền phạt lấy từ dữ liệu vi phạm (theo loại xe)
const FINE_CODE: Record<string, string> = {
  RED_LIGHT: 'ĐBT-01',
  WRONG_LANE: 'ĐBT-02',
  SPEEDING: 'ĐBT-03',
  ILLEGAL_PARKING: 'ĐBT-04',
  HELMET_LESS: 'ĐBT-05',
  WRONG_WAY: 'ĐBT-06',
}

// Nghị định 168/2024/NĐ-CP: Điều 6 áp dụng cho ô tô, Điều 7 cho xe máy
const FINE_ARTICLE: Record<string, string> = { CAR: 'Điều 6 ', TRUCK: 'Điều 6 ', BUS: 'Điều 6 ', MOTORBIKE: 'Điều 7 ' }

function ViolationDetail() {
  const { id } = Route.useParams()
  const navigate = useNavigate()

  const [violations, setViolations] = useState<Violation[]>([])
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const data = await getCitizenDashboard()
        if (cancelled) return
        setViolations(data.violations ?? [])
        setVehicles(data.vehicles ?? [])
        setInvoices(data.invoices ?? [])
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Không tải được dữ liệu.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [id])

  if (loading) return <p className="text-sm text-slate-500">Đang tải...</p>
  if (error) return <EmptyState title="Lỗi tải dữ liệu" description={error} />

  const violation = violations.find((v) => v.id === id)
  if (!violation) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <EmptyState title="Không tìm thấy vi phạm" />
      </div>
    )
  }

  const vehicle = vehicles.find((v) => v.id === violation.vehicleId)
  const invoice = invoices.find((i) => i.violationId === violation.id)
  const fineVehicleType = violation.fineVehicleType ?? ''
  const plate = vehicle?.licensePlate || violation.correctedPlateText || violation.detectedPlateText

  return (
    <>
      <PageHeader
        title={`Chi tiết vi phạm`}
        description={VIOLATION_TYPE_LABEL[violation.violationType]}
        actions={
          <div className="flex items-center gap-2">
            <ViolationStatusBadge status={violation.status} />
            <Link
              to="/citizen/violations"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" /> Quay lại
            </Link>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Cột trái */}
        <div className="space-y-4 lg:col-span-2">
          {/* Ảnh chứng cứ */}
          <figure className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <EvidenceImage
              src={violation.evidenceImageUrl}
              plateBox={violation.plateBox}
              plateText={plate}
              alt={`Ảnh chứng cứ vi phạm ${violation.id}`}
            />
            <figcaption className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
              {violation.source === 'OFFICER' ? 'Ảnh chứng cứ do cán bộ CSGT ghi nhận' : 'Ảnh chứng cứ ghi nhận bởi hệ thống AI'}
              {violation.cameraLocation ? ` tại ${violation.cameraLocation}` : ''}
              {violation.plateBox ? '. Biển số xe vi phạm được ghi trên khung đỏ.' : ''}
            </figcaption>
          </figure>

          {/* Thông tin vi phạm */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 font-semibold text-slate-900">Thông tin vi phạm</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Info
                icon={<CalendarClock className="size-4" />}
                label="Thời gian vi phạm"
                value={formatDateTime(violation.detectedAt)}
              />
              <Info
                icon={<MapPin className="size-4" />}
                label="Vị trí"
                value={violation.cameraLocation || '—'}
              />
              <Info
                icon={<ScanLine className="size-4" />}
                label="Biển số vi phạm"
                value={plate}
              />
              {violation.dueDate && (
                <Info
                  icon={<CalendarClock className="size-4" />}
                  label="Hạn xử lý"
                  value={formatDate(violation.dueDate)}
                />
              )}
            </div>
          </section>

          {/* Căn cứ xử phạt */}
          {violation.fineDefaultAmount != null && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-2 font-semibold text-slate-900">Căn cứ xử phạt</h2>
              <p className="text-sm text-slate-500">{FINE_ARTICLE[fineVehicleType] ?? ''}Nghị định 168/2024/NĐ-CP</p>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <span>
                  Mã lỗi: <span className="font-medium text-slate-800">{FINE_CODE[violation.violationType] ?? '—'}</span>
                </span>
                {VEHICLE_TYPE_LABEL[fineVehicleType] && (
                  <span>
                    Loại xe: <span className="font-medium text-slate-800">{VEHICLE_TYPE_LABEL[fineVehicleType]}</span>
                  </span>
                )}
                <span>
                  Mức phạt dự kiến:{' '}
                  <span className="font-semibold text-red-600">{formatCurrency(violation.fineDefaultAmount)}</span>
                </span>
                {violation.fineMinAmount != null && violation.fineMaxAmount != null && (
                  <span>
                    Khung phạt:{' '}
                    <span className="font-medium text-slate-800">
                      {formatCurrency(violation.fineMinAmount)} – {formatCurrency(violation.fineMaxAmount)}
                    </span>
                  </span>
                )}
              </div>
            </section>
          )}
        </div>

        {/* Cột phải */}
        <aside className="space-y-4">
          {/* Phương tiện */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 font-semibold text-slate-900">Phương tiện</h2>
            {vehicle ? (
              <div className="space-y-2 text-sm">
                <PlateTag value={vehicle.licensePlate} />
                <p className="text-slate-700">
                  {vehicle.brand} {vehicle.model} · {vehicle.color}
                </p>
                <Link
                  to="/citizen/vehicles/$id"
                  params={{ id: vehicle.id }}
                  className="text-sm text-blue-600 hover:underline"
                >
                  Xem chi tiết xe →
                </Link>
              </div>
            ) : (
              <p className="text-sm text-slate-500">Chưa xác định phương tiện.</p>
            )}
          </section>

          {/* Hóa đơn */}
          {invoice && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 font-semibold text-slate-900">Hóa đơn xử phạt</h2>
              <p className="text-sm text-slate-700">
                {invoice.invoiceCode || invoice.id}
              </p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {formatCurrency(invoice.amount)}
              </p>
              {invoice.dueDate && (
                <p className="mt-0.5 text-xs text-slate-500">
                  Hạn nộp: {formatDate(invoice.dueDate)}
                </p>
              )}
              <button
                type="button"
                onClick={() => navigate({ to: '/citizen/invoices/$id', params: { id: invoice.id } })}
                className="mt-3 w-full rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 active:bg-blue-800"
              >
                {invoice.status === 'PAID' ? 'Xem hóa đơn' : 'Nộp phạt ngay'}
              </button>
            </section>
          )}
        </aside>
      </div>
    </>
  )
}

function Info({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label: string
  value: string
}) {
  return (
    <div className="flex items-start gap-2">
      <span className="mt-0.5 shrink-0 text-slate-400">{icon}</span>
      <div className="min-w-0">
        <p className="text-xs text-slate-500">{label}</p>
        <p className="mt-0.5 text-sm font-medium text-slate-900 break-words">{value}</p>
      </div>
    </div>
  )
}
