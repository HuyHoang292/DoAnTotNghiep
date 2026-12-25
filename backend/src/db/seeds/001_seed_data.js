/**
 * Dữ liệu mẫu cho môi trường dev / demo.
 * ⚠️ Chạy seed sẽ XOÁ toàn bộ dữ liệu hiện có trong các bảng bên dưới.
 *
 * - 1 quản trị viên, 3 cán bộ, 25 công dân (user-citizen-001..003 dùng email thật để nhận thư).
 * - Mức phạt theo loại xe (ô tô / xe máy) cho từng lỗi.
 * - 4 camera, 25 phương tiện, 6 giấy phép lái xe, 18 vi phạm, 10 biên lai,
 *   thông báo, lịch sử đăng nhập và nhật ký thao tác.
 * - Kỳ thống kê "7 ngày" nằm trong 24/11/2026 – 30/11/2026 (giờ Việt Nam).
 * - Mật khẩu mặc định của mọi tài khoản: 123456
 *
 * Chạy: npm run db:seed   (hoặc: npx knex seed:run --specific=001_seed_data.js)
 */
const bcrypt = require('bcryptjs');

const IMG = {
  bike07682: 'https://res.cloudinary.com/swmrzf85/image/upload/v1793609320/doantotnghiep/camera-events/f0ecf4ee-bf01-406b-b2bb-82e6edc28b03.jpg',
  bike07682Plate: 'https://res.cloudinary.com/swmrzf85/image/upload/v1793611176/doantotnghiep/camera-events/f0ecf4ee-bf01-406b-b2bb-82e6edc28b03-closeup.jpg',
  bikeSh: 'https://res.cloudinary.com/swmrzf85/image/upload/v1793609444/doantotnghiep/camera-events/06db19b8-4714-4ac3-8767-82fa326e867c.jpg',
  bikeShPlate: 'https://res.cloudinary.com/swmrzf85/image/upload/v1793611146/doantotnghiep/camera-events/06db19b8-4714-4ac3-8767-82fa326e867c-closeup.jpg',
  mazda: 'https://res.cloudinary.com/swmrzf85/image/upload/v1793174758/doantotnghiep/vehicles/go3sbsvujobtkokiktdm.jpg',
  kia: 'https://res.cloudinary.com/swmrzf85/image/upload/v1793174771/doantotnghiep/vehicles/y2d2cnolhdoctmncjomy.jpg',
};

const FINES = [
  ['RED_LIGHT', 'Vượt đèn đỏ / đèn vàng', 'Điều khiển phương tiện vượt qua hiệu lệnh đèn tín hiệu giao thông (đèn đỏ hoặc đèn vàng)', 4000000, 6000000, 5000000],
  ['WRONG_LANE', 'Đi sai làn đường', 'Điều khiển phương tiện không đúng phần đường, làn đường quy định', 800000, 1200000, 1000000],
  ['SPEEDING', 'Chạy quá tốc độ', 'Điều khiển phương tiện chạy quá tốc độ quy định', 2000000, 4000000, 3000000],
  ['ILLEGAL_PARKING', 'Đỗ xe trái quy định', 'Dừng, đỗ xe không đúng nơi quy định', 400000, 1000000, 800000],
  ['HELMET_LESS', 'Không đội mũ bảo hiểm', 'Người điều khiển, người ngồi trên xe mô tô không đội mũ bảo hiểm', 400000, 600000, 500000],
  ['WRONG_WAY', 'Đi ngược chiều', 'Điều khiển phương tiện đi ngược chiều của đường một chiều', 4000000, 6000000, 5000000],
].map(([violation_type, title, description, min_amount, max_amount, default_amount]) => ({
  violation_type, title, description, min_amount, max_amount, default_amount,
}));

// Mức phạt riêng theo loại phương tiện (NĐ 168/2024/NĐ-CP); mức mặc định = mức trung bình của khung.
// Ô tô theo Điều 6 (xe con, xe tải, xe khách cùng một khung), xe máy theo Điều 7.
// Loại xe không có ở đây (OTHER, chưa xác định) thì dùng mức chung trong FINES.
const FINE_BASIS = 'Nghị định 168/2024/NĐ-CP';
const CAR_TYPES = ['CAR', 'TRUCK', 'BUS'];
const MOTO_TYPES = ['MOTORBIKE'];
const FINE_RATES = [
  ['RED_LIGHT', CAR_TYPES, 18000000, 20000000],
  ['RED_LIGHT', MOTO_TYPES, 4000000, 6000000],
  ['WRONG_WAY', CAR_TYPES, 18000000, 20000000],
  ['WRONG_WAY', MOTO_TYPES, 4000000, 6000000],
  ['WRONG_LANE', CAR_TYPES, 4000000, 6000000],
  ['WRONG_LANE', MOTO_TYPES, 600000, 800000],
  // Luật chia theo số km/h vượt quá; hệ thống không lưu tốc độ nên lấy bậc vượt 10–20 km/h
  ['SPEEDING', CAR_TYPES, 4000000, 6000000],
  ['SPEEDING', MOTO_TYPES, 800000, 1000000],
  // Luật chia theo vị trí dừng, đỗ; lấy bậc đỗ xe sai quy định thường gặp trong đô thị
  ['ILLEGAL_PARKING', CAR_TYPES, 800000, 1000000],
  ['ILLEGAL_PARKING', MOTO_TYPES, 400000, 600000],
  // Chỉ áp dụng cho xe máy
  ['HELMET_LESS', MOTO_TYPES, 400000, 600000],
].flatMap(([violation_type, vehicleTypes, min_amount, max_amount]) => vehicleTypes.map((vehicle_type) => ({
  violation_type, vehicle_type, min_amount, max_amount, default_amount: (min_amount + max_amount) / 2, legal_basis: FINE_BASIS,
})));

// Mức phạt mặc định của một lỗi theo loại xe vi phạm
function fineOf(type, vehicleType) {
  const rate = FINE_RATES.find((r) => r.violation_type === type && r.vehicle_type === vehicleType);
  return (rate ?? FINES.find((f) => f.violation_type === type)).default_amount;
}

const ADMIN = 'user-admin-001';
const OFF1 = 'user-officer-001';
const OFF2 = 'user-officer-002';
const OFF3 = 'user-officer-003';

const USERS = [
  { id: ADMIN, full_name: 'Trần Quản Trị', national_id: '001090000001', email: 'admin@traffic.gov.vn', phone: '0901000001', gender: 'MALE', date_of_birth: '1990-01-01', address: 'Số 1 Lê Duẩn', ward: 'Bến Nghé', city: 'Quận 1', province: 'TP. Hồ Chí Minh', role: 'ADMIN', badge_number: 'ADM-01', created_at: '2026-06-01 08:00:00' },
  { id: OFF1, full_name: 'Nguyễn Văn Cảnh Sát', national_id: '001090123456', email: 'officer@traffic.gov.vn', phone: '0901111222', gender: 'MALE', date_of_birth: '1985-05-15', address: 'Số 25 Trần Hưng Đạo', ward: 'Cửa Nam', city: 'Quận Hoàn Kiếm', province: 'Hà Nội', role: 'OFFICER', badge_number: 'CA-12345', created_by: ADMIN, created_at: '2026-06-02 08:00:00' },
  { id: OFF2, full_name: 'Lê Minh Tuấn', national_id: '001091222333', email: 'tuan.le@traffic.gov.vn', phone: '0902222333', gender: 'MALE', date_of_birth: '1988-08-08', address: 'Số 12 Nguyễn Du', ward: 'Bến Thành', city: 'Quận 1', province: 'TP. Hồ Chí Minh', role: 'OFFICER', badge_number: 'CA-12346', created_by: ADMIN, created_at: '2026-09-15 08:00:00' },
  { id: OFF3, full_name: 'Phạm Thu Hà', national_id: '001193444555', email: 'ha.pham@traffic.gov.vn', phone: '0903444555', gender: 'FEMALE', date_of_birth: '1993-03-03', address: 'Số 8 Hai Bà Trưng', ward: 'Tràng Tiền', city: 'Quận Hoàn Kiếm', province: 'Hà Nội', role: 'OFFICER', badge_number: 'CA-12347', created_by: ADMIN, created_at: '2026-11-25 09:10:00', must_change_password: true },
  { id: 'user-citizen-001', full_name: 'Nguyễn Sỹ Huy Hoàng', national_id: '040204001821', email: 'michaelhoang2902@gmail.com', phone: '0842922004', gender: 'MALE', date_of_birth: '2004-02-29', address: '123 ABC', ward: 'Hoà Cường', city: 'Quận Hải Châu', province: 'Đà Nẵng', role: 'CITIZEN', created_by: OFF1, created_at: '2026-07-10 09:00:00' },
  { id: 'user-citizen-002', full_name: 'Huy Hoàng', national_id: '001095777666', email: 'michael290204@gmail.com', phone: '0977666555', gender: 'FEMALE', date_of_birth: '1998-12-05', address: '456 Điện Biên Phủ', ward: 'Phường 25', city: 'Quận Bình Thạnh', province: 'TP. Hồ Chí Minh', role: 'CITIZEN', created_by: OFF1, created_at: '2026-08-05 10:00:00' },
  { id: 'user-citizen-003', full_name: 'Michael Hoàng', national_id: '001095333222', email: 'nshhoang2902@gmail.com', phone: '0933222111', gender: 'MALE', date_of_birth: '1992-03-22', address: '789 Láng Hạ', ward: 'Láng Hạ', city: 'Quận Đống Đa', province: 'Hà Nội', role: 'CITIZEN', created_by: OFF2, created_at: '2026-10-01 14:00:00' },
  { id: 'user-citizen-004', full_name: 'Phạm Minh Đức', national_id: '048098007788', email: 'duc.pham@example.com', phone: '0935777888', gender: 'MALE', date_of_birth: '1998-11-02', address: '12 Lê Duẩn', ward: 'Thạch Thang', city: 'Quận Hải Châu', province: 'Đà Nẵng', role: 'CITIZEN', created_by: OFF2, created_at: '2026-11-24 15:30:00' },
  { id: 'user-citizen-005', full_name: 'Võ Thanh Hương', national_id: '079196008899', email: 'huong.vo@example.com', phone: '0938999000', gender: 'FEMALE', date_of_birth: '1996-06-16', address: '88 Võ Văn Tần', ward: 'Phường 6', city: 'Quận 3', province: 'TP. Hồ Chí Minh', role: 'CITIZEN', created_by: OFF1, created_at: '2026-11-27 10:15:00', must_change_password: true },
  { id: 'user-citizen-006', full_name: 'Đặng Quốc Khánh', national_id: '001087009911', email: 'khanh.dang@example.com', phone: '0904555666', gender: 'MALE', date_of_birth: '1987-01-30', address: '21 Kim Mã', ward: 'Kim Mã', city: 'Quận Ba Đình', province: 'Hà Nội', role: 'CITIZEN', created_by: OFF1, created_at: '2026-09-20 08:30:00', status: 'SUSPENDED' },
  // ── Chủ các xe có biển số do AI đọc được khi giám sát cam-001, cam-002 (đèn giả lập: xanh 1s, vàng 1s, đỏ 100s) ──
  { id: 'user-citizen-008', full_name: 'Trần Văn Lực', national_id: '046090000496', email: 'citizen008@example.com', phone: '0905420984', gender: 'MALE', date_of_birth: '1990-04-12', address: '14 Lê Lợi', ward: 'Phú Hội', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 08:00:00' },
  { id: 'user-citizen-009', full_name: 'Lê Thị Mai', national_id: '046195000533', email: 'citizen009@example.com', phone: '0905422357', gender: 'FEMALE', date_of_birth: '1995-08-23', address: '32 Hùng Vương', ward: 'Phú Nhuận', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 08:07:00' },
  { id: 'user-citizen-010', full_name: 'Nguyễn Hữu Phước', national_id: '046088000570', email: 'citizen010@example.com', phone: '0905423730', gender: 'MALE', date_of_birth: '1988-02-17', address: '7 Nguyễn Huệ', ward: 'Vĩnh Ninh', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 08:14:00' },
  { id: 'user-citizen-011', full_name: 'Hoàng Thị Thu Trang', national_id: '046199000607', email: 'citizen011@example.com', phone: '0905425103', gender: 'FEMALE', date_of_birth: '1999-11-05', address: '120 Điện Biên Phủ', ward: 'Trường An', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 08:21:00' },
  { id: 'user-citizen-012', full_name: 'Phan Đình Quý', national_id: '046085000644', email: 'citizen012@example.com', phone: '0905426476', gender: 'MALE', date_of_birth: '1985-06-30', address: '45 Trần Phú', ward: 'Phước Vĩnh', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 08:28:00' },
  { id: 'user-citizen-013', full_name: 'Võ Minh Tâm', national_id: '046092000681', email: 'citizen013@example.com', phone: '0905427849', gender: 'MALE', date_of_birth: '1992-09-14', address: '9 Bà Triệu', ward: 'Xuân Phú', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 08:35:00' },
  { id: 'user-citizen-014', full_name: 'Đỗ Thị Hạnh', national_id: '046197000718', email: 'citizen014@example.com', phone: '0905429222', gender: 'FEMALE', date_of_birth: '1997-01-21', address: '66 Nguyễn Sinh Cung', ward: 'Vỹ Dạ', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 08:42:00' },
  { id: 'user-citizen-015', full_name: 'Bùi Quang Vinh', national_id: '046083000755', email: 'citizen015@example.com', phone: '0905430595', gender: 'MALE', date_of_birth: '1983-03-08', address: '18 Trần Hưng Đạo', ward: 'Phú Hòa', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 08:49:00' },
  { id: 'user-citizen-016', full_name: 'Ngô Thị Lan Anh', national_id: '046100000792', email: 'citizen016@example.com', phone: '0905431968', gender: 'FEMALE', date_of_birth: '2000-12-02', address: '25 Lê Duẩn', ward: 'Tây Lộc', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 09:00:00' },
  { id: 'user-citizen-017', full_name: 'Huỳnh Văn Thắng', national_id: '046094000829', email: 'citizen017@example.com', phone: '0905433341', gender: 'MALE', date_of_birth: '1994-07-19', address: '81 Phan Đình Phùng', ward: 'Vĩnh Ninh', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 09:07:00' },
  { id: 'user-citizen-018', full_name: 'Dương Thị Ngọc', national_id: '046191000866', email: 'citizen018@example.com', phone: '0905434714', gender: 'FEMALE', date_of_birth: '1991-05-27', address: '3 Kim Long', ward: 'Kim Long', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 09:14:00' },
  { id: 'user-citizen-019', full_name: 'Lê Quốc Bảo', national_id: '046001000903', email: 'citizen019@example.com', phone: '0905436087', gender: 'MALE', date_of_birth: '2001-10-10', address: '52 Ngự Bình', ward: 'An Cựu', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 09:21:00' },
  { id: 'user-citizen-020', full_name: 'Trương Thị Hồng', national_id: '046189000940', email: 'citizen020@example.com', phone: '0905437460', gender: 'FEMALE', date_of_birth: '1989-12-15', address: '40 Đặng Thái Thân', ward: 'Thuận Hòa', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 09:28:00' },
  { id: 'user-citizen-021', full_name: 'Nguyễn Văn Toàn', national_id: '046086000977', email: 'citizen021@example.com', phone: '0905438833', gender: 'MALE', date_of_birth: '1986-08-03', address: '11 Tôn Đức Thắng', ward: 'Phường Đúc', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 09:35:00' },
  { id: 'user-citizen-022', full_name: 'Phạm Thị Kim Oanh', national_id: '046196001014', email: 'citizen022@example.com', phone: '0905440206', gender: 'FEMALE', date_of_birth: '1996-04-29', address: '27 Phạm Văn Đồng', ward: 'Vỹ Dạ', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 09:42:00' },
  { id: 'user-citizen-023', full_name: 'Hồ Đức Long', national_id: '046093001051', email: 'citizen023@example.com', phone: '0905441579', gender: 'MALE', date_of_birth: '1993-02-11', address: '15 Chi Lăng', ward: 'Phú Hậu', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 09:49:00' },
  { id: 'user-citizen-024', full_name: 'Lương Văn Hải', national_id: '046079001088', email: 'citizen024@example.com', phone: '0905442952', gender: 'MALE', date_of_birth: '1979-05-09', address: '9 Lê Thánh Tôn', ward: 'Thuận Thành', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 09:56:00' },
  { id: 'user-citizen-025', full_name: 'Trịnh Thị Thanh Thảo', national_id: '079190001125', email: 'citizen025@example.com', phone: '0905444325', gender: 'FEMALE', date_of_birth: '1990-09-18', address: '210 Nguyễn Văn Trỗi', ward: 'Phường 8', city: 'Quận Phú Nhuận', province: 'TP. Hồ Chí Minh', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 10:03:00' },
  { id: 'user-citizen-026', full_name: 'Đoàn Văn Phúc', national_id: '046084001162', email: 'citizen026@example.com', phone: '0905445698', gender: 'MALE', date_of_birth: '1984-07-21', address: '33 Nguyễn Trãi', ward: 'Tây Lộc', city: 'TP. Huế', province: 'Thừa Thiên Huế', role: 'CITIZEN', created_by: OFF1, created_at: '2026-12-04 10:10:00' },
];

const CAMERAS = [
  { id: 'cam-001', camera_code: 'CAM_DIENBIENPHU_01', location_name: 'Điện Biên Phủ', latitude: 16.066042, longitude: 108.192119, road_segment: 'Quận Thanh Khê, Đà Nẵng', status: 'ONLINE',
    video_url: 'https://res.cloudinary.com/swmrzf85/video/upload/v1793343082/Traffic.mp4',
    stop_line: { x1: 0, y1: 0.833, x2: 0.81, y2: 0.833, travelSide: -1 },
    signal_config: { mode: 'VISION', roi: { x1: 0.972, y1: 0.262, x2: 1, y2: 0.378 } },
    // Hướng đi khi đèn đỏ, khoanh theo quỹ đạo xe thật trong video: rẽ phải vào đường nhánh góc trên bên phải
    // (được rẽ khi đèn mũi tên xanh sáng), đi thẳng lên cuối đường, rẽ trái vào phần đường bên trái vạch chéo.
    // Chỗ rẽ cách vạch dừng xa nên xe cần 6–8 giây mới tới, chờ tối đa 10 giây.
    turn_config: {
      exitZones: {
        RIGHT: [[0.6805, 0.1486], [0.8122, 0.1161], [0.7878, 0.0641], [0.6463, 0.0641]],
        STRAIGHT: [[0.6528, 0.0597], [0.4317, 0.0684], [0.4626, 0.0034], [0.6252, 0.0055]],
        LEFT: [[0.0821, 0.6234], [0.4561, 0.0207], [0.0122, 0.0185], [0.0203, 0.6104]],
      },
      permissions: [
        { movement: 'RIGHT', source: 'ARROW_LIGHT', vehicleClasses: [], roi: { x1: 0.9683, y1: 0.4066, x2: 0.9976, y2: 0.4478 } },
      ],
      judgeSeconds: 10,
    } },
  { id: 'cam-002', camera_code: 'CAM_TRUONGCHINH_01', location_name: 'Trường Chinh', latitude: 16.036960, longitude: 108.187038, road_segment: 'Quận An Khê, Đà Nẵng', status: 'ONLINE',
    video_url: 'https://res.cloudinary.com/swmrzf85/video/upload/v1793343080/Traffic1.mp4',
    stop_line: { x1: 0.12, y1: 0.593, x2: 0.778, y2: 0.593, travelSide: -1 },
    signal_config: { mode: 'VISION', roi: { x1: 0.962, y1: 0.012, x2: 0.992, y2: 0.128 } } },
  { id: 'cam-003', camera_code: 'CAM_NGUYENHUUTHO_01', location_name: 'Nguyễn Hữu Thọ', latitude: 16.036945, longitude: 108.209880, road_segment: 'Quận Cẩm Lệ, Đà Nẵng', status: 'MAINTENANCE' },
  { id: 'cam-officer-manual', camera_code: 'OFFICER_MANUAL', location_name: 'Ghi nhận trực tiếp bởi cán bộ', road_segment: 'Hiện trường', status: 'ONLINE' },
];

const VEHICLES = [
  { id: 'vehicle-001', license_plate: '75G1-076.82', owner_id: 'user-citizen-001', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'Air Blade 125', color: 'Đen', registered_at: '2023-01-15', chassis_number: 'RLHJF6310NY012345', engine_number: 'JF63E-7712345', insurance_number: 'BH-2026-000123', plate_image_url: IMG.bike07682Plate, verification_status: 'APPROVED', verified_at: '2026-07-11 08:00:00' },
  { id: 'vehicle-002', license_plate: '75G1-472.47', owner_id: 'user-citizen-001', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'SH 150i', color: 'Trắng', registered_at: '2023-05-20', chassis_number: 'RLHKF1830PY054321', engine_number: 'KF18E-5054321', insurance_number: 'BH-2026-000124', plate_image_url: IMG.bikeShPlate, verification_status: 'PENDING' },
  { id: 'vehicle-003', license_plate: '51A-602.16', owner_id: 'user-citizen-002', vehicle_type: 'CAR', brand: 'Mazda', model: 'CX-5', color: 'Trắng', registered_at: '2023-11-11', chassis_number: 'RP8KF4W7XPA601234', engine_number: 'PY-6601234', plate_image_url: IMG.mazda, verification_status: 'APPROVED', verified_at: '2026-08-06 09:00:00' },
  { id: 'vehicle-004', license_plate: '51A-720.78', owner_id: 'user-citizen-003', vehicle_type: 'CAR', brand: 'Kia', model: 'K3', color: 'Xám', registered_at: '2023-09-09', chassis_number: 'RNYB5814XPM720780', engine_number: 'G4FG-7207800', plate_image_url: IMG.kia, verification_status: 'APPROVED', verified_at: '2026-10-02 09:00:00' },
  { id: 'vehicle-005', license_plate: '43A-888.19', owner_id: 'user-citizen-004', vehicle_type: 'CAR', brand: 'Hyundai', model: 'Accent', color: 'Đỏ', registered_at: '2024-02-14', chassis_number: 'RLUBC41BXRN888190', engine_number: 'G4LC-8881900', verification_status: 'REVISION_REQUESTED', citizen_feedback: 'Màu xe thực tế là đỏ đô, đề nghị cập nhật số khung theo giấy đăng ký mới.' },
  { id: 'vehicle-006', license_plate: '29A-135.79', owner_id: 'user-citizen-006', vehicle_type: 'CAR', brand: 'VinFast', model: 'Lux A2.0', color: 'Xanh', registered_at: '2022-06-01', verification_status: 'APPROVED', verified_at: '2026-09-21 08:00:00' },
  // ── Xe qua vạch ở cam-001, cam-002 khi giám sát AI (đèn giả lập xanh 1s, vàng 1s, đỏ 100s) ──
  // Biển số ĐÚNG đã đối chiếu bằng mắt trên ảnh cận và ảnh toàn cảnh. Chỗ AI đọc sai ghi ở cuối dòng:
  // khi giám sát, vi phạm của các xe đó sẽ báo "Không tìm thấy phương tiện" để cán bộ sửa biển số.
  // Không đọc được kể cả bằng mắt (ảnh mờ / biển hỏng) nên không tạo: cam-001 t=11.7s (75H1-?765), cam-002 t=19.7s (75H1-?91?).
  { id: 'vehicle-007', license_plate: '75G1-191.80', owner_id: 'user-citizen-008', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'Wave Alpha', color: 'Đỏ đen', registered_at: '2021-01-01', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001 t=4.2s, AI đọc sai: 75G1-191.00
  { id: 'vehicle-008', license_plate: '75F1-293.32', owner_id: 'user-citizen-009', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'Vision', color: 'Trắng', registered_at: '2022-02-04', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001
  { id: 'vehicle-009', license_plate: '75B1-089.93', owner_id: 'user-citizen-010', vehicle_type: 'MOTORBIKE', brand: 'Yamaha', model: 'Exciter 155', color: 'Xanh GP', registered_at: '2023-03-07', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001
  { id: 'vehicle-010', license_plate: '75G1-371.03', owner_id: 'user-citizen-011', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'Air Blade 125', color: 'Đen', registered_at: '2024-04-10', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001 t=22.9s, AI đọc sai: 75F1-7103
  { id: 'vehicle-011', license_plate: '75H1-776.57', owner_id: 'user-citizen-012', vehicle_type: 'MOTORBIKE', brand: 'Yamaha', model: 'Sirius', color: 'Đỏ', registered_at: '2021-05-13', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001
  { id: 'vehicle-012', license_plate: '75A-217.14', owner_id: 'user-citizen-013', vehicle_type: 'CAR', brand: 'Toyota', model: 'Vios', color: 'Bạc', registered_at: '2022-06-16', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001
  { id: 'vehicle-013', license_plate: '75G1-301.27', owner_id: 'user-citizen-014', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'Lead 125', color: 'Xám', registered_at: '2023-07-19', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001
  { id: 'vehicle-014', license_plate: '75F5-9703', owner_id: 'user-citizen-015', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'Dream', color: 'Nâu', registered_at: '2024-08-22', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001 t=24.0s, AI đọc sai: 35F-5970
  { id: 'vehicle-015', license_plate: '75G1-388.87', owner_id: 'user-citizen-016', vehicle_type: 'MOTORBIKE', brand: 'Suzuki', model: 'Raider R150', color: 'Đen', registered_at: '2021-09-25', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001
  { id: 'vehicle-016', license_plate: '75H1-267.66', owner_id: 'user-citizen-017', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'Winner X', color: 'Đỏ đen', registered_at: '2022-10-01', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001
  { id: 'vehicle-017', license_plate: '75A-331.75', owner_id: 'user-citizen-018', vehicle_type: 'CAR', brand: 'Kia', model: 'Morning', color: 'Đỏ', registered_at: '2023-11-04', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001
  { id: 'vehicle-018', license_plate: '75F2-048.26', owner_id: 'user-citizen-019', vehicle_type: 'MOTORBIKE', brand: 'Yamaha', model: 'Janus', color: 'Hồng', registered_at: '2024-12-07', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001
  { id: 'vehicle-019', license_plate: '75B1-318.89', owner_id: 'user-citizen-020', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'Future 125', color: 'Xanh', registered_at: '2021-01-10', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001 t=27.3s, AI đọc sai: 75B1-318.09
  { id: 'vehicle-020', license_plate: '75G1-369.34', owner_id: 'user-citizen-021', vehicle_type: 'MOTORBIKE', brand: 'SYM', model: 'Attila', color: 'Trắng', registered_at: '2022-02-13', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001
  { id: 'vehicle-021', license_plate: '75G1-376.19', owner_id: 'user-citizen-022', vehicle_type: 'MOTORBIKE', brand: 'Piaggio', model: 'Liberty', color: 'Xanh ngọc', registered_at: '2023-03-16', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001 t=28.2s, AI đọc sai: 75G1-388.87 (biển xe đi cạnh); backend vẫn ghi vi phạm riêng vì khác thời điểm cắt vạch
  { id: 'vehicle-022', license_plate: '75F1-138.46', owner_id: 'user-citizen-023', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'Wave Alpha', color: 'Đỏ đen', registered_at: '2024-04-19', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-002 t=8.7s
  { id: 'vehicle-023', license_plate: '75S1-3800', owner_id: 'user-citizen-024', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'Cub 81', color: 'Xanh', registered_at: '2008-03-12', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001 t=5.6s, AI không đọc được
  { id: 'vehicle-024', license_plate: '50H-360.51', owner_id: 'user-citizen-025', vehicle_type: 'CAR', plate_color: 'YELLOW', brand: 'Toyota', model: 'Fortuner', color: 'Trắng', registered_at: '2022-08-25', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001 t=28.9s, AI đọc sai: 58H-3651 (trước khi AI cắt biển riêng từng xe: 75G1-376.19 của xe máy bên cạnh)
  { id: 'vehicle-025', license_plate: '75Z1-3963', owner_id: 'user-citizen-026', vehicle_type: 'MOTORBIKE', brand: 'Honda', model: 'Wave RSX', color: 'Đen', registered_at: '2012-05-18', verification_status: 'APPROVED', verified_at: '2026-12-04 10:00:00' }, // cam-001 t=27.75s, AI đọc sai: 75Z-1393
];

// Ảnh cận biển số của các xe 007–025, do AI cắt khi giám sát cam-001 (đèn giả lập) và cam-002, đã lưu trên Cloudinary.
// Đã đối chiếu bằng mắt: biển trong ảnh là của đúng xe đó. Riêng vehicle-021, AI cắt nhầm biển xe bên cạnh (75G1-388.87)
// nên ảnh được cắt lại thủ công từ ảnh toàn cảnh t=28.2s. Biển bị loá / mờ không đọc được thì không tạo xe, không có ảnh.
const CAM_PLATE_IMG = {
  'vehicle-007': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431188/doantotnghiep/camera-events/162b715b-80c0-43ce-8214-9b60a268dc1b-closeup.jpg',
  'vehicle-008': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431468/doantotnghiep/camera-events/87624679-0c6a-4ba6-9aac-2668baa2bcd7-closeup.jpg',
  'vehicle-009': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431475/doantotnghiep/camera-events/21aaccb4-e3a8-4ed3-a94a-ec43bbe8f57c-closeup.jpg',
  'vehicle-010': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431481/doantotnghiep/camera-events/8e3c88f2-64a0-4c73-a9c2-b380444a579b-closeup.jpg',
  'vehicle-011': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431487/doantotnghiep/camera-events/bcc412fb-d665-4ec7-8efb-a9762e3d8fb4-closeup.jpg',
  'vehicle-012': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431492/doantotnghiep/camera-events/432ac116-5636-47e5-8483-1785fbd4adea-closeup.jpg',
  'vehicle-013': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431498/doantotnghiep/camera-events/d1cf79f7-1cf8-4c5d-956f-83c3dbce1f8f-closeup.jpg',
  'vehicle-014': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431504/doantotnghiep/camera-events/f99fe98c-ebb2-4b72-ac23-8cbc9ebe3ef8-closeup.jpg',
  'vehicle-015': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431510/doantotnghiep/camera-events/7d9591ca-04fd-45da-a963-cfa598f45350-closeup.jpg',
  'vehicle-016': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431515/doantotnghiep/camera-events/32a6df1c-a25e-41bd-8e5b-44945bbc9ff5-closeup.jpg',
  'vehicle-017': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431521/doantotnghiep/camera-events/9f8ee329-795e-45e0-bf23-0dd04dc6b6bc-closeup.jpg',
  'vehicle-018': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431526/doantotnghiep/camera-events/6d270392-ffcc-496e-bc57-d3b34b016cb8-closeup.jpg',
  'vehicle-019': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431532/doantotnghiep/camera-events/9aab4797-7903-43f4-9054-246272dc7433-closeup.jpg',
  'vehicle-020': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431538/doantotnghiep/camera-events/a8c50ea0-7d62-4b5c-9155-55adfd8042c2-closeup.jpg',
  'vehicle-021': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431639/doantotnghiep/camera-events/5b905fa4-54f2-4df2-9604-e29a78702457-closeup-75G1-37619.jpg',
  'vehicle-022': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431209/doantotnghiep/camera-events/15af4739-0584-4231-a1f7-a88bf3ccacbc-closeup.jpg',
  'vehicle-023': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431196/doantotnghiep/camera-events/b8f78698-b55a-4c83-8439-953179c25bd5-closeup.jpg',
  'vehicle-024': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431556/doantotnghiep/camera-events/d93004f7-44b6-443a-b269-e910149644d2-closeup.jpg',
  'vehicle-025': 'https://res.cloudinary.com/swmrzf85/image/upload/v1796431544/doantotnghiep/camera-events/0dab5836-ca15-4fb8-b2c5-40167cd2cb89-closeup.jpg',
};

const LICENSES = [
  { id: 'dl-001', user_id: 'user-citizen-001', license_number: '480123456789', license_class: 'A1', issue_date: '2012-05-10', expiry_date: null, issued_by: 'Sở GTVT Đà Nẵng' },
  { id: 'dl-002', user_id: 'user-citizen-001', license_number: '480198765432', license_class: 'B2', issue_date: '2018-07-02', expiry_date: '2028-07-02', issued_by: 'Sở GTVT Đà Nẵng' },
  { id: 'dl-003', user_id: 'user-citizen-002', license_number: '790234567890', license_class: 'B', issue_date: '2025-04-15', expiry_date: '2035-04-15', issued_by: 'Cục CSGT - Bộ Công an' },
  { id: 'dl-004', user_id: 'user-citizen-003', license_number: '010345678901', license_class: 'B2', issue_date: '2012-09-20', expiry_date: '2022-09-20', issued_by: 'Sở GTVT Hà Nội', status: 'EXPIRED' },
  { id: 'dl-005', user_id: 'user-citizen-004', license_number: '480456789012', license_class: 'B', issue_date: '2024-01-05', expiry_date: '2034-01-05', issued_by: 'Cục CSGT - Bộ Công an' },
  { id: 'dl-006', user_id: 'user-citizen-006', license_number: '010567890123', license_class: 'A1', issue_date: '2010-05-05', expiry_date: null, issued_by: 'Sở GTVT Hà Nội', status: 'SUSPENDED' },
];

const PLATE = Object.fromEntries(VEHICLES.map((v) => [v.id, v.license_plate]));
const VEHICLE_TYPE = Object.fromEntries(VEHICLES.map((v) => [v.id, v.vehicle_type]));
const EVIDENCE = { 'vehicle-001': IMG.bike07682, 'vehicle-002': IMG.bikeSh, 'vehicle-003': IMG.mazda, 'vehicle-004': IMG.kia };
const PLATE_IMG = { 'vehicle-001': IMG.bike07682Plate, 'vehicle-002': IMG.bikeShPlate };

/** Vi phạm. Trong kỳ 24/11–30/11/2026 là phần lớn; một số bản ghi tháng 10–11 cho kỳ 30/90 ngày. */
const VIOLATIONS = [
  // ── Chờ cán bộ duyệt (AI phát hiện) ──
  { id: '8f3a2c91-4c2e-4b8a-9d1f-000000000101', veh: 'vehicle-001', cam: 'cam-001', at: '2026-11-30 06:42:10', status: 'AI_PENDING', conf: 0.94 },
  { id: 'c47e1b05-4c2e-4b8a-9d1f-000000000102', veh: 'vehicle-003', cam: 'cam-002', at: '2026-11-29 17:25:36', status: 'AI_PENDING', conf: 0.88 },
  { id: '2d9b6e47-4c2e-4b8a-9d1f-000000000103', veh: 'vehicle-002', cam: 'cam-002', at: '2026-11-29 07:58:02', status: 'AI_PENDING', conf: 0.71 },
  { id: 'e15a7f3c-4c2e-4b8a-9d1f-000000000104', veh: 'vehicle-004', cam: 'cam-001', at: '2026-11-28 18:12:47', status: 'AI_PENDING', conf: 0.63 },

  // ── Đã xác minh, chờ phát hành biên lai ──
  { id: '5b7e0c1f-4c2e-4b8a-9d1f-000000000106', veh: 'vehicle-001', cam: 'cam-002', at: '2026-11-27 08:15:00', status: 'OFFICER_VERIFIED', by: OFF1, vAt: '2026-11-27 09:30:00', conf: 0.95 },
  { id: 'a2f69d34-4c2e-4b8a-9d1f-000000000107', veh: 'vehicle-003', cam: 'cam-officer-manual', at: '2026-11-26 16:40:00', status: 'OFFICER_VERIFIED', type: 'ILLEGAL_PARKING', source: 'OFFICER', by: OFF2, vAt: '2026-11-26 16:45:00', conf: 1 },
  { id: '17d4b8e2-4c2e-4b8a-9d1f-000000000108', veh: 'vehicle-004', cam: 'cam-officer-manual', at: '2026-11-29 09:05:00', status: 'OFFICER_VERIFIED', type: 'SPEEDING', source: 'OFFICER', by: OFF1, vAt: '2026-11-29 09:10:00', conf: 1 },

  // ── Bị từ chối ──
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

async function seedAll(db) {
  const dbName = db.client.config.connection.database;
  await db.raw('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of ['bank_transactions', 'password_resets', 'login_history', 'audit_logs', 'notifications', 'payment_reports', 'invoices', 'camera_events', 'violations', 'cameras', 'fine_rates', 'fines', 'vehicle_verification_history', 'vehicles', 'driver_licenses', 'users']) {
    await db(t).truncate();
  }
  await db.raw('SET FOREIGN_KEY_CHECKS = 1');

  await db('fines').insert(FINES);
  await db('fine_rates').insert(FINE_RATES);
  await db('cameras').insert(CAMERAS.map((c) => ({
    ...c,
    stop_line: c.stop_line ? JSON.stringify(c.stop_line) : null,
    signal_config: c.signal_config ? JSON.stringify(c.signal_config) : null,
    turn_config: c.turn_config ? JSON.stringify(c.turn_config) : null,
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
  await db('vehicles').insert(VEHICLES.map((v) => ({ plate_color: 'WHITE', created_at: '2026-07-10 09:30:00', plate_image_url: CAM_PLATE_IMG[v.id] ?? null, ...v })));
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
      // Vi phạm AI phát hiện có loại xe do AI nhận ra trên camera
      detected_vehicle_type: (v.source ?? 'AI') === 'AI' ? VEHICLE_TYPE[v.veh] ?? null : null,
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
    amount: fineOf(v.type ?? 'RED_LIGHT', VEHICLE_TYPE[v.veh]),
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

  console.log(`✅ Đã nạp dữ liệu mẫu vào ${dbName}: ${USERS.length} tài khoản, ${VEHICLES.length} phương tiện, ${violations.length} vi phạm, ${invoices.length} biên lai, ${LOGINS.length} lượt đăng nhập.`);
}

exports.seed = (knex) => seedAll(knex);
