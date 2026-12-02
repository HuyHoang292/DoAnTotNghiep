/**
 * Bộ dữ liệu MÔ PHỎNG dùng để chụp ảnh giao diện cho Chương 3 của báo cáo.
 *
 * - Toàn bộ họ tên, CCCD, email, số điện thoại, biển số... đều là dữ liệu giả lập.
 * - Kỳ thống kê "7 ngày" được cố định từ 24/11/2026 đến 30/11/2026 (giờ Việt Nam).
 * - Mật khẩu mặc định của mọi tài khoản: 123456
 *
 * Chỉ chạy trên CSDL có tên kết thúc bằng "_demo" (script sẽ XOÁ dữ liệu cũ):
 *   DB_NAME=DoAnTotNghiep_demo npx knex migrate:latest
 *   DB_NAME=DoAnTotNghiep_demo node src/db/seeds/seed_demo_report.js
 *   (hoặc: DB_NAME=DoAnTotNghiep_demo npx knex seed:run --specific=seed_demo_report.js)
 *
 * Khi chạy "npm run db:seed" trên CSDL thường, file này tự bỏ qua.
 */
require('dotenv').config();
const bcrypt = require('bcryptjs');

const IMG = {
  carCamry: 'https://res.cloudinary.com/swmrzf85/image/upload/v1793609320/doantotnghiep/camera-events/f0ecf4ee-bf01-406b-b2bb-82e6edc28b03.jpg',
  carCamryPlate: 'https://res.cloudinary.com/swmrzf85/image/upload/v1793611176/doantotnghiep/camera-events/f0ecf4ee-bf01-406b-b2bb-82e6edc28b03-closeup.jpg',
  bikeSh: 'https://res.cloudinary.com/swmrzf85/image/upload/v1793609444/doantotnghiep/camera-events/06db19b8-4714-4ac3-8767-82fa326e867c.jpg',
  bikeShPlate: 'https://res.cloudinary.com/swmrzf85/image/upload/v1793611146/doantotnghiep/camera-events/06db19b8-4714-4ac3-8767-82fa326e867c-closeup.jpg',
  mazda: 'https://res.cloudinary.com/swmrzf85/image/upload/v1793174758/doantotnghiep/vehicles/go3sbsvujobtkokiktdm.jpg',
  kia: 'https://res.cloudinary.com/swmrzf85/image/upload/v1793174771/doantotnghiep/vehicles/y2d2cnolhdoctmncjomy.jpg',
  blurred: 'https://res.cloudinary.com/swmrzf85/image/upload/v1793175871/biensovn_2279_jpg.rf.fe3db0e739e55850c6a1beb76da38fdf.jpg',
};

const FINES = [
  ['RED_LIGHT', 'Vượt đèn đỏ / đèn vàng', 'Điều khiển phương tiện vượt qua hiệu lệnh đèn tín hiệu giao thông (đèn đỏ hoặc đèn vàng)', 4000000, 6000000, 5000000],
  ['WRONG_LANE', 'Đi sai làn đường', 'Điều khiển phương tiện không đúng phần đường, làn đường quy định', 800000, 1200000, 1000000],
  ['SPEEDING', 'Chạy quá tốc độ', 'Điều khiển phương tiện chạy quá tốc độ quy định', 2000000, 4000000, 3000000],
  ['ILLEGAL_PARKING', 'Đỗ xe trái quy định', 'Dừng, đỗ xe không đúng nơi quy định', 400000, 1000000, 800000],
  ['HELMET_LESS', 'Không đội mũ bảo hiểm', 'Người điều khiển, người ngồi trên xe mô tô không đội mũ bảo hiểm', 200000, 400000, 300000],
  ['WRONG_WAY', 'Đi ngược chiều', 'Điều khiển phương tiện đi ngược chiều của đường một chiều', 4000000, 6000000, 5000000],
].map(([violation_type, title, description, min_amount, max_amount, default_amount]) => ({
  violation_type, title, description, min_amount, max_amount, default_amount,
}));
const FINE_OF = Object.fromEntries(FINES.map((f) => [f.violation_type, f.default_amount]));

const ADMIN = 'user-admin-001';
const OFF1 = 'user-officer-001';
const OFF2 = 'user-officer-002';
const OFF3 = 'user-officer-003';

const USERS = [
  { id: ADMIN, full_name: 'Trần Quản Trị', national_id: '001090000001', email: 'admin@traffic.gov.vn', phone: '0901000001', gender: 'MALE', date_of_birth: '1990-01-01', address: 'Số 1 Lê Duẩn', ward: 'Bến Nghé', city: 'Quận 1', province: 'TP. Hồ Chí Minh', role: 'ADMIN', badge_number: 'ADM-01', created_at: '2026-06-01 08:00:00' },
  { id: OFF1, full_name: 'Nguyễn Văn Cảnh Sát', national_id: '001090123456', email: 'officer@traffic.gov.vn', phone: '0901111222', gender: 'MALE', date_of_birth: '1985-05-15', address: 'Số 25 Trần Hưng Đạo', ward: 'Cửa Nam', city: 'Quận Hoàn Kiếm', province: 'Hà Nội', role: 'OFFICER', badge_number: 'CA-12345', created_by: ADMIN, created_at: '2026-06-02 08:00:00' },
  { id: OFF2, full_name: 'Lê Minh Tuấn', national_id: '001091222333', email: 'tuan.le@traffic.gov.vn', phone: '0902222333', gender: 'MALE', date_of_birth: '1988-08-08', address: 'Số 12 Nguyễn Du', ward: 'Bến Thành', city: 'Quận 1', province: 'TP. Hồ Chí Minh', role: 'OFFICER', badge_number: 'CA-12346', created_by: ADMIN, created_at: '2026-09-15 08:00:00' },
  { id: OFF3, full_name: 'Phạm Thu Hà', national_id: '001193444555', email: 'ha.pham@traffic.gov.vn', phone: '0903444555', gender: 'FEMALE', date_of_birth: '1993-03-03', address: 'Số 8 Hai Bà Trưng', ward: 'Tràng Tiền', city: 'Quận Hoàn Kiếm', province: 'Hà Nội', role: 'OFFICER', badge_number: 'CA-12347', created_by: ADMIN, created_at: '2026-11-25 09:10:00', must_change_password: true },
  { id: 'user-citizen-001', full_name: 'Nguyễn Văn An', national_id: '048092004512', email: 'an.nguyen@example.com', phone: '0905123456', gender: 'MALE', date_of_birth: '1992-04-12', address: '45 Nguyễn Văn Linh', ward: 'Nam Dương', city: 'Quận Hải Châu', province: 'Đà Nẵng', role: 'CITIZEN', created_by: OFF1, created_at: '2026-07-10 09:00:00' },
  { id: 'user-citizen-002', full_name: 'Trần Thị Bình', national_id: '079195003344', email: 'binh.tran@example.com', phone: '0912345678', gender: 'FEMALE', date_of_birth: '1995-09-20', address: '456 Điện Biên Phủ', ward: 'Phường 25', city: 'Quận Bình Thạnh', province: 'TP. Hồ Chí Minh', role: 'CITIZEN', created_by: OFF1, created_at: '2026-08-05 10:00:00' },
  { id: 'user-citizen-003', full_name: 'Lê Hoàng Cường', national_id: '001089006677', email: 'cuong.le@example.com', phone: '0933222111', gender: 'MALE', date_of_birth: '1989-03-22', address: '789 Láng Hạ', ward: 'Láng Hạ', city: 'Quận Đống Đa', province: 'Hà Nội', role: 'CITIZEN', created_by: OFF2, created_at: '2026-10-01 14:00:00' },
  { id: 'user-citizen-004', full_name: 'Phạm Minh Đức', national_id: '048098007788', email: 'duc.pham@example.com', phone: '0935777888', gender: 'MALE', date_of_birth: '1998-11-02', address: '12 Lê Duẩn', ward: 'Thạch Thang', city: 'Quận Hải Châu', province: 'Đà Nẵng', role: 'CITIZEN', created_by: OFF2, created_at: '2026-11-24 15:30:00' },
  { id: 'user-citizen-005', full_name: 'Võ Thanh Hương', national_id: '079196008899', email: 'huong.vo@example.com', phone: '0938999000', gender: 'FEMALE', date_of_birth: '1996-06-16', address: '88 Võ Văn Tần', ward: 'Phường 6', city: 'Quận 3', province: 'TP. Hồ Chí Minh', role: 'CITIZEN', created_by: OFF1, created_at: '2026-11-27 10:15:00', must_change_password: true },
  { id: 'user-citizen-006', full_name: 'Đặng Quốc Khánh', national_id: '001087009911', email: 'khanh.dang@example.com', phone: '0904555666', gender: 'MALE', date_of_birth: '1987-01-30', address: '21 Kim Mã', ward: 'Kim Mã', city: 'Quận Ba Đình', province: 'Hà Nội', role: 'CITIZEN', created_by: OFF1, created_at: '2026-09-20 08:30:00', status: 'SUSPENDED' },
];

const CAMERAS = [
  { id: 'cam-001', camera_code: 'CAM_HANGXANH_01', location_name: 'Ngã tư Hàng Xanh - Điện Biên Phủ', latitude: 10.801823, longitude: 106.711412, road_segment: 'Quận Bình Thạnh, TP.HCM', status: 'ONLINE',
    video_url: 'https://res.cloudinary.com/swmrzf85/video/upload/v1793343082/Traffic.mp4',
    stop_line: { x1: 0, y1: 0.833, x2: 0.81, y2: 0.833, travelSide: -1 },
    signal_config: { mode: 'VISION', roi: { x1: 0.972, y1: 0.262, x2: 1, y2: 0.378 } } },
  { id: 'cam-002', camera_code: 'CAM_NGUYENTHAIHOC_01', location_name: 'Ngã tư Nguyễn Thái Học - Lê Duẩn', latitude: 21.028511, longitude: 105.842341, road_segment: 'Quận Ba Đình, Hà Nội', status: 'ONLINE',
    video_url: 'https://res.cloudinary.com/swmrzf85/video/upload/v1793343080/Traffic1.mp4',
    stop_line: { x1: 0.12, y1: 0.593, x2: 0.778, y2: 0.593, travelSide: -1 },
    signal_config: { mode: 'VISION', roi: { x1: 0.962, y1: 0.012, x2: 0.992, y2: 0.128 } } },
  { id: 'cam-003', camera_code: 'CAM_NGABAHUE_01', location_name: 'Ngã ba Huế - Điện Biên Phủ', latitude: 16.06587, longitude: 108.18521, road_segment: 'Quận Thanh Khê, Đà Nẵng', status: 'MAINTENANCE' },
  { id: 'cam-officer-manual', camera_code: 'OFFICER_MANUAL', location_name: 'Ghi nhận trực tiếp bởi cán bộ', road_segment: 'Hiện trường', status: 'ONLINE' },
];

const VEHICLES = [
  { id: 'vehicle-001', license_plate: '75G1-076.82', owner_id: 'user-citizen-001', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'Air Blade 125', color: 'Đen', registered_at: '2023-01-15', chassis_number: 'RLHJF6310NY012345', engine_number: 'JF63E-7712345', insurance_number: 'BH-2026-000123', plate_image_url: IMG.carCamryPlate, verification_status: 'APPROVED', verified_at: '2026-07-11 08:00:00' },
  { id: 'vehicle-002', license_plate: '75G1-472.47', owner_id: 'user-citizen-001', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'SH 150i', color: 'Trắng', registered_at: '2023-05-20', chassis_number: 'RLHKF1830PY054321', engine_number: 'KF18E-5054321', insurance_number: 'BH-2026-000124', plate_image_url: IMG.bikeShPlate, verification_status: 'PENDING' },
  { id: 'vehicle-003', license_plate: '51A-602.16', owner_id: 'user-citizen-002', vehicle_type: 'CAR', brand: 'Mazda', model: 'CX-5', color: 'Trắng', registered_at: '2023-11-11', chassis_number: 'RP8KF4W7XPA601234', engine_number: 'PY-6601234', plate_image_url: IMG.mazda, verification_status: 'APPROVED', verified_at: '2026-08-06 09:00:00' },
  { id: 'vehicle-004', license_plate: '51A-720.78', owner_id: 'user-citizen-003', vehicle_type: 'CAR', brand: 'Honda', model: 'CR-V', color: 'Đen', registered_at: '2023-09-09', chassis_number: 'RNYB5814XPM720780', engine_number: 'G4FG-7207800', plate_image_url: IMG.kia, verification_status: 'APPROVED', verified_at: '2026-10-02 09:00:00' },
  { id: 'vehicle-005', license_plate: '43A-888.19', owner_id: 'user-citizen-004', vehicle_type: 'CAR', brand: 'Hyundai', model: 'Accent', color: 'Đỏ', registered_at: '2024-02-14', chassis_number: 'RLUBC41BXRN888190', engine_number: 'G4LC-8881900', verification_status: 'REVISION_REQUESTED', citizen_feedback: 'Màu xe thực tế là đỏ đô, đề nghị cập nhật số khung theo giấy đăng ký mới.' },
  { id: 'vehicle-006', license_plate: '29A-135.79', owner_id: 'user-citizen-006', vehicle_type: 'CAR', brand: 'VinFast', model: 'Lux A2.0', color: 'Xanh', registered_at: '2022-06-01', verification_status: 'APPROVED', verified_at: '2026-09-21 08:00:00' },
];

const LICENSES = [
  { id: 'dl-001', user_id: 'user-citizen-001', license_number: '480123456789', license_class: 'A1', issue_date: '2012-05-10', expiry_date: null, issued_by: 'Sở GTVT Đà Nẵng' },
  { id: 'dl-002', user_id: 'user-citizen-001', license_number: '480198765432', license_class: 'B2', issue_date: '2018-07-02', expiry_date: '2028-07-02', issued_by: 'Sở GTVT Đà Nẵng' },
  { id: 'dl-003', user_id: 'user-citizen-002', license_number: '790234567890', license_class: 'B', issue_date: '2025-04-15', expiry_date: '2035-04-15', issued_by: 'Cục CSGT - Bộ Công an' },
  { id: 'dl-004', user_id: 'user-citizen-003', license_number: '010345678901', license_class: 'B2', issue_date: '2012-09-20', expiry_date: '2022-09-20', issued_by: 'Sở GTVT Hà Nội', status: 'EXPIRED' },
  { id: 'dl-005', user_id: 'user-citizen-004', license_number: '480456789012', license_class: 'B', issue_date: '2024-01-05', expiry_date: '2034-01-05', issued_by: 'Cục CSGT - Bộ Công an' },
  { id: 'dl-006', user_id: 'user-citizen-006', license_number: '010567890123', license_class: 'A1', issue_date: '2010-05-05', expiry_date: null, issued_by: 'Sở GTVT Hà Nội', status: 'SUSPENDED' },
];

const PLATE = Object.fromEntries(VEHICLES.map((v) => [v.id, v.license_plate]));
const EVIDENCE = { 'vehicle-001': IMG.carCamry, 'vehicle-002': IMG.bikeSh, 'vehicle-003': IMG.mazda, 'vehicle-004': IMG.kia };
const PLATE_IMG = { 'vehicle-001': IMG.carCamryPlate, 'vehicle-002': IMG.bikeShPlate };

/** Vi phạm. Trong kỳ 24/11–30/11/2026 là phần lớn; một số bản ghi tháng 10–11 cho kỳ 30/90 ngày. */
const VIOLATIONS = [
  // ── Chờ cán bộ duyệt (AI phát hiện) ──
  { id: '8f3a2c91-4c2e-4b8a-9d1f-000000000101', veh: 'vehicle-001', cam: 'cam-001', at: '2026-11-30 06:42:10', status: 'AI_PENDING', conf: 0.94 },
  { id: 'c47e1b05-4c2e-4b8a-9d1f-000000000102', veh: 'vehicle-003', cam: 'cam-002', at: '2026-11-29 17:25:36', status: 'AI_PENDING', conf: 0.88 },
  { id: '2d9b6e47-4c2e-4b8a-9d1f-000000000103', veh: 'vehicle-002', cam: 'cam-002', at: '2026-11-29 07:58:02', status: 'AI_PENDING', conf: 0.71 },
  { id: 'e15a7f3c-4c2e-4b8a-9d1f-000000000104', veh: 'vehicle-004', cam: 'cam-001', at: '2026-11-28 18:12:47', status: 'AI_PENDING', conf: 0.63 },
  { id: '93c4d2a8-4c2e-4b8a-9d1f-000000000105', veh: null, plate: '51F-3?8.27', cam: 'cam-001', at: '2026-11-28 11:03:19', status: 'AI_PENDING', conf: 0.42, img: IMG.blurred },

  // ── Đã xác minh, chờ phát hành biên lai ──
  { id: '5b7e0c1f-4c2e-4b8a-9d1f-000000000106', veh: 'vehicle-001', cam: 'cam-002', at: '2026-11-27 08:15:00', status: 'OFFICER_VERIFIED', by: OFF1, vAt: '2026-11-27 09:30:00', conf: 0.95 },
  { id: 'a2f69d34-4c2e-4b8a-9d1f-000000000107', veh: 'vehicle-003', cam: 'cam-officer-manual', at: '2026-11-26 16:40:00', status: 'OFFICER_VERIFIED', type: 'ILLEGAL_PARKING', source: 'OFFICER', by: OFF2, vAt: '2026-11-26 16:45:00', conf: 1 },
  { id: '17d4b8e2-4c2e-4b8a-9d1f-000000000108', veh: 'vehicle-004', cam: 'cam-officer-manual', at: '2026-11-29 09:05:00', status: 'OFFICER_VERIFIED', type: 'SPEEDING', source: 'OFFICER', by: OFF1, vAt: '2026-11-29 09:10:00', conf: 1 },

  // ── Bị từ chối ──
  { id: '6ce3a915-4c2e-4b8a-9d1f-000000000109', veh: null, plate: 'CHUA-DOC-DUOC', cam: 'cam-001', at: '2026-11-25 19:20:00', status: 'REJECTED', by: OFF1, vAt: '2026-11-26 08:10:00', conf: 0.38, img: IMG.blurred, reason: 'Ảnh mờ, không nhận diện được biển số rõ ràng' },
  { id: 'd08b52f7-4c2e-4b8a-9d1f-000000000110', veh: 'vehicle-004', cam: 'cam-002', at: '2026-11-27 13:48:00', status: 'REJECTED', by: OFF2, vAt: '2026-11-27 15:00:00', conf: 0.81, reason: 'Xe dừng trước vạch khi đèn chuyển đỏ, không vi phạm' },

  // ── Đã phát hành biên lai ──
  { id: '4a1f7e6d-4c2e-4b8a-9d1f-000000000111', veh: 'vehicle-001', cam: 'cam-001', at: '2026-11-24 07:35:00', status: 'INVOICED', by: OFF1, vAt: '2026-11-24 09:00:00', inv: 'PAID', issue: '2026-11-24', paid: '2026-11-26 10:20:00', conf: 0.96 },
  { id: 'b93d0a27-4c2e-4b8a-9d1f-000000000112', veh: 'vehicle-003', cam: 'cam-002', at: '2026-11-24 17:50:00', status: 'INVOICED', by: OFF2, vAt: '2026-11-25 08:30:00', inv: 'PAID', issue: '2026-11-25', paid: '2026-11-28 15:05:00', conf: 0.92 },
  { id: '0e6c4f81-4c2e-4b8a-9d1f-000000000113', veh: 'vehicle-002', cam: 'cam-officer-manual', at: '2026-11-25 10:10:00', status: 'INVOICED', type: 'HELMET_LESS', source: 'OFFICER', by: OFF1, vAt: '2026-11-25 10:15:00', inv: 'PAID', issue: '2026-11-25', paid: '2026-11-29 09:40:00', conf: 1 },
  { id: 'f27a9b13-4c2e-4b8a-9d1f-000000000114', veh: 'vehicle-004', cam: 'cam-001', at: '2026-11-26 08:05:00', status: 'INVOICED', by: OFF1, vAt: '2026-11-26 10:00:00', inv: 'UNPAID', issue: '2026-11-26', conf: 0.9 },
  { id: '3b85e0c6-4c2e-4b8a-9d1f-000000000115', veh: 'vehicle-001', cam: 'cam-officer-manual', at: '2026-11-28 07:45:00', status: 'INVOICED', type: 'WRONG_LANE', source: 'OFFICER', by: OFF2, vAt: '2026-11-28 07:50:00', inv: 'UNPAID', issue: '2026-11-28', conf: 1 },
  { id: '7d2e61a9-4c2e-4b8a-9d1f-000000000116', veh: 'vehicle-003', cam: 'cam-002', at: '2026-11-29 18:30:00', status: 'INVOICED', by: OFF1, vAt: '2026-11-30 07:00:00', inv: 'UNPAID', issue: '2026-11-30', conf: 0.89 },
  { id: 'c9f04b5e-4c2e-4b8a-9d1f-000000000117', veh: 'vehicle-001', cam: 'cam-002', at: '2026-11-03 08:20:00', status: 'INVOICED', by: OFF1, vAt: '2026-11-03 10:00:00', inv: 'OVERDUE', issue: '2026-11-03', conf: 0.93 },
  { id: '58a3d7c2-4c2e-4b8a-9d1f-000000000118', veh: 'vehicle-002', cam: 'cam-001', at: '2026-11-10 12:00:00', status: 'INVOICED', by: OFF2, vAt: '2026-11-10 14:00:00', inv: 'CANCELLED', issue: '2026-11-10', conf: 0.9 },
  { id: 'e4b1902f-4c2e-4b8a-9d1f-000000000119', veh: 'vehicle-004', cam: 'cam-002', at: '2026-10-18 08:00:00', status: 'INVOICED', by: OFF1, vAt: '2026-10-18 09:00:00', inv: 'PAID', issue: '2026-10-18', paid: '2026-10-25 10:00:00', conf: 0.95 },
  { id: '1f7c3ad8-4c2e-4b8a-9d1f-000000000120', veh: 'vehicle-003', cam: 'cam-officer-manual', at: '2026-11-15 15:15:00', status: 'INVOICED', type: 'WRONG_WAY', source: 'OFFICER', by: OFF2, vAt: '2026-11-15 15:20:00', inv: 'PAID', issue: '2026-11-15', paid: '2026-11-20 08:00:00', conf: 1 },
];

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Lịch sử đăng nhập trong kỳ 24/11–30/11/2026. [ngày, giờ, user, trạng thái, lý do] */
const LOGINS = [];
const AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0';
const DAYS = ['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30'];
const PATTERN = [
  // [user, các ngày (index), giờ]
  [ADMIN, [0, 1, 2, 3, 4, 5, 6], '07:30'],
  [OFF1, [0, 1, 2, 3, 4, 5, 6], '07:05'],
  [OFF2, [0, 1, 2, 3, 4, 6], '07:20'],
  [OFF3, [1, 2, 3, 4], '13:30'],
  ['user-citizen-001', [0, 2, 3, 5, 6], '20:10'],
  ['user-citizen-002', [1, 4, 5], '19:45'],
  ['user-citizen-003', [2, 5], '21:00'],
  ['user-citizen-004', [0, 3, 4], '18:15'],
  ['user-citizen-001', [3, 5], '12:15'],
  [OFF1, [1, 3, 5], '13:00'],
];
for (const [user, idx, time] of PATTERN) {
  for (const i of idx) {
    if (DAYS[i] === '2026-11-30' && time > '07:40') continue;
    LOGINS.push({ user_id: user, status: 'SUCCESS', at: `${DAYS[i]} ${time}:00` });
  }
}
const FAILS = [
  ['user-citizen-002', '2026-11-25 19:43:00', 'WRONG_PASSWORD'],
  ['user-citizen-002', '2026-11-28 19:44:00', 'WRONG_PASSWORD'],
  ['user-citizen-006', '2026-11-27 08:02:00', 'WRONG_PASSWORD'],
  ['user-citizen-006', '2026-11-27 08:03:00', 'WRONG_PASSWORD'],
  ['user-citizen-006', '2026-11-27 08:04:00', 'WRONG_PASSWORD'],
  ['user-citizen-006', '2026-11-28 09:00:00', 'ACCOUNT_LOCKED'],
  ['user-citizen-006', '2026-11-29 10:30:00', 'ACCOUNT_LOCKED'],
  [OFF3, '2026-11-26 13:28:00', 'WRONG_PASSWORD'],
  ['user-citizen-004', '2026-11-29 18:10:00', 'WRONG_PASSWORD'],
];
for (const [user_id, at, reason] of FAILS) LOGINS.push({ user_id, status: 'FAILED', at, reason });

const isDemoDb = (db) => String(db.client.config.connection.database).endsWith('_demo');

async function run(db) {
  const dbName = db.client.config.connection.database;
  if (!isDemoDb(db)) {
    throw new Error(`Từ chối chạy: CSDL "${dbName}" không phải CSDL demo (cần kết thúc bằng _demo).`);
  }

  await db.raw('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of ['login_history', 'audit_logs', 'notifications', 'payments', 'invoices', 'camera_events', 'violations', 'cameras', 'fines', 'vehicle_verification_history', 'vehicles', 'driver_licenses', 'users']) {
    await db(t).truncate();
  }
  await db.raw('SET FOREIGN_KEY_CHECKS = 1');

  await db('fines').insert(FINES);
  await db('cameras').insert(CAMERAS.map((c) => ({
    ...c,
    stop_line: c.stop_line ? JSON.stringify(c.stop_line) : null,
    signal_config: c.signal_config ? JSON.stringify(c.signal_config) : null,
    created_at: '2026-06-01 08:00:00',
  })));

  const password_hash = await bcrypt.hash('123456', 10);
  await db('users').insert(USERS.map((u) => ({
    status: 'ACTIVE',
    must_change_password: false,
    password_changed: !u.must_change_password,
    ...u,
    password_hash,
  })));

  await db('driver_licenses').insert(LICENSES.map((l) => ({ status: 'ACTIVE', ...l })));
  await db('vehicles').insert(VEHICLES.map((v) => ({ plate_color: 'WHITE', created_at: '2026-07-10 09:30:00', ...v })));
  await db('vehicle_verification_history').insert([
    { id: 'vvh-001', vehicle_id: 'vehicle-001', action: 'APPROVED', feedback: null, actor_id: 'user-citizen-001', created_at: '2026-07-11 08:00:00' },
    { id: 'vvh-002', vehicle_id: 'vehicle-005', action: 'REVISION_REQUESTED', feedback: VEHICLES[4].citizen_feedback, actor_id: 'user-citizen-004', created_at: '2026-11-25 20:05:00' },
  ]);

  const violations = VIOLATIONS.map((v) => {
    const plate = v.plate ?? PLATE[v.veh];
    const day = v.at.split(' ')[0];
    return {
      id: v.id,
      camera_id: v.cam,
      vehicle_id: v.veh,
      detected_plate_text: plate,
      corrected_plate_text: v.status === 'REJECTED' || v.status === 'AI_PENDING' ? null : plate,
      ocr_confidence: v.conf,
      violation_type: v.type ?? 'RED_LIGHT',
      evidence_image_url: v.img ?? EVIDENCE[v.veh] ?? null,
      plate_image_url: PLATE_IMG[v.veh] ?? null,
      detected_at: v.at,
      due_date: `${addDays(day, 15)} ${v.at.split(' ')[1]}`,
      status: v.status,
      source: v.source ?? 'AI',
      rejection_reason: v.reason ?? null,
      verified_by: v.by ?? null,
      verified_at: v.vAt ?? null,
      created_at: v.at,
    };
  });
  await db('violations').insert(violations);

  const invoiced = VIOLATIONS.filter((v) => v.inv);
  const invoices = invoiced.map((v, i) => ({
    id: `invoice-${String(i + 1).padStart(3, '0')}`,
    violation_id: v.id,
    invoice_code: `BL-2611-${String(i + 1).padStart(3, '0')}`,
    amount: FINE_OF[v.type ?? 'RED_LIGHT'],
    issue_date: v.issue,
    due_date: addDays(v.issue, 15),
    status: v.inv,
    payment_method: v.inv === 'PAID' ? 'BANK_TRANSFER' : null,
    transaction_id: v.inv === 'PAID' ? `FT26${v.paid.slice(5, 7)}${v.paid.slice(8, 10)}${String(i + 1).padStart(4, '0')}` : null,
    paid_at: v.paid ?? null,
    created_at: `${v.issue} 09:00:00`,
  }));
  await db('invoices').insert(invoices);

  // Thông báo trong ứng dụng cho chủ xe khi vi phạm được xác minh
  const owner = Object.fromEntries(VEHICLES.map((v) => [v.id, v.owner_id]));
  const camName = Object.fromEntries(CAMERAS.map((c) => [c.id, c.location_name]));
  const fineTitle = Object.fromEntries(FINES.map((f) => [f.violation_type, f.title]));
  const notifs = VIOLATIONS.filter((v) => v.veh && (v.status === 'OFFICER_VERIFIED' || v.status === 'INVOICED') && v.vAt >= '2026-11-20')
    .map((v, i) => {
      const type = fineTitle[v.type ?? 'RED_LIGHT'];
      const [d, t] = v.at.split(' ');
      const [y, m, dd] = d.split('-');
      return {
        id: `notif-${String(i + 1).padStart(3, '0')}`,
        user_id: owner[v.veh],
        violation_id: v.id,
        channel: 'APP_PUSH',
        title: `Thông báo vi phạm: ${type}`,
        message: `Phương tiện biển số ${PLATE[v.veh]} vi phạm lỗi "${type}" lúc ${t.slice(0, 5)} ${dd}/${m}/${y} tại ${camName[v.cam]}. Vi phạm đã được cán bộ CSGT xác minh. Vui lòng xem chi tiết và hình ảnh bằng chứng trên Cổng dịch vụ công.`,
        status: 'SENT',
        sent_at: v.vAt,
        is_read: v.vAt < '2026-11-27',
        read_at: v.vAt < '2026-11-27' ? v.vAt : null,
        created_at: v.vAt,
      };
    });
  await db('notifications').insert(notifs);

  await db('login_history').insert(LOGINS.map((l) => ({
    user_id: l.user_id,
    status: l.status,
    failure_reason: l.reason ?? null,
    ip_address: l.user_id.startsWith('user-citizen') ? '113.161.72.15' : '10.10.1.25',
    user_agent: AGENT,
    logged_in_at: l.at,
    logged_out_at: l.status === 'SUCCESS' ? l.at.replace(/(\d\d):(\d\d):00$/, (_, h, mm) => `${String(Math.min(23, Number(h) + 1)).padStart(2, '0')}:${mm}:00`) : null,
  })));

  await db('audit_logs').insert([
    { user_id: ADMIN, action: 'CREATE_OFFICER', target_table: 'users', target_id: OFF3, new_data: JSON.stringify({ badgeNumber: 'CA-12347', email: 'ha.pham@traffic.gov.vn' }), ip_address: '10.10.1.25', created_at: '2026-11-25 09:10:00' },
    { user_id: ADMIN, action: 'LOCK_USER', target_table: 'users', target_id: 'user-citizen-006', old_data: JSON.stringify({ status: 'ACTIVE' }), new_data: JSON.stringify({ status: 'SUSPENDED', reason: 'Nhập sai mật khẩu nhiều lần, tạm khóa để xác minh chủ tài khoản' }), ip_address: '10.10.1.25', created_at: '2026-11-27 08:30:00' },
    { user_id: ADMIN, action: 'LOCK_USER', target_table: 'users', target_id: 'user-citizen-003', old_data: JSON.stringify({ status: 'ACTIVE' }), new_data: JSON.stringify({ status: 'SUSPENDED', reason: 'Yêu cầu tạm khóa từ chủ tài khoản' }), ip_address: '10.10.1.25', created_at: '2026-11-28 14:00:00' },
    { user_id: ADMIN, action: 'UNLOCK_USER', target_table: 'users', target_id: 'user-citizen-003', old_data: JSON.stringify({ status: 'SUSPENDED' }), new_data: JSON.stringify({ status: 'ACTIVE', reason: 'Chủ tài khoản đã xác minh lại danh tính' }), ip_address: '10.10.1.25', created_at: '2026-11-29 09:15:00' },
  ]);

  console.log(`Đã nạp dữ liệu mô phỏng vào ${dbName}: ${USERS.length} tài khoản, ${VEHICLES.length} phương tiện, ${violations.length} vi phạm, ${invoices.length} biên lai, ${LOGINS.length} lượt đăng nhập.`);
}

// Dùng như một seed của knex: chỉ chạy trên CSDL demo, CSDL khác thì bỏ qua.
exports.seed = async (knex) => {
  if (!isDemoDb(knex)) {
    console.log('Bỏ qua seed_demo_report.js (chỉ chạy trên CSDL có tên kết thúc bằng _demo).');
    return;
  }
  await run(knex);
};

// Chạy trực tiếp: node src/db/seeds/seed_demo_report.js
if (require.main === module) {
  const db = require('../knex');
  run(db)
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => db.destroy());
}
