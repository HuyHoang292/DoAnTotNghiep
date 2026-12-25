/**
 * Mức phạt theo loại phương tiện (bảng fine_rates). Cùng một lỗi nhưng ô tô và xe máy bị phạt khác nhau
 * (NĐ 168/2024: vượt đèn đỏ ô tô 18–20 triệu, xe máy 4–6 triệu). Lỗi / loại xe chưa có mức riêng
 * thì dùng mức chung trong bảng fines.
 *
 * Loại xe để tính phạt: xe đã xác định được thì theo đăng ký xe (veh.vehicle_type), chưa xác định thì
 * theo loại xe AI nhận ra trên camera (v.detected_vehicle_type).
 * Các truy vấn dùng alias v = violations, veh = vehicles.
 */
const db = require('./knex');

const FINE_VEHICLE_TYPE_SQL = 'COALESCE(veh.vehicle_type, v.detected_vehicle_type)';

// Lớp xe của AI (COCO) -> loại phương tiện trong CSDL
const AI_CLASS_TO_VEHICLE_TYPE = { car: 'CAR', motorcycle: 'MOTORBIKE', bus: 'BUS', truck: 'TRUCK' };

// Ô tô con, xe khách, xe tải cùng nhóm "ô tô" trong NĐ 168/2024
const VEHICLE_GROUP = { CAR: 'AUTO', BUS: 'AUTO', TRUCK: 'AUTO', MOTORBIKE: 'MOTO' };

function joinFine(query) {
  return query
    .leftJoin('fines as f', 'f.violation_type', 'v.violation_type')
    .leftJoin('fine_rates as fr', function () {
      this.on('fr.violation_type', '=', 'v.violation_type')
        .andOn('fr.vehicle_type', '=', db.raw(FINE_VEHICLE_TYPE_SQL));
    });
}

const FINE_AMOUNT_COLUMNS = [
  db.raw('COALESCE(fr.min_amount, f.min_amount) as min_amount'),
  db.raw('COALESCE(fr.max_amount, f.max_amount) as max_amount'),
  db.raw('COALESCE(fr.default_amount, f.default_amount) as default_amount'),
  db.raw(`${FINE_VEHICLE_TYPE_SQL} as fine_vehicle_type`),
];

module.exports = { joinFine, FINE_AMOUNT_COLUMNS, AI_CLASS_TO_VEHICLE_TYPE, VEHICLE_GROUP };
