// Báo nộp phạt bằng chuyển khoản VietQR.
// Công dân quét mã, chuyển khoản rồi bấm "Tôi đã chuyển khoản" → tạo báo nộp PENDING.
// Cán bộ đối chiếu sao kê ngân hàng rồi xác nhận (CONFIRMED, hóa đơn chuyển PAID) hoặc từ chối (REJECTED).
exports.up = function (knex) {
  return knex.schema.createTable('payment_reports', (table) => {
    table.string('id', 36).primary();
    table.string('invoice_id', 36).notNullable().references('id').inTable('invoices').onDelete('RESTRICT');
    table.string('user_id', 36).nullable().references('id').inTable('users').onDelete('SET NULL');
    table.string('method', 20).notNullable().defaultTo('VIETQR');
    table.decimal('amount', 12, 2).notNullable();
    // Nội dung chuyển khoản chuẩn hoá in trong mã QR: CSGT <mã biên lai> <lỗi> <tên>, để cán bộ tìm trên sao kê
    table.string('transfer_content', 100).notNullable();
    table.string('citizen_note', 255).nullable();
    // Ảnh bill chuyển khoản công dân đính kèm (lưu Cloudinary, DB giữ URL)
    table.string('receipt_url', 500).notNullable();
    table.string('receipt_public_id', 255).nullable();
    table.enum('status', ['PENDING', 'CONFIRMED', 'REJECTED']).notNullable().defaultTo('PENDING');
    // Mã giao dịch trên sao kê ngân hàng do cán bộ nhập khi xác nhận
    table.string('bank_ref', 100).nullable();
    table.string('reviewed_by', 36).nullable().references('id').inTable('users').onDelete('SET NULL');
    table.datetime('reviewed_at').nullable();
    table.string('reject_reason', 255).nullable();
    table.timestamps(true, true);
    table.index(['invoice_id', 'status']);
    table.index(['status']);
  });
};

exports.down = function (knex) {
  return knex.schema.dropTableIfExists('payment_reports');
};
