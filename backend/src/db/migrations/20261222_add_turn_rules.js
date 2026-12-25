// Hướng đi của xe khi qua vạch lúc đèn đỏ: cấu hình vùng lối ra + nguồn cho phép (biển báo / đèn mũi tên) của camera,
// và hướng đi AI xác định được cho từng sự kiện / vi phạm
exports.up = async function (knex) {
  await knex.schema.alterTable('cameras', (table) => {
    table.json('turn_config').nullable();
  });
  await knex.schema.alterTable('camera_events', (table) => {
    table.string('movement', 10).nullable();
    table.boolean('needs_review').notNullable().defaultTo(false);
  });
  await knex.schema.alterTable('violations', (table) => {
    table.string('movement', 10).nullable();
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('violations', (table) => {
    table.dropColumn('movement');
  });
  await knex.schema.alterTable('camera_events', (table) => {
    table.dropColumn('movement');
    table.dropColumn('needs_review');
  });
  await knex.schema.alterTable('cameras', (table) => {
    table.dropColumn('turn_config');
  });
};
