// Yêu cầu đặt lại mật khẩu bằng mã OTP gửi qua email (quên mật khẩu).
// Một yêu cầu đi qua ba bước:
//   1. Tạo: lưu bản băm của mã OTP 6 chữ số, hết hạn sau 10 phút.
//   2. Xác thực OTP: nhập đúng thì lưu bản băm của reset token, gia hạn thêm 10 phút để đặt mật khẩu mới.
//      Nhập sai quá 5 lần thì yêu cầu bị vô hiệu, phải xin mã mới.
//   3. Đặt mật khẩu mới: dùng reset token một lần, ghi used_at.
exports.up = function (knex) {
  return knex.schema.createTable('password_resets', (table) => {
    table.increments('id').primary();
    table.string('user_id', 36).notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.string('otp_hash', 100).notNullable();
    table.integer('attempts').notNullable().defaultTo(0);
    table.datetime('expires_at').notNullable();
    table.datetime('verified_at').nullable();
    table.string('reset_token_hash', 64).nullable();
    table.datetime('used_at').nullable();
    table.datetime('created_at').notNullable().defaultTo(knex.fn.now());
    table.index(['user_id', 'created_at']);
    table.unique(['reset_token_hash']);
  });
};

exports.down = function (knex) {
  return knex.schema.dropTableIfExists('password_resets');
};
