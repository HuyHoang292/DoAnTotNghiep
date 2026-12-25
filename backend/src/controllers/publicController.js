const db = require('../db/knex');
const { joinFine, FINE_AMOUNT_COLUMNS } = require('../db/fineRates');
const { mapInvoice } = require('../utils/mappers');
const { normalizePlate } = require('./violation/helpers');

// Giới hạn đơn giản theo IP để tránh dò hàng loạt biển số: tối đa 30 lượt / phút
const WINDOW_MS = 60 * 1000;
const MAX_PER_WINDOW = 30;
const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now - entry.start > WINDOW_MS) {
    hits.set(ip, { start: now, count: 1 });
    if (hits.size > 5000) {
      for (const [key, value] of hits) if (now - value.start > WINDOW_MS) hits.delete(key);
    }
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_PER_WINDOW;
}

const PLATE_SQL = (col) => `REPLACE(REPLACE(REPLACE(UPPER(${col}), ' ', ''), '.', ''), '-', '')`;

/**
 * Tra cứu phạt nguội công khai theo biển số (không cần đăng nhập).
 * Chỉ trả vi phạm đã được xác minh (bỏ AI_PENDING / REJECTED) và không lộ thông tin cá nhân chủ xe.
 */
exports.lookupViolations = async (req, res) => {
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || 'unknown';
  if (rateLimited(ip)) {
    return res.status(429).json({ message: 'Bạn tra cứu quá nhiều lần, vui lòng thử lại sau 1 phút.' });
  }

  const raw = String(req.query.plate || '').trim();
  const key = normalizePlate(raw);
  if (!/^[0-9]{2}[A-Z][A-Z0-9]{0,2}[0-9]{4,6}$/.test(key)) {
    return res.status(400).json({ message: 'Biển số không hợp lệ. Ví dụ: 51A-602.16 hoặc 75G1-076.82' });
  }

  try {
    const rows = await db('violations as v')
      .leftJoin('vehicles as veh', 'veh.id', 'v.vehicle_id')
      .leftJoin('cameras as c', 'c.id', 'v.camera_id')
      .modify(joinFine)
      .leftJoin('invoices as i', 'i.violation_id', 'v.id')
      .whereNotIn('v.status', ['AI_PENDING', 'REJECTED'])
      .where(function () {
        this.whereRaw(`${PLATE_SQL('veh.license_plate')} = ?`, [key])
          .orWhereRaw(`${PLATE_SQL('v.corrected_plate_text')} = ?`, [key])
          .orWhereRaw(`${PLATE_SQL('v.detected_plate_text')} = ?`, [key]);
      })
      .select(
        'v.id',
        'v.violation_type',
        'v.detected_at',
        'v.status',
        'v.evidence_image_url',
        'v.detected_plate_text',
        'v.corrected_plate_text',
        'veh.license_plate',
        'veh.vehicle_type',
        'veh.color',
        'c.location_name',
        'c.road_segment',
        'f.title as fine_title',
        ...FINE_AMOUNT_COLUMNS,
        'i.id as invoice_id',
        'i.violation_id',
        'i.invoice_code',
        'i.amount',
        'i.issue_date',
        'i.due_date',
        'i.status as invoice_status',
        'i.payment_method',
        'i.paid_at',
        'i.created_at',
      )
      .orderBy('v.detected_at', 'desc');

    const violations = rows
      // Biên lai đã huỷ thì vi phạm coi như không còn phải nộp
      .filter((r) => r.invoice_status !== 'CANCELLED')
      .map((r) => {
        const invoice = r.invoice_id
          ? mapInvoice({ ...r, id: r.invoice_id, status: r.invoice_status })
          : null;
        return {
          id: r.id,
          plate: r.license_plate || r.corrected_plate_text || r.detected_plate_text,
          vehicleType: r.vehicle_type || null,
          vehicleColor: r.color || null,
          violationType: r.violation_type,
          violationTitle: r.fine_title || null,
          detectedAt: r.detected_at ? new Date(r.detected_at).toISOString() : null,
          location: [r.location_name, r.road_segment].filter(Boolean).join(' - ') || null,
          evidenceImageUrl: r.evidence_image_url || null,
          amount: invoice ? invoice.amount : r.default_amount != null ? Number(r.default_amount) : null,
          // Đã nộp phạt / chưa nộp: dựa trên biên lai; chưa có biên lai = đang chờ lập biên lai
          resolved: invoice?.status === 'PAID',
          invoice: invoice
            ? {
                invoiceCode: invoice.invoiceCode,
                status: invoice.status,
                dueDate: invoice.dueDate,
                paidAt: invoice.paidAt,
              }
            : null,
        };
      });

    return res.json({
      plate: raw.toUpperCase(),
      total: violations.length,
      unresolved: violations.filter((v) => !v.resolved).length,
      violations,
    });
  } catch (error) {
    console.error('Public lookup error:', error);
    return res.status(500).json({ message: 'Không thể tra cứu lúc này, vui lòng thử lại.' });
  }
};
