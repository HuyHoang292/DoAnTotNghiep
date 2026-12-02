/**
 * paymentReportController.js
 *
 * Nộp phạt bằng chuyển khoản VietQR, cán bộ xác nhận thủ công.
 *
 * Luồng:
 *  1. Công dân mở biên lai → GET /api/citizen/invoices/:id/vietqr
 *     → nhận mã VietQR (số tài khoản, số tiền, nội dung chuẩn "CSGT <mã biên lai> <lỗi> <tên>").
 *  2. Công dân quét mã, chuyển khoản trên app ngân hàng, chụp bill.
 *  3. Công dân bấm "Tôi đã chuyển khoản", đính kèm ảnh bill
 *     → POST /api/citizen/invoices/:id/payment-reports → báo nộp PENDING.
 *  4. Cán bộ xem danh sách chờ (GET /api/officer/payment-reports), đối chiếu bill với sao kê ngân hàng:
 *     - Khớp → POST /api/officer/payment-reports/:id/confirm (nhập mã giao dịch trên sao kê) → hóa đơn PAID.
 *     - Không khớp → POST /api/officer/payment-reports/:id/reject (ghi lý do) → công dân được báo để nộp lại.
 *     Công dân chuyển khoản mà không báo: cán bộ xác nhận thẳng trên hóa đơn
 *     POST /api/officer/invoices/:id/confirm-payment.
 */

const crypto = require('crypto');
const db = require('../db/knex');
const vietqr = require('../services/vietqr');
const { uploadImage, isDataUrlImage } = require('../services/imageStorage');
const { createInvoiceNotification, sendInvoiceEmail } = require('../services/notifications');
const { mapInvoice } = require('../utils/mappers');

const PAYABLE = ['UNPAID', 'OVERDUE'];

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function formatCurrency(value) {
  return `${Number(value).toLocaleString('vi-VN')} đ`;
}

function mapPaymentReport(row) {
  return {
    id: row.id,
    invoiceId: row.invoice_id,
    userId: row.user_id ?? null,
    method: row.method,
    amount: Number(row.amount),
    transferContent: row.transfer_content,
    citizenNote: row.citizen_note ?? null,
    receiptUrl: row.receipt_url,
    status: row.status,
    bankRef: row.bank_ref ?? null,
    reviewedBy: row.reviewed_by ?? null,
    reviewedByName: row.reviewed_by_name ?? null,
    reviewedAt: toIso(row.reviewed_at),
    rejectReason: row.reject_reason ?? null,
    createdAt: toIso(row.created_at),
    // Các trường kèm theo khi cán bộ xem danh sách
    invoiceCode: row.invoice_code ?? undefined,
    invoiceStatus: row.invoice_status ?? undefined,
    licensePlate: row.license_plate ?? undefined,
    ownerName: row.owner_name ?? undefined,
    violationType: row.violation_type ?? undefined,
  };
}

/** Hóa đơn kèm loại vi phạm, biển số và chủ xe; lọc theo chủ xe nếu truyền ownerId. */
function findInvoice(invoiceId, { ownerId, trx = db } = {}) {
  const query = trx('invoices as i')
    .join('violations as v', 'v.id', 'i.violation_id')
    .join('vehicles as veh', 'veh.id', 'v.vehicle_id')
    .join('users as u', 'u.id', 'veh.owner_id')
    .where('i.id', invoiceId)
    .select('i.*', 'v.violation_type', 'veh.license_plate', 'veh.owner_id', 'u.full_name as owner_name');
  if (ownerId) query.andWhere('veh.owner_id', ownerId);
  return query.first();
}

function payableError(invoice) {
  if (invoice.status === 'PAID') return 'Hóa đơn đã được thanh toán.';
  if (invoice.status === 'CANCELLED') return 'Hóa đơn đã bị huỷ, không thể thanh toán.';
  return null;
}

// ════════════════════════════════════════════════════════════════════════════
// CÔNG DÂN
// ════════════════════════════════════════════════════════════════════════════

// GET /api/citizen/invoices/:id/vietqr
exports.getInvoiceVietQr = async (req, res) => {
  try {
    const invoice = await findInvoice(req.params.id, { ownerId: req.user.id });
    if (!invoice) return res.status(404).json({ message: 'Không tìm thấy hóa đơn.' });
    const blocked = payableError(invoice);
    if (blocked) return res.status(400).json({ message: blocked });
    if (!vietqr.isConfigured()) {
      return res.status(503).json({ message: 'Hệ thống chưa cấu hình tài khoản nhận tiền phạt (VIETQR_* trong .env).' });
    }
    const qr = await vietqr.buildInvoiceQr(invoice);
    return res.json(qr);
  } catch (error) {
    console.error('Build VietQR error:', error);
    return res.status(500).json({ message: 'Không tạo được mã VietQR.' });
  }
};

// GET /api/citizen/invoices/:id/payment-reports
exports.listMyPaymentReports = async (req, res) => {
  try {
    const invoice = await findInvoice(req.params.id, { ownerId: req.user.id });
    if (!invoice) return res.status(404).json({ message: 'Không tìm thấy hóa đơn.' });
    const rows = await db('payment_reports').where('invoice_id', invoice.id).orderBy('created_at', 'desc');
    return res.json({ reports: rows.map(mapPaymentReport) });
  } catch (error) {
    console.error('List payment reports error:', error);
    return res.status(500).json({ message: 'Không tải được lịch sử báo nộp.' });
  }
};

// POST /api/citizen/invoices/:id/payment-reports   body: { receiptImage: dataURL, note? }
exports.createPaymentReport = async (req, res) => {
  try {
    const invoice = await findInvoice(req.params.id, { ownerId: req.user.id });
    if (!invoice) return res.status(404).json({ message: 'Không tìm thấy hóa đơn.' });
    const blocked = payableError(invoice);
    if (blocked) return res.status(400).json({ message: blocked });

    const receiptImage = req.body?.receiptImage;
    if (!isDataUrlImage(receiptImage)) {
      return res.status(400).json({ message: 'Vui lòng đính kèm ảnh bill chuyển khoản (JPG, PNG hoặc WEBP).' });
    }
    const note = String(req.body?.note || '').trim().slice(0, 255) || null;

    const pending = await db('payment_reports').where({ invoice_id: invoice.id, status: 'PENDING' }).first();
    if (pending) {
      return res.status(409).json({ message: 'Bạn đã gửi báo nộp cho biên lai này, vui lòng chờ cán bộ xác nhận.' });
    }

    let uploaded;
    try {
      uploaded = await uploadImage(receiptImage, { subfolder: 'payment-receipts' });
    } catch (error) {
      console.error('Upload receipt error:', error.message);
      return res.status(502).json({ message: `Không tải được ảnh bill lên: ${error.message}` });
    }

    const id = crypto.randomUUID();
    const inserted = await db.transaction(async (trx) => {
      // Khoá dòng hóa đơn để các yêu cầu cho cùng biên lai chạy lần lượt, rồi kiểm tra lại:
      // hai lần bấm gần nhau không tạo hai báo nộp. (Không khoá trên payment_reports vì khi chưa có dòng nào,
      // MySQL dùng gap lock và hai giao dịch cùng chèn sẽ bị deadlock.)
      const locked = await trx('invoices').where('id', invoice.id).forUpdate().first();
      if (!locked || !PAYABLE.includes(locked.status)) return false;
      const dup = await trx('payment_reports').where({ invoice_id: invoice.id, status: 'PENDING' }).first();
      if (dup) return false;
      await trx('payment_reports').insert({
        id,
        invoice_id: invoice.id,
        user_id: req.user.id,
        method: 'VIETQR',
        amount: invoice.amount,
        transfer_content: vietqr.transferContent({
          invoiceCode: invoice.invoice_code,
          violationType: invoice.violation_type,
          payerName: invoice.owner_name,
        }),
        citizen_note: note,
        receipt_url: uploaded.url,
        receipt_public_id: uploaded.publicId,
        status: 'PENDING',
        created_at: new Date(),
        updated_at: new Date(),
      });
      return true;
    });
    if (!inserted) {
      return res.status(409).json({ message: 'Bạn đã gửi báo nộp cho biên lai này, vui lòng chờ cán bộ xác nhận.' });
    }

    const report = await db('payment_reports').where('id', id).first();
    return res.status(201).json({
      report: mapPaymentReport(report),
      message: 'Đã gửi báo nộp phạt. Cán bộ sẽ đối chiếu và xác nhận trong thời gian sớm nhất.',
    });
  } catch (error) {
    console.error('Create payment report error:', error);
    return res.status(500).json({ message: 'Không gửi được báo nộp phạt.' });
  }
};

// ════════════════════════════════════════════════════════════════════════════
// CÁN BỘ
// ════════════════════════════════════════════════════════════════════════════

// GET /api/officer/payment-reports?status=PENDING|CONFIRMED|REJECTED|all  (mặc định PENDING)
exports.listPaymentReports = async (req, res) => {
  try {
    const status = String(req.query.status || 'PENDING').toUpperCase();
    const query = db('payment_reports as r')
      .join('invoices as i', 'i.id', 'r.invoice_id')
      .join('violations as v', 'v.id', 'i.violation_id')
      .leftJoin('vehicles as veh', 'veh.id', 'v.vehicle_id')
      .leftJoin('users as u', 'u.id', 'r.user_id')
      .leftJoin('users as o', 'o.id', 'r.reviewed_by')
      .select(
        'r.*',
        'i.invoice_code',
        'i.status as invoice_status',
        'veh.license_plate',
        'u.full_name as owner_name',
        'v.violation_type',
        'o.full_name as reviewed_by_name',
      )
      .orderBy('r.created_at', status === 'PENDING' ? 'asc' : 'desc');
    if (status !== 'ALL') {
      if (!['PENDING', 'CONFIRMED', 'REJECTED'].includes(status)) {
        return res.status(400).json({ message: 'Trạng thái không hợp lệ.' });
      }
      query.where('r.status', status);
    }
    const rows = await query;
    return res.json({ reports: rows.map(mapPaymentReport) });
  } catch (error) {
    console.error('Officer list payment reports error:', error);
    return res.status(500).json({ message: 'Không tải được danh sách báo nộp.' });
  }
};

function readBankRef(body) {
  const bankRef = String(body?.bankRef || '').trim();
  if (bankRef.length < 4 || bankRef.length > 100) return null;
  return bankRef;
}

/**
 * Xác nhận hóa đơn đã nộp (dùng chung cho xác nhận theo báo nộp và xác nhận thẳng trên hóa đơn).
 * Mọi thay đổi trong một giao dịch: hóa đơn PAID, các báo nộp đang chờ → CONFIRMED, audit log, thông báo.
 * Trả về { error, status } khi không thực hiện được.
 */
async function confirmInvoicePayment({ invoiceId, reportId, bankRef, officer, ip }) {
  let notification = null;
  const result = await db.transaction(async (trx) => {
    const invoice = await findInvoice(invoiceId, { trx });
    if (!invoice) return { status: 404, error: 'Không tìm thấy hóa đơn.' };

    if (reportId) {
      const report = await trx('payment_reports').where('id', reportId).forUpdate().first();
      if (!report || report.status !== 'PENDING') {
        return { status: 409, error: 'Báo nộp này đã được xử lý.' };
      }
    }

    // Điều kiện trạng thái nằm trong câu UPDATE: hai cán bộ cùng xác nhận thì chỉ một người thành công
    const now = new Date();
    const changed = await trx('invoices')
      .where('id', invoiceId)
      .whereIn('status', PAYABLE)
      .update({
        status: 'PAID',
        payment_method: 'VIETQR',
        transaction_id: bankRef,
        paid_at: now,
        updated_at: now,
      });
    if (changed === 0) {
      return { status: 409, error: payableError(invoice) || 'Hóa đơn không ở trạng thái chờ nộp.' };
    }

    await trx('payment_reports')
      .where({ invoice_id: invoiceId, status: 'PENDING' })
      .update({ status: 'CONFIRMED', bank_ref: bankRef, reviewed_by: officer.id, reviewed_at: now, updated_at: now });

    await trx('audit_logs').insert({
      user_id: officer.id,
      action: 'CONFIRM_PAYMENT',
      target_table: 'invoices',
      target_id: invoiceId,
      old_data: JSON.stringify({ status: invoice.status }),
      new_data: JSON.stringify({ status: 'PAID', method: 'VIETQR', bankRef, reportId: reportId || null }),
      ip_address: ip || null,
    });

    notification = await createInvoiceNotification({
      userId: invoice.owner_id,
      invoiceId,
      title: `Nộp phạt thành công biên lai ${invoice.invoice_code}`,
      message: `Cán bộ CSGT đã xác nhận bạn nộp ${formatCurrency(invoice.amount)} cho biên lai ${invoice.invoice_code} `
        + `(phương tiện ${invoice.license_plate}) bằng chuyển khoản, mã giao dịch ${bankRef}. Cảm ơn bạn đã chấp hành.`,
    }, trx);
    return { ok: true };
  });

  if (result.ok && notification) sendInvoiceEmail(notification);
  return result;
}

// POST /api/officer/payment-reports/:id/confirm   body: { bankRef }
exports.confirmPaymentReport = async (req, res) => {
  try {
    const bankRef = readBankRef(req.body);
    if (!bankRef) {
      return res.status(400).json({ message: 'Nhập mã giao dịch trên sao kê ngân hàng (4–100 ký tự).' });
    }
    const report = await db('payment_reports').where('id', req.params.id).first();
    if (!report) return res.status(404).json({ message: 'Không tìm thấy báo nộp.' });

    const result = await confirmInvoicePayment({
      invoiceId: report.invoice_id, reportId: report.id, bankRef, officer: req.user, ip: req.ip,
    });
    if (!result.ok) return res.status(result.status).json({ message: result.error });

    const [updated, invoice] = await Promise.all([
      db('payment_reports').where('id', report.id).first(),
      db('invoices').where('id', report.invoice_id).first(),
    ]);
    return res.json({
      report: mapPaymentReport(updated),
      invoice: mapInvoice(invoice),
      message: `Đã xác nhận nộp phạt biên lai ${invoice.invoice_code}.`,
    });
  } catch (error) {
    console.error('Confirm payment report error:', error);
    return res.status(500).json({ message: 'Không xác nhận được báo nộp.' });
  }
};

// POST /api/officer/invoices/:id/confirm-payment   body: { bankRef }
exports.confirmInvoicePaymentDirect = async (req, res) => {
  try {
    const bankRef = readBankRef(req.body);
    if (!bankRef) {
      return res.status(400).json({ message: 'Nhập mã giao dịch trên sao kê ngân hàng (4–100 ký tự).' });
    }
    const result = await confirmInvoicePayment({
      invoiceId: req.params.id, bankRef, officer: req.user, ip: req.ip,
    });
    if (!result.ok) return res.status(result.status).json({ message: result.error });

    const invoice = await db('invoices').where('id', req.params.id).first();
    return res.json({ invoice: mapInvoice(invoice), message: `Đã xác nhận nộp phạt biên lai ${invoice.invoice_code}.` });
  } catch (error) {
    console.error('Confirm invoice payment error:', error);
    return res.status(500).json({ message: 'Không xác nhận được thanh toán.' });
  }
};

// POST /api/officer/payment-reports/:id/reject   body: { reason }
exports.rejectPaymentReport = async (req, res) => {
  try {
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 5 || reason.length > 255) {
      return res.status(400).json({ message: 'Lý do từ chối từ 5 đến 255 ký tự.' });
    }

    let notification = null;
    const result = await db.transaction(async (trx) => {
      const report = await trx('payment_reports').where('id', req.params.id).forUpdate().first();
      if (!report) return { status: 404, error: 'Không tìm thấy báo nộp.' };
      if (report.status !== 'PENDING') return { status: 409, error: 'Báo nộp này đã được xử lý.' };

      const now = new Date();
      await trx('payment_reports').where('id', report.id).update({
        status: 'REJECTED', reject_reason: reason, reviewed_by: req.user.id, reviewed_at: now, updated_at: now,
      });
      await trx('audit_logs').insert({
        user_id: req.user.id,
        action: 'REJECT_PAYMENT_REPORT',
        target_table: 'payment_reports',
        target_id: report.id,
        old_data: JSON.stringify({ status: 'PENDING' }),
        new_data: JSON.stringify({ status: 'REJECTED', reason }),
        ip_address: req.ip || null,
      });

      const invoice = await trx('invoices').where('id', report.invoice_id).first();
      if (report.user_id) {
        notification = await createInvoiceNotification({
          userId: report.user_id,
          invoiceId: report.invoice_id,
          title: `Báo nộp phạt biên lai ${invoice.invoice_code} chưa được xác nhận`,
          message: `Cán bộ CSGT chưa xác nhận được khoản chuyển khoản của bạn. Lý do: ${reason}. `
            + 'Vui lòng kiểm tra lại và gửi báo nộp mới kèm ảnh bill rõ ràng.',
        }, trx);
      }
      return { ok: true, reportId: report.id };
    });

    if (!result.ok) return res.status(result.status).json({ message: result.error });
    if (notification) sendInvoiceEmail(notification);

    const updated = await db('payment_reports').where('id', result.reportId).first();
    return res.json({ report: mapPaymentReport(updated), message: 'Đã từ chối báo nộp.' });
  } catch (error) {
    console.error('Reject payment report error:', error);
    return res.status(500).json({ message: 'Không từ chối được báo nộp.' });
  }
};

exports.mapPaymentReport = mapPaymentReport;
