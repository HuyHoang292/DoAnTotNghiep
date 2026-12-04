// Giao dịch ngân hàng do SePay báo về qua webhook (biến động số dư tài khoản nhận tiền phạt).
// Mỗi giao dịch được lưu nguyên gốc rồi đối chiếu với hóa đơn theo mã biên lai trong nội dung chuyển khoản:
//   MATCHED              khớp mã và số tiền → hệ thống tự xác nhận hóa đơn PAID
//   MANUAL_MATCHED       cán bộ gán giao dịch vào hóa đơn
//   UNMATCHED            không tìm thấy mã biên lai trong nội dung
//   AMOUNT_MISMATCH      có mã biên lai nhưng số tiền không khớp
//   INVOICE_NOT_PAYABLE  hóa đơn đã nộp / đã huỷ (chuyển trùng, chuyển nhầm)
//   IGNORED              tiền ra, hoặc không phải tài khoản nhận tiền phạt
//   DISMISSED            cán bộ đã xem và đóng (vd đã hoàn tiền ngoài hệ thống)
exports.up = function (knex) {
  return knex.schema.createTable('bank_transactions', (table) => {
    table.increments('id').primary();
    table.string('provider', 20).notNullable().defaultTo('SEPAY');
    // Mã giao dịch phía SePay, UNIQUE để SePay gửi lại cũng không xử lý hai lần
    table.string('provider_txn_id', 50).notNullable();
    table.string('gateway', 50).nullable();
    table.string('account_number', 30).nullable();
    table.string('sub_account', 30).nullable();
    table.enum('transfer_type', ['in', 'out']).notNullable();
    table.decimal('amount', 14, 2).notNullable();
    table.string('content', 500).nullable();
    // Mã tham chiếu trên sao kê ngân hàng (vd FT26334000111), ghi vào invoices.transaction_id khi khớp
    table.string('reference_code', 100).nullable();
    table.datetime('transaction_date').nullable();
    table.string('invoice_id', 36).nullable().references('id').inTable('invoices').onDelete('SET NULL');
    table.enum('match_status', [
      'MATCHED', 'MANUAL_MATCHED', 'UNMATCHED', 'AMOUNT_MISMATCH', 'INVOICE_NOT_PAYABLE', 'IGNORED', 'DISMISSED',
    ]).notNullable();
    table.string('match_note', 255).nullable();
    table.string('resolved_by', 36).nullable().references('id').inTable('users').onDelete('SET NULL');
    table.datetime('resolved_at').nullable();
    table.json('raw').nullable();
    table.timestamps(true, true);
    table.unique(['provider', 'provider_txn_id']);
    table.index(['match_status']);
    table.index(['invoice_id']);
  });
};

exports.down = function (knex) {
  return knex.schema.dropTableIfExists('bank_transactions');
};
