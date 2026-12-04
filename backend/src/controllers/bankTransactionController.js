/**
 * bankTransactionController.js
 *
 * - Webhook SePay: POST /api/webhooks/sepay (không dùng JWT, xác thực bằng API key của SePay).
 * - Cán bộ xử lý giao dịch ngân hàng hệ thống chưa tự khớp được:
 *     GET  /api/officer/bank-transactions?status=UNRESOLVED|ALL|<trạng thái>   (mặc định UNRESOLVED)
 *     POST /api/officer/bank-transactions/:id/assign   body: { invoiceCode } hoặc { invoiceId }
 *     POST /api/officer/bank-transactions/:id/dismiss  body: { note }
 */

const db = require('../db/knex');
const sepay = require('../services/sepayWebhook');
const { sendInvoiceEmail } = require('../services/notifications');
const { confirmInvoicePaymentInTrx } = require('../services/invoicePayment');
const { mapInvoice } = require('../utils/mappers');

const STATUSES = [
  'MATCHED', 'MANUAL_MATCHED', 'UNMATCHED', 'AMOUNT_MISMATCH', 'INVOICE_NOT_PAYABLE', 'IGNORED', 'DISMISSED',
];

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function mapBankTransaction(row) {
  return {
    id: row.id,
    provider: row.provider,
    providerTxnId: row.provider_txn_id,
    gateway: row.gateway ?? null,
    accountNumber: row.account_number ?? null,
    transferType: row.transfer_type,
    amount: Number(row.amount),
    content: row.content ?? null,
    referenceCode: row.reference_code ?? null,
    transactionDate: toIso(row.transaction_date),
    invoiceId: row.invoice_id ?? null,
    invoiceCode: row.invoice_code ?? null,
    invoiceStatus: row.invoice_status ?? null,
    invoiceAmount: row.invoice_amount != null ? Number(row.invoice_amount) : null,
    matchStatus: row.match_status,
    matchNote: row.match_note ?? null,
    resolvedBy: row.resolved_by ?? null,
    resolvedByName: row.resolved_by_name ?? null,
    resolvedAt: toIso(row.resolved_at),
    createdAt: toIso(row.created_at),
  };
}

function loadTransaction(id) {
  return db('bank_transactions as t')
    .leftJoin('invoices as i', 'i.id', 't.invoice_id')
    .leftJoin('users as o', 'o.id', 't.resolved_by')
    .where('t.id', id)
    .select('t.*', 'i.invoice_code', 'i.status as invoice_status', 'i.amount as invoice_amount',
      'o.full_name as resolved_by_name')
    .first();
}

// ════════════════════════════════════════════════════════════════════════════
// WEBHOOK SEPAY
// ════════════════════════════════════════════════════════════════════════════

// POST /api/webhooks/sepay
exports.sepayWebhook = async (req, res) => {
  if (!sepay.isConfigured()) {
    return res.status(503).json({ success: false, message: 'Chưa cấu hình SEPAY_WEBHOOK_KEY.' });
  }
  if (!sepay.verifyAuthorization(req.headers.authorization)) {
    return res.status(401).json({ success: false, message: 'Sai API key.' });
  }
  try {
    const result = await sepay.handleSepayWebhook(req.body);
    if (result.error) return res.status(400).json({ success: false, message: result.error });
    if (result.duplicate) {
      // Đã nhận trước đó: vẫn trả success để SePay không gửi lại nữa
      return res.status(200).json({ success: true, duplicate: true, matchStatus: result.matchStatus });
    }
    console.log(`SePay: giao dịch #${result.id} → ${result.matchStatus}${result.invoiceId ? ` (${result.invoiceId})` : ''}`);
    return res.status(200).json({ success: true, matchStatus: result.matchStatus });
  } catch (error) {
    // Trả lỗi 500 để SePay gửi lại sau
    console.error('SePay webhook error:', error);
    return res.status(500).json({ success: false, message: 'Lỗi xử lý giao dịch.' });
  }
};

// ════════════════════════════════════════════════════════════════════════════
// CÁN BỘ
// ════════════════════════════════════════════════════════════════════════════

// GET /api/officer/bank-transactions?status=UNRESOLVED|ALL|<trạng thái>
exports.listBankTransactions = async (req, res) => {
  try {
    const status = String(req.query.status || 'UNRESOLVED').toUpperCase();
    const query = db('bank_transactions as t')
      .leftJoin('invoices as i', 'i.id', 't.invoice_id')
      .leftJoin('users as o', 'o.id', 't.resolved_by')
      .select('t.*', 'i.invoice_code', 'i.status as invoice_status', 'i.amount as invoice_amount',
        'o.full_name as resolved_by_name')
      .orderBy('t.created_at', status === 'UNRESOLVED' ? 'asc' : 'desc')
      .orderBy('t.id', status === 'UNRESOLVED' ? 'asc' : 'desc')
      .limit(500);
    if (status === 'UNRESOLVED') {
      query.whereIn('t.match_status', sepay.UNRESOLVED);
    } else if (status !== 'ALL') {
      if (!STATUSES.includes(status)) return res.status(400).json({ message: 'Trạng thái không hợp lệ.' });
      query.where('t.match_status', status);
    }
    const rows = await query;
    return res.json({ transactions: rows.map(mapBankTransaction) });
  } catch (error) {
    console.error('List bank transactions error:', error);
    return res.status(500).json({ message: 'Không tải được danh sách giao dịch.' });
  }
};

/** Tìm hóa đơn theo id hoặc mã biên lai (chấp nhận cả dạng rút gọn INV001 lẫn INV-001). */
function findInvoiceRef(trx, { invoiceId, invoiceCode }) {
  if (invoiceId) return trx('invoices').where('id', String(invoiceId)).first();
  const compact = String(invoiceCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!compact) return null;
  return trx('invoices')
    .whereRaw("REPLACE(REPLACE(UPPER(invoice_code), '-', ''), '_', '') = ?", [compact])
    .first();
}

// POST /api/officer/bank-transactions/:id/assign   body: { invoiceCode } | { invoiceId }
exports.assignBankTransaction = async (req, res) => {
  try {
    const { invoiceId, invoiceCode } = req.body || {};
    if (!invoiceId && !invoiceCode) {
      return res.status(400).json({ message: 'Nhập mã biên lai cần gán giao dịch.' });
    }

    const result = await db.transaction(async (trx) => {
      const txn = await trx('bank_transactions').where('id', req.params.id).forUpdate().first();
      if (!txn) return { status: 404, error: 'Không tìm thấy giao dịch.' };
      if (txn.transfer_type !== 'in') return { status: 400, error: 'Chỉ gán được giao dịch tiền vào.' };
      if (!sepay.UNRESOLVED.includes(txn.match_status)) {
        return { status: 409, error: 'Giao dịch này đã được xử lý.' };
      }

      const invoice = await findInvoiceRef(trx, { invoiceId, invoiceCode });
      if (!invoice) return { status: 404, error: 'Không tìm thấy hóa đơn.' };
      if (Math.round(Number(txn.amount)) < Math.round(Number(invoice.amount))) {
        return { status: 400, error: 'Số tiền giao dịch nhỏ hơn số tiền phạt của biên lai.' };
      }

      const confirmed = await confirmInvoicePaymentInTrx(trx, {
        invoiceId: invoice.id,
        bankRef: txn.reference_code || `SEPAY-${txn.provider_txn_id}`,
        officer: req.user,
        source: 'SEPAY_MANUAL',
        ip: req.ip,
        bankTransactionId: txn.id,
      });
      if (!confirmed.ok) return confirmed;

      const now = new Date();
      await trx('bank_transactions').where('id', txn.id).update({
        match_status: 'MANUAL_MATCHED',
        invoice_id: invoice.id,
        match_note: `Cán bộ gán vào biên lai ${invoice.invoice_code}.`,
        resolved_by: req.user.id,
        resolved_at: now,
        updated_at: now,
      });
      return { ok: true, txnId: txn.id, invoiceId: invoice.id, notification: confirmed.notification };
    });

    if (!result.ok) return res.status(result.status).json({ message: result.error });
    if (result.notification) sendInvoiceEmail(result.notification);

    const [txn, invoice] = await Promise.all([
      loadTransaction(result.txnId),
      db('invoices').where('id', result.invoiceId).first(),
    ]);
    return res.json({
      transaction: mapBankTransaction(txn),
      invoice: mapInvoice(invoice),
      message: `Đã gán giao dịch và xác nhận nộp phạt biên lai ${invoice.invoice_code}.`,
    });
  } catch (error) {
    console.error('Assign bank transaction error:', error);
    return res.status(500).json({ message: 'Không gán được giao dịch.' });
  }
};

// POST /api/officer/bank-transactions/:id/dismiss   body: { note }
exports.dismissBankTransaction = async (req, res) => {
  try {
    const note = String(req.body?.note || '').trim();
    if (note.length < 5 || note.length > 255) {
      return res.status(400).json({ message: 'Ghi chú lý do đóng từ 5 đến 255 ký tự.' });
    }

    const result = await db.transaction(async (trx) => {
      const txn = await trx('bank_transactions').where('id', req.params.id).forUpdate().first();
      if (!txn) return { status: 404, error: 'Không tìm thấy giao dịch.' };
      if (!sepay.UNRESOLVED.includes(txn.match_status)) {
        return { status: 409, error: 'Giao dịch này đã được xử lý.' };
      }
      const now = new Date();
      await trx('bank_transactions').where('id', txn.id).update({
        match_status: 'DISMISSED', match_note: note, resolved_by: req.user.id, resolved_at: now, updated_at: now,
      });
      await trx('audit_logs').insert({
        user_id: req.user.id,
        action: 'DISMISS_BANK_TRANSACTION',
        target_table: 'bank_transactions',
        target_id: String(txn.id),
        old_data: JSON.stringify({ matchStatus: txn.match_status }),
        new_data: JSON.stringify({ matchStatus: 'DISMISSED', note }),
        ip_address: req.ip || null,
      });
      return { ok: true, txnId: txn.id };
    });

    if (!result.ok) return res.status(result.status).json({ message: result.error });
    const txn = await loadTransaction(result.txnId);
    return res.json({ transaction: mapBankTransaction(txn), message: 'Đã đóng giao dịch.' });
  } catch (error) {
    console.error('Dismiss bank transaction error:', error);
    return res.status(500).json({ message: 'Không đóng được giao dịch.' });
  }
};

exports.mapBankTransaction = mapBankTransaction;
