// Mức phạt theo loại phương tiện, và loại xe AI nhận ra trên camera (để tính phạt khi chưa xác định được xe)
const VEHICLE_TYPES = ['CAR', 'MOTORBIKE', 'TRUCK', 'BUS', 'OTHER'];
const BASIS = 'Nghị định 168/2024/NĐ-CP';

// Vượt đèn đỏ / đèn vàng: ô tô (kể cả xe khách, xe tải) 18–20 triệu, xe máy 4–6 triệu.
// Mức mặc định là mức trung bình của khung (Luật Xử lý vi phạm hành chính).
const RATES = [
  ['RED_LIGHT', 'CAR', 18000000, 20000000, 19000000],
  ['RED_LIGHT', 'TRUCK', 18000000, 20000000, 19000000],
  ['RED_LIGHT', 'BUS', 18000000, 20000000, 19000000],
  ['RED_LIGHT', 'MOTORBIKE', 4000000, 6000000, 5000000],
].map(([violation_type, vehicle_type, min_amount, max_amount, default_amount]) => ({
  violation_type, vehicle_type, min_amount, max_amount, default_amount, legal_basis: BASIS,
}));

const AI_CLASS_TO_VEHICLE_TYPE = { car: 'CAR', motorcycle: 'MOTORBIKE', bus: 'BUS', truck: 'TRUCK' };

exports.up = async function (knex) {
  await knex.schema.createTable('fine_rates', (table) => {
    table.increments('id').primary();
    table.string('violation_type', 50).notNullable()
      .references('violation_type').inTable('fines').onDelete('CASCADE');
    table.enum('vehicle_type', VEHICLE_TYPES).notNullable();
    table.decimal('min_amount', 12, 2).notNullable();
    table.decimal('max_amount', 12, 2).notNullable();
    table.decimal('default_amount', 12, 2).notNullable();
    table.string('legal_basis', 255).nullable();
    table.unique(['violation_type', 'vehicle_type']);
  });

  await knex.schema.alterTable('violations', (table) => {
    table.enum('detected_vehicle_type', VEHICLE_TYPES).nullable();
  });

  const hasRedLight = await knex('fines').where('violation_type', 'RED_LIGHT').first();
  if (hasRedLight) await knex('fine_rates').insert(RATES);

  // Vi phạm AI đã ghi trước đây: lấy loại xe từ sự kiện camera
  for (const [aiClass, vehicleType] of Object.entries(AI_CLASS_TO_VEHICLE_TYPE)) {
    const ids = (await knex('camera_events')
      .where('vehicle_class', aiClass)
      .whereNotNull('promoted_violation_id')
      .select('promoted_violation_id'))
      .map((row) => row.promoted_violation_id);
    if (ids.length) await knex('violations').whereIn('id', ids).update({ detected_vehicle_type: vehicleType });
  }
};

exports.down = async function (knex) {
  await knex.schema.alterTable('violations', (table) => {
    table.dropColumn('detected_vehicle_type');
  });
  await knex.schema.dropTableIfExists('fine_rates');
};
