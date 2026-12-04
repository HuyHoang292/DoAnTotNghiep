/**
 * invoicePayment.js
 *
 * Xác nhận một hóa đơn đã được nộp bằng chuyển khoản. Dùng chung cho:
 *  - cán bộ xác nhận theo báo nộp hoặc xác nhận thẳng trên hóa đơn (paymentReportController),
 *  - hệ thống tự xác nhận khi SePay báo có giao dịch khớp (sepayWebhook),
 *  - cán bộ gán giao dịch ngân hàng chưa khớp vào hóa đơn (bankTransactionController).
 */

const db = require('../db/knex');
const { createInvoiceNotification, sendInvoiceEmail } = require('./notifications');

const PAYABLE = ['UNPAID', 'OVERDUE'];

function formatCurrency(value) {
  return `${Number(value).toLocaleString('vi-VN')} đ`;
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

/**
 * Xác nhận hóa đơn đã nộp, chạy bên trong giao dịch trx của nơi gọi:
 * hóa đơn PAID, các báo nộp đang chờ → CONFIRMED, audit log, thông báo trong app.
 *
 *   officer  người xác nhận ({ id }); null = hệ thống tự xác nhận (SePay)
 *   source   'OFFICER' | 'SEPAY' | 'SEPAY_MANUAL' (ghi vào audit log)
 *
 * Trả về { ok: true, notification } hoặc { status, error }. Email gửi SAU khi commit, do nơi gọi đảm nhận
 * (dùng confirmInvoicePayment bên dưới nếu không cần gộp với thao tác khác).
 */
async function confirmInvoicePaymentInTrx(trx, {
  invoiceId, reportId = null, bankRef, officer = null, source = 'OFFICER', ip = null, bankTransactionId = null,
}) {
  const invoice = await findInvoice(invoiceId, { trx });
  if (!invoice) return { status: 404, error: 'Không tìm thấy hóa đơn.' };

  if (reportId) {
    const report = await trx('payment_reports').where('id', reportId).forUpdate().first();
    if (!report || report.status !== 'PENDING') {
      return { status: 409, error: 'Báo nộp này đã được xử lý.' };
    }
  }

  // Điều kiện trạng thái nằm trong câu UPDATE: hai nơi cùng xác nhận thì chỉ một nơi thành công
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

  const officerId = officer?.id ?? null;
  await trx('payment_reports')
    .where({ invoice_id: invoiceId, status: 'PENDING' })
    .update({ status: 'CONFIRMED', bank_ref: bankRef, reviewed_by: officerId, reviewed_at: now, updated_at: now });

  await trx('audit_logs').insert({
    user_id: officerId,
    action: officerId ? 'CONFIRM_PAYMENT' : 'AUTO_CONFIRM_PAYMENT',
    target_table: 'invoices',
    target_id: invoiceId,
    old_data: JSON.stringify({ status: invoice.status }),
    new_data: JSON.stringify({
      status: 'PAID', method: 'VIETQR', bankRef, source, reportId: reportId || null, bankTransactionId,
    }),
    ip_address: ip || null,
  });

  const by = officerId ? 'Cán bộ CSGT đã xác nhận' : 'Hệ thống đã ghi nhận';
  const notification = await createInvoiceNotification({
    userId: invoice.owner_id,
    invoiceId,
    title: `Nộp phạt thành công biên lai ${invoice.invoice_code}`,
    message: `${by} bạn nộp ${formatCurrency(invoice.amount)} cho biên lai ${invoice.invoice_code} `
      + `(phương tiện ${invoice.license_plate}) bằng chuyển khoản, mã giao dịch ${bankRef}. Cảm ơn bạn đã chấp hành.`,
  }, trx);
  return { ok: true, notification, invoice };
}

/** Như confirmInvoicePaymentInTrx nhưng tự mở giao dịch và gửi email sau khi commit. */
async function confirmInvoicePayment(params) {
  const result = await db.transaction((trx) => confirmInvoicePaymentInTrx(trx, params));
  if (result.ok && result.notification) sendInvoiceEmail(result.notification);
  return result;
}

module.exports = {
  PAYABLE,
  formatCurrency,
  findInvoice,
  payableError,
  confirmInvoicePaymentInTrx,
  confirmInvoicePayment,
};
