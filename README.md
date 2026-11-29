# Hệ Thống Quản Lý Và Xử Lý Vi Phạm Giao Thông

Ứng dụng web hỗ trợ lực lượng cảnh sát giao thông **phát hiện, xác minh và xử phạt vi phạm** dựa trên camera giám sát kết hợp **AI (YOLO)**: nhận diện biển số từ ảnh và **tự phát hiện xe vượt đèn đỏ từ video camera**. Công dân có thể **tra cứu vi phạm, hóa đơn, giấy phép lái xe, nhận thông báo** và xác nhận thông tin phương tiện của mình.

> Đồ án tốt nghiệp — Nguyễn Sỹ Huy Hoàng

---

## Mục Lục

- [Chức Năng](#chức-năng)
- [Kiến Trúc Hệ Thống](#kiến-trúc-hệ-thống)
- [Công Nghệ Sử Dụng](#công-nghệ-sử-dụng)
- [Cấu Trúc Dự Án](#cấu-trúc-dự-án)
- [Cơ Sở Dữ Liệu](#cơ-sở-dữ-liệu)
- [API Endpoints](#api-endpoints)
- [Chạy Trên Máy (Local)](#chạy-trên-máy-local)
- [Triển Khai (Deploy) Miễn Phí](#triển-khai-deploy-miễn-phí)
- [Biến Môi Trường](#biến-môi-trường)
- [Kiểm Thử](#kiểm-thử)
- [Tài Khoản Mẫu](#tài-khoản-mẫu)
- [Phân Quyền](#phân-quyền)
- [Tài Liệu Thiết Kế](#tài-liệu-thiết-kế)
- [Ghi Chú Phát Triển](#ghi-chú-phát-triển)

---

## Chức Năng

### Chung (mọi người dùng)
- Đăng nhập bằng **email, số CCCD hoặc số điện thoại**; đăng xuất
- Bắt buộc **đổi mật khẩu ở lần đăng nhập đầu tiên** (tài khoản do cán bộ / quản trị viên cấp)
- Đổi mật khẩu; ghi nhận **lịch sử đăng nhập** (thành công / thất bại, IP, trình duyệt)

### Quản trị viên (`ADMIN`)
| Màn hình | Chức năng |
|----------|-----------|
| Tổng quan | Người dùng theo vai trò và đang trực tuyến, lượt đăng nhập thành công / thất bại theo ngày, số phương tiện / vi phạm / hóa đơn và tiền phạt đã thu, khối lượng xử lý của từng cán bộ, hoạt động gần đây |
| Người dùng | Danh sách, tìm kiếm, lọc theo vai trò; **khóa / mở khóa tài khoản**; **thêm tài khoản cán bộ công an**; xem lịch sử đăng nhập |

Quản trị viên cũng dùng được toàn bộ chức năng của cán bộ công an.

### Cán bộ công an (`OFFICER`, `ADMIN`)
| Màn hình | Chức năng |
|----------|-----------|
| Tổng quan | Thống kê vi phạm theo ngày, theo loại, theo điểm camera; vi phạm mới nhất |
| Quét biển số | Tải ảnh lên để AI nhận diện biển số, hoặc tra cứu thủ công → xem phương tiện, chủ xe, vi phạm và biên lai liên quan |
| Công dân | Xem / tìm kiếm, thêm mới (**tự gửi thông tin tài khoản qua email**), cập nhật, xem lịch sử đăng nhập, **quản lý giấy phép lái xe** |
| Phương tiện | Xem / tìm kiếm, đăng ký mới, cập nhật, **cập nhật biển số qua ảnh tải lên**, chuyển nhượng quyền sở hữu |
| Vi phạm | Danh sách có bộ lọc, xem chi tiết, thêm vi phạm thủ công kèm ảnh bằng chứng, xác minh, từ chối, chỉnh sửa biển số |
| Hàng đợi AI | Duyệt các vi phạm do AI phát hiện (`AI_PENDING`), xem **ảnh chụp kèm khung biển số**: xác minh, xác minh và phát hành hóa đơn, hoặc từ chối |
| Hóa đơn | Danh sách biên lai, phát hành hóa đơn từ vi phạm đã xác minh, hủy biên lai (kèm lý do) |
| Camera | Danh sách camera, gắn video, **cấu hình vạch dừng và đèn tín hiệu**, **bật / tắt giám sát AI**, xem **khung hình trực tiếp** có vẽ khung xe và biển số |
| Báo cáo | Thống kê theo kỳ (diễn biến vi phạm và thu phạt, cơ cấu loại vi phạm, địa điểm nhiều vi phạm), xuất CSV |

**Giám sát camera bằng AI (vượt đèn đỏ):** khi bật giám sát, AI Service phát video của camera theo vòng lặp, dùng YOLO (`yolo11n.pt`) + ByteTrack theo dõi từng xe, xác định trạng thái đèn và phát hiện xe **vượt vạch dừng khi đèn đỏ**. Biển số được đọc từ nhiều khung hình lúc xe còn gần camera. Backend định kỳ lấy sự kiện mới, lưu vào `camera_events` và tạo vi phạm `AI_PENDING` (gộp sự kiện trùng của cùng một xe) để cán bộ duyệt.

### Công dân (`CITIZEN`)
| Màn hình | Chức năng |
|----------|-----------|
| Trang chủ | Tổng quan phương tiện, vi phạm và hóa đơn của bản thân |
| Hồ sơ cá nhân | Thông tin cá nhân, **giấy phép lái xe**, đổi mật khẩu |
| Thông báo | **Chuông thông báo** trong ứng dụng khi có vi phạm mới được xác minh; đánh dấu đã đọc |
| Phương tiện | Xem phương tiện đứng tên; **xác nhận**, **yêu cầu chỉnh sửa** hoặc **từ chối** thông tin do cán bộ đăng ký |
| Vi phạm | Tra cứu vi phạm, lọc theo xe / loại / trạng thái / thời gian, xem chi tiết và hóa đơn liên quan |
| Hóa đơn | Danh sách hóa đơn theo trạng thái (chưa nộp, quá hạn, đã nộp), xem chi tiết |

Khi vi phạm được xác minh, công dân nhận **thông báo trong ứng dụng** và **email** (nếu có email).

> **Đang phát triển:** *Quên mật khẩu* và *Khiếu nại vi phạm* đã có giao diện nhưng backend chưa có API tương ứng.

---

## Kiến Trúc Hệ Thống

```
┌──────────────────┐     /api      ┌──────────────────┐    HTTP     ┌───────────────────────┐
│     Frontend     │ ────────────▶ │     Backend      │ ──────────▶ │      AI Service       │
│ React + Vite     │               │ Node.js/Express  │             │ FastAPI + YOLO        │
│ Port 5173        │               │ Port 5000        │             │ Port 8000 (Docker:    │
└──────────────────┘               └───┬──────────┬───┘             │ 7860 trong container) │
                                       │          │                 └───────────────────────┘
                            ┌──────────▼───┐  ┌───▼─────────────────────────────┐
                            │  MySQL 8.0   │  │ Dịch vụ ngoài                   │
                            │  Port 3309   │  │ • Cloudinary (lưu ảnh, video)   │
                            └──────────────┘  │ • Gmail SMTP / Brevo (gửi mail) │
                                              └─────────────────────────────────┘
```

**Luồng xử lý vi phạm**

1. Vi phạm được ghi nhận từ 3 nguồn:
   - **Giám sát camera:** AI phát hiện xe vượt đèn đỏ từ video → backend tạo vi phạm `AI_PENDING`
   - **Ảnh:** cán bộ tải ảnh lên → AI nhận diện biển số (YOLO phát hiện vùng biển số, sau đó đọc từng ký tự)
   - **Thủ công:** cán bộ lập vi phạm (`source = OFFICER`)
2. Vi phạm do AI ghi nhận nằm trong **hàng đợi AI**; cán bộ kiểm tra, sửa biển số nếu cần → **xác minh** (`OFFICER_VERIFIED`) hoặc **từ chối** (`REJECTED`)
3. Khi xác minh, chủ phương tiện nhận **thông báo trong ứng dụng + email**
4. Phát hành hóa đơn → vi phạm chuyển sang `INVOICED`, hóa đơn ở trạng thái `UNPAID`
5. Công dân đăng nhập để tra cứu vi phạm và hóa đơn của mình

---

## Công Nghệ Sử Dụng

### Frontend
| Công nghệ | Phiên bản | Mục đích |
|-----------|-----------|----------|
| React + TypeScript | 18.3 / 5.2 | Xây dựng giao diện |
| Vite | 5.2 | Build tool, dev server, proxy `/api` |
| TanStack Router | 1.31 | Định tuyến theo file (`src/routes`) |
| Tailwind CSS | 3.4 | Giao diện |
| Recharts | 2.15 | Biểu đồ tổng quan, báo cáo |
| Zustand | 4.5 | Quản lý state |
| Lucide React, Sonner | — | Icon, thông báo toast |

### Backend
| Công nghệ | Phiên bản | Mục đích |
|-----------|-----------|----------|
| Node.js | 18+ (Docker: 18, Render: 24) | Runtime |
| Express | 5.2 | REST API |
| Knex.js + mysql2 | 3.3 / 3.24 | Query builder, migration, seed (hỗ trợ SSL cho DB cloud) |
| jsonwebtoken, bcryptjs | 9.0 / 3.0 | Xác thực JWT, băm mật khẩu |
| axios, form-data | 1.20 / 4.0 | Gọi AI Service, Brevo API |
| cloudinary | 2.11 | Lưu ảnh biển số, ảnh bằng chứng, video camera |
| nodemailer | 6.10 | Gửi email qua SMTP (Gmail hoặc Brevo) |
| sharp | 0.33 | Xử lý ảnh |

### AI Service
| Công nghệ | Mục đích |
|-----------|----------|
| Python 3.11, FastAPI, Uvicorn | Web service |
| Ultralytics YOLO | `detect_plate.pt`: phát hiện vùng biển số · `read_characters.pt`: nhận dạng ký tự · `yolo11n.pt`: phát hiện xe trong video |
| ByteTrack (`bytetrack_traffic.yaml`) | Theo dõi từng xe qua các khung hình |
| OpenCV, NumPy | Đọc video, cắt ảnh |
| PyTorch (bản CPU) | Chạy model |

### Cơ sở dữ liệu & triển khai
MySQL 8.0 (local) / TiDB Cloud (tương thích MySQL, khi deploy), Docker Compose, Vercel, Render, ngrok.

---

## Cấu Trúc Dự Án

```
DoAnTotNghiep/
├── docker-compose.yml               # MySQL + Backend + AI Service
├── docs/                            # Tài liệu thiết kế (ERD, use case, activity, sequence, giao diện)
│   └── NguyenSyHuyHoang_DATN.docx   # Báo cáo đồ án (Phụ lục 2: kết quả kiểm thử tự động)
│
├── frontend/                        # React + TypeScript SPA
│   ├── vercel.json                  # Rewrite mọi đường dẫn về index.html khi deploy trên Vercel
│   ├── test/                        # format.test.ts — kiểm thử hàm định dạng (node:test)
│   └── src/
│       ├── components/              # AppShell, ui, ChangePasswordModal, PlateImageUpload,
│       │                            # LiveFeed, RedLightVideo, NotificationBell, DriverLicenseList
│       ├── lib/                     # api.ts, auth.tsx, types.ts, format.ts, cn.ts
│       └── routes/
│           ├── index.tsx            # Đăng nhập
│           ├── forgot_password.tsx  # Quên mật khẩu (chưa có API)
│           ├── admin/               # dashboard, users
│           ├── citizen/             # dashboard, profile, vehicles/, violations/, invoices/
│           └── officer/             # dashboard, scan, citizens, vehicles, violations/,
│                                    # violation_queues, invoices, cameras, reports
│
├── backend/                         # Node.js + Express REST API
│   ├── knexfile.js                  # Cấu hình DB (có SSL khi DB_SSL=true)
│   ├── .env.example
│   ├── test/                        # Kiểm thử node:test (npm test)
│   │   ├── helpers.js               # Tạo DB kiểm thử, chạy server thật, gọi API
│   │   ├── unit.test.js             # Kiểm thử đơn vị: mappers, helpers, middleware
│   │   └── auth / violations / management / admin / citizen .test.js  # Kiểm thử tích hợp API
│   └── src/
│       ├── server.js                # Entry point, khởi động vòng đồng bộ giám sát camera
│       ├── routes/                  # authRoutes, adminRoutes, citizenRoutes, officerRoutes
│       ├── controllers/             # auth, admin, citizen/, officer/, violation/
│       ├── middlewares/             # authMiddleware (JWT), roleMiddleware (phân quyền)
│       ├── services/
│       │   ├── plateRecognition.js  # Gọi AI nhận diện biển số
│       │   ├── cameraMonitoring.js  # Bật/tắt giám sát, lấy sự kiện từ AI, tạo vi phạm
│       │   ├── notifications.js     # Thông báo trong ứng dụng + email vi phạm
│       │   ├── mailer.js            # Gửi email: Brevo API / SMTP / Gmail
│       │   └── imageStorage.js      # Upload Cloudinary
│       ├── utils/                   # mappers, trustSystemCa
│       └── db/
│           ├── knex.js              # Khởi tạo kết nối Knex
│           ├── migrations/          # Tạo bảng + các migration bổ sung
│           └── seeds/               # Dữ liệu mẫu
│
└── ai-service/                      # Python FastAPI
    ├── Dockerfile                   # Python 3.11-slim, torch CPU, port 7860
    ├── requirements.txt             # Thư viện tối thiểu (dùng cho cả Docker và local)
    ├── main.py                      # API: health, detect-plate, monitors
    ├── camera_monitor.py            # Luồng giám sát từng camera (phát video lặp lại)
    ├── red_light.py                 # Phát hiện vượt đèn đỏ (YOLO + ByteTrack + đọc biển)
    ├── plate_utils.py               # Ghép ký tự thành chuỗi biển số
    ├── bytetrack_traffic.yaml       # Cấu hình tracker
    ├── tests/                       # pytest: test_plate_utils, test_red_light, test_api
    └── models/                      # detect_plate.pt, read_characters.pt, yolo11n.pt
```

---

## Cơ Sở Dữ Liệu

MySQL 8.0, toàn bộ schema quản lý bằng **Knex migrations**. Sơ đồ quan hệ: [`docs/LuocDoQuanHe.png`](docs/LuocDoQuanHe.png).

| Bảng | Nội dung chính |
|------|----------------|
| `users` | Tài khoản (`CITIZEN` / `OFFICER` / `ADMIN`), CCCD, email, SĐT, giới tính, địa chỉ, trạng thái, `must_change_password` |
| `driver_licenses` | Giấy phép lái xe: số GPLX, hạng, ngày cấp / hết hạn, nơi cấp, trạng thái (`ACTIVE` / `SUSPENDED` / `REVOKED` / `EXPIRED`) |
| `vehicles` | Phương tiện, biển số, chủ sở hữu, số khung / máy / bảo hiểm, ảnh biển số, `verification_status` (`PENDING` / `APPROVED` / `REJECTED` / `REVISION_REQUESTED`) |
| `vehicle_verification_history` | Lịch sử công dân xác nhận / phản hồi thông tin phương tiện |
| `fines` | Mức phạt theo loại vi phạm (`RED_LIGHT`, `WRONG_LANE`, `SPEEDING`, `ILLEGAL_PARKING`, `HELMET_LESS`, `WRONG_WAY`) |
| `cameras` | Camera giám sát: mã, vị trí, tọa độ, trạng thái, video, **vạch dừng** (`stop_line`), **cấu hình đèn** (`signal_config`), cờ `monitoring` |
| `camera_events` | Sự kiện AI ghi nhận từ camera: biển số, độ tin cậy, trạng thái đèn, loại xe, `track_id`, khung biển số |
| `camera_analysis_jobs` | Lịch sử các lần AI phân tích video camera (tiến độ, số vi phạm tạo, số bản trùng bỏ qua, lỗi) |
| `violations` | Vi phạm: nguồn (`AI` / `OFFICER`), biển số AI đọc và biển số đã hiệu chỉnh, ảnh bằng chứng, ảnh và khung biển số, trạng thái `AI_PENDING` → `OFFICER_VERIFIED` / `REJECTED` → `INVOICED` |
| `invoices` | Hóa đơn phạt: mã, số tiền, hạn nộp, trạng thái `UNPAID` / `PAID` / `OVERDUE` / `CANCELLED` |
| `notifications` | Thông báo (`EMAIL` / `SMS` / `APP_PUSH`), gắn với vi phạm, trạng thái đã đọc |
| `login_history` | Lịch sử đăng nhập: kết quả, lý do thất bại, IP, user agent |
| `audit_logs` | Nhật ký thao tác phục vụ truy vết |

---

## API Endpoints

Các endpoint cần xác thực gửi kèm header `Authorization: Bearer <JWT_TOKEN>`.

### Xác thực — `/api/auth`
| Method | Endpoint | Auth | Mô tả |
|--------|----------|:----:|-------|
| POST | `/login` | — | Đăng nhập (`username` là email, CCCD hoặc SĐT) |
| POST | `/logout` | JWT | Đăng xuất |
| GET | `/me` | JWT | Thông tin người dùng hiện tại |
| PATCH | `/change-password` | JWT | Đổi mật khẩu |

### Quản trị — `/api/admin` (role `ADMIN`)
| Method | Endpoint | Mô tả |
|--------|----------|-------|
| GET | `/stats` | Thống kê toàn hệ thống |
| GET | `/users` | Danh sách người dùng (lọc, tìm kiếm) |
| GET | `/users/:id/login-history` | Lịch sử đăng nhập của người dùng |
| PATCH | `/users/:id/status` | Khóa / mở khóa tài khoản |
| POST | `/officers` | Thêm tài khoản cán bộ công an |

### Công dân — `/api/citizen` (role `CITIZEN`)
| Method | Endpoint | Mô tả |
|--------|----------|-------|
| GET | `/dashboard` | Phương tiện, vi phạm, hóa đơn của công dân |
| GET | `/driver-licenses` | Giấy phép lái xe của công dân |
| GET | `/notifications` | Danh sách thông báo |
| POST | `/notifications/:id/read` | Đánh dấu một thông báo đã đọc |
| POST | `/notifications/read-all` | Đánh dấu tất cả đã đọc |
| POST | `/vehicles/:id/approve` | Xác nhận thông tin phương tiện |
| POST | `/vehicles/:id/request-revision` | Yêu cầu cán bộ chỉnh sửa thông tin |
| POST | `/vehicles/:id/reject` | Từ chối thông tin phương tiện |

### Cán bộ — `/api/officer` (role `OFFICER` hoặc `ADMIN`)
| Method | Endpoint | Mô tả |
|--------|----------|-------|
| GET | `/dashboard` | Thống kê vi phạm |
| GET | `/plates?plate=` | Tra cứu theo biển số |
| POST | `/scan-plate` | Nhận diện biển số từ ảnh (qua AI Service) |
| POST | `/plate-images` | Tải ảnh biển số / bằng chứng lên Cloudinary |
| PATCH | `/cameras/:id/video` | Cập nhật / gỡ video của camera |
| PATCH | `/cameras/:id/red-light-config` | Cấu hình vạch dừng và đèn tín hiệu |
| POST · DELETE · GET | `/cameras/:id/monitoring` | Bật / tắt / xem trạng thái giám sát AI |
| GET | `/cameras/:id/live-frame` | Khung hình trực tiếp (JPEG) đang được AI xử lý |
| GET · POST | `/citizens` | Danh sách / thêm công dân (gửi email tài khoản) |
| PATCH | `/citizens/:id` | Cập nhật công dân |
| GET | `/citizens/:id/login-history` | Lịch sử đăng nhập của công dân |
| GET · POST | `/citizens/:id/driver-licenses` | Danh sách / thêm giấy phép lái xe |
| PATCH · DELETE | `/driver-licenses/:id` | Cập nhật / xóa giấy phép lái xe |
| GET · POST | `/vehicles` | Danh sách / đăng ký phương tiện |
| PATCH | `/vehicles/:id` | Cập nhật phương tiện |
| POST | `/vehicles/:id/transfer` | Chuyển nhượng quyền sở hữu |
| GET | `/violations/queue` | Hàng đợi vi phạm do AI phát hiện |
| GET · POST | `/violations` | Danh sách (có lọc) / thêm vi phạm thủ công |
| GET | `/violations/:id` | Chi tiết vi phạm |
| POST | `/violations/:id/verify` | Xác minh vi phạm (gửi thông báo cho chủ xe) |
| POST | `/violations/:id/reject` | Từ chối vi phạm |
| PATCH | `/violations/:id/plate` | Chỉnh sửa biển số |
| POST | `/violations/:id/invoice` | Phát hành hóa đơn |
| POST | `/invoices/:id/cancel` | Hủy biên lai |

### AI Service — `http://localhost:8000`
| Method | Endpoint | Mô tả |
|--------|----------|-------|
| GET | `/health` | Kiểm tra trạng thái |
| POST | `/api/ai/detect-plate` | Nhận diện biển số (`multipart/form-data`, field `file`) |
| POST · DELETE · GET | `/api/ai/monitors/{camera_id}` | Bắt đầu / dừng / xem trạng thái giám sát một camera |
| GET | `/api/ai/monitors/{camera_id}/frame` | Khung hình mới nhất (JPEG) |
| GET | `/api/ai/monitors/{camera_id}/events` | Sự kiện vượt đèn đỏ mới phát hiện |

Ví dụ kết quả `/api/ai/detect-plate`:

```json
{
  "success": true,
  "detections": [
    {
      "bbox": { "x1": 120, "y1": 80, "x2": 320, "y2": 140 },
      "plate_detection_confidence": 0.9342,
      "plate_text": "51G-123.45",
      "ocr_confidence": 0.8761
    }
  ]
}
```

---

## Chạy Trên Máy (Local)

### Yêu cầu
- Docker Desktop 4.x+
- Node.js 20 LTS trở lên
- Python 3.11 (nếu chạy AI Service không dùng Docker)
- File model YOLO có sẵn trong `ai-service/models/`: `detect_plate.pt`, `read_characters.pt`, `yolo11n.pt`

### 1. Cấu hình môi trường

```powershell
Copy-Item backend/.env.example backend/.env
```

Điền thông tin Cloudinary, email và `JWT_SECRET` (xem [Biến Môi Trường](#biến-môi-trường)).

### 2. Cách A — Chạy toàn bộ bằng Docker Compose

```powershell
docker compose up -d --build
```

| Container | Vai trò | Cổng trên máy |
|-----------|---------|---------------|
| `DoAnTotNghiep-DB` | MySQL 8.0 | `3309` |
| `DoAnTotNghiep-Backend` | API (gọi AI qua `http://ai-service:7860` trong mạng Docker) | `5000` |
| `DoAnTotNghiep-AI` | AI Service | `8000` (→ `7860` trong container) |

Lần build đầu của AI Service mất khoảng 5–10 phút (cài PyTorch). MySQL khởi động chậm hơn backend vài giây, nên log backend có thể báo `ECONNREFUSED` lúc đầu rồi tự kết nối lại.

Tạo bảng và dữ liệu mẫu:

```powershell
docker exec DoAnTotNghiep-Backend npm run db:migrate
```
```powershell
docker exec DoAnTotNghiep-Backend npm run db:seed
```

Tắt toàn bộ:

```powershell
docker compose down
```

### 2. Cách B — Chạy backend và AI trực tiếp (để debug)

Chỉ chạy MySQL bằng Docker:

```powershell
docker compose up -d mysql-db
```

Backend (`backend/.env` mặc định trỏ tới `127.0.0.1:3309` và AI ở `http://localhost:8000`):

```powershell
cd backend
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

AI Service:

```powershell
cd ai-service
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

> `requirements.txt` cài **PyTorch bản CPU**. Muốn chạy bằng GPU NVIDIA thì cài thêm torch bản CUDA.
> Có thể kết hợp: `docker compose up -d mysql-db ai-service` rồi chạy backend bằng `npm run dev`. Không chạy container backend cùng lúc với `npm run dev` vì trùng cổng `5000`.

### 3. Chạy Frontend

```powershell
cd frontend
npm install
npm run dev
```

Mở `http://localhost:5173`. Vite tự proxy `/api` sang `http://localhost:5000`.

---

## Triển Khai (Deploy) Miễn Phí

```
Người dùng ──► Vercel (frontend) ──► Render (backend) ──► TiDB Cloud Starter (CSDL tương thích MySQL)
                                          │      └──────► Brevo (gửi email)
                                          └──► ngrok ──► máy cá nhân: AI Service
```

| Thành phần | Nền tảng | Ghi chú |
|------------|----------|---------|
| Frontend | **Vercel** (Hobby) | Root Directory `frontend`, biến `VITE_API_URL` = URL backend trên Render |
| Backend | **Render** (Free Web Service) | Root Directory `backend`, Language **Node**, Build `npm install`, Start `npm start`, Health Check `/health`. Ngủ sau 15 phút không có request, lần gọi đầu mất ~30–50 giây |
| CSDL | **TiDB Cloud Starter** | Free 5 GiB, bắt buộc SSL (`DB_SSL=true`), user có tiền tố dạng `xxxx.root` |
| Email | **Brevo** | Render free chặn cổng SMTP 25/465/587 → gửi qua Brevo API (`BREVO_API_KEY`) hoặc Brevo SMTP cổng 2525 |
| AI Service | **Máy cá nhân + ngrok** | Mở cổng 8000 ra internet bằng domain cố định miễn phí của ngrok, đặt `AI_SERVICE_URL` trên Render |

**Thứ tự triển khai**

1. **TiDB:** tạo cluster Starter (region Singapore) → **Connect** → lấy Host, Port `4000`, User, Password → trong SQL Editor chạy `CREATE DATABASE DoAnTotNghiep;`
2. **Tạo bảng + dữ liệu mẫu từ máy cá nhân** (trong `backend/`, dùng nháy đơn để PowerShell không hiểu nhầm ký tự `$` trong mật khẩu):
   ```powershell
   $env:DB_HOST='gateway01.ap-southeast-1.prod.aws.tidbcloud.com'; $env:DB_PORT='4000'; $env:DB_USER='<prefix>.root'; $env:DB_PASSWORD='<mat_khau>'; $env:DB_NAME='DoAnTotNghiep'; $env:DB_SSL='true'
   ```
   ```powershell
   npm run db:migrate
   ```
   ```powershell
   npm run db:seed
   ```
3. **Render:** tạo Web Service từ repo, nhánh `main`, điền biến môi trường (`NODE_ENV=production`, `DB_*`, `DB_SSL=true`, `JWT_SECRET`, `CLOUDINARY_*`, biến email). **Không** đặt `PORT`.
4. **Vercel:** import repo, Root Directory `frontend`, `VITE_API_URL=https://<ten>.onrender.com` (không có `/` cuối). Sửa biến này phải **Redeploy** mới có hiệu lực.
5. **Nối lại:** trên Render đặt `FRONTEND_URL=https://<ten>.vercel.app` (dùng cho link trong email).
6. **Email (Brevo):** xác minh địa chỉ người gửi (Senders), tạo API key với quyền *Transactional email = All* (hoặc SMTP key), đặt biến tương ứng trên Render.
7. **AI Service:** bật AI trên máy (`docker compose up -d ai-service` hoặc `uvicorn`), mở tunnel và giữ cửa sổ này mở:
   ```powershell
   ngrok http --domain=<domain>.ngrok-free.dev 8000
   ```
   Trên Render đặt `AI_SERVICE_URL=https://<domain>.ngrok-free.dev`. Khi máy hoặc ngrok tắt, các chức năng AI báo "Không kết nối được AI service", các chức năng khác vẫn chạy.

**Kiểm tra:** `https://<ten>.onrender.com/health` trả về `{"status":"OK"}` (mở đường dẫn gốc `/` sẽ nhận `Route not found`, là bình thường vì backend chỉ có API).

---

## Biến Môi Trường

### Backend — `backend/.env` (mẫu ở `backend/.env.example`)

Khi chạy bằng Docker Compose, `docker-compose.yml` ghi đè `PORT`, `DB_*`, `DB_SSL`, `AI_SERVICE_URL`. Khi deploy, khai báo trong tab **Environment** của Render.

| Biến | Mô tả |
|------|-------|
| `NODE_ENV`, `PORT` | Môi trường, cổng API (mặc định `5000`; Render tự cấp `PORT`) |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Kết nối CSDL (local: `127.0.0.1:3309`, `root/root`, `DoAnTotNghiep`) |
| `DB_SSL` | `true` khi dùng CSDL cloud bắt buộc SSL (TiDB Cloud) |
| `DB_SSL_CA` | (Tùy chọn) Nội dung chứng chỉ CA riêng của nhà cung cấp CSDL |
| `JWT_SECRET` | Khóa ký JWT — **dùng chuỗi ngẫu nhiên dài khi deploy** |
| `AI_SERVICE_URL` | Địa chỉ AI Service (local: `http://localhost:8000`, deploy: URL ngrok) |
| `FRONTEND_URL` | URL frontend, dùng để tạo link trong email (local: `http://localhost:5173`) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER` | Lưu trữ ảnh, video |
| `EMAIL_USER`, `EMAIL_PASS` | Gmail và App Password — gửi mail khi chạy local |
| `BREVO_API_KEY` | Gửi mail qua Brevo HTTP API (ưu tiên cao nhất) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Gửi mail qua SMTP khác, vd Brevo: `smtp-relay.brevo.com`, cổng `2525`, SMTP login, SMTP key |
| `EMAIL_FROM` | Địa chỉ người gửi (với Brevo phải là địa chỉ đã xác minh; để trống thì lấy `EMAIL_USER`) |

**Cách gửi email được chọn theo thứ tự:** có `BREVO_API_KEY` → Brevo API; không có thì có `SMTP_HOST` → SMTP đó; không có cả hai → Gmail (`EMAIL_USER` + `EMAIL_PASS`). Gửi mail thất bại không làm hỏng thao tác chính, lỗi được ghi vào log (`Lỗi gửi email...`).

### Frontend
| Biến | Mô tả |
|------|-------|
| `VITE_API_URL` | URL tuyệt đối của backend khi deploy (bỏ trống khi chạy local để dùng proxy của Vite). Được gắn lúc build |

> ⚠️ Không commit file `.env`, không đưa API key / mật khẩu vào code.

---

## Kiểm Thử

Bộ kiểm thử tự động gồm **137 ca trong 10 tệp**. Lần chạy ngày 30/11/2026: tất cả đều đạt, và `npm run build` của frontend cũng thành công. Kết quả chi tiết có trong **Phụ lục 2** của báo cáo [`docs/NguyenSyHuyHoang_DATN.docx`](docs/NguyenSyHuyHoang_DATN.docx).

| Thành phần | Tệp | Phạm vi | Số ca |
|------------|-----|---------|-------|
| Backend | `test/unit.test.js` | Mappers, xử lý lỗi trùng, chuẩn hoá biển số, middleware JWT / phân quyền | 19 |
| | `test/auth.test.js` | Health check, đăng nhập, lịch sử đăng nhập, đổi mật khẩu, đăng xuất, phân quyền | 16 |
| | `test/violations.test.js` | Danh sách / phân trang vi phạm, hàng đợi AI, xác minh / từ chối, sửa biển, ghi nhận thủ công, biên lai | 21 |
| | `test/management.test.js` | Cấp tài khoản công dân, đăng ký và sang tên phương tiện, GPLX | 16 |
| | `test/admin.test.js` | Thống kê, khoá / mở khoá tài khoản, thêm cán bộ | 12 |
| | `test/citizen.test.js` | Trang chủ công dân, thông báo vi phạm, GPLX, xác nhận phương tiện | 12 |
| AI Service | `tests/test_plate_utils.py` | Ghép ký tự thành biển số (NMS, biển 1 / 2 hàng, biển nghiêng) | 7 |
| | `tests/test_red_light.py` | Đèn giả lập / đèn thật, vạch dừng, gộp kết quả đọc biển | 21 |
| | `tests/test_api.py` | `/health`, `/api/ai/detect-plate`, API giám sát camera | 9 |
| Frontend | `test/format.test.ts` | Định dạng tiền VND, ngày giờ | 4 |

**Chạy kiểm thử:**

```powershell
# Backend — cần MySQL Docker (cổng 3309) đang chạy
docker start DoAnTotNghiep-DB
cd backend
npm test

# AI Service — cần pytest và httpx (không có trong requirements.txt)
cd ../ai-service
pip install pytest httpx
python -m pytest tests -v

# Frontend
cd ../frontend
npm test
npm run build
```

- Kiểm thử tích hợp của backend **xoá và tạo lại database riêng `DoAnTotNghiep_test`** (migrate + seed), rồi chạy `src/server.js` ở một cổng trống. Database phát triển và TiDB không bị ảnh hưởng. Có thể đổi kết nối bằng các biến `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER`, `TEST_DB_PASSWORD` và `TEST_DB_NAME`.
- Khi chạy kiểm thử, email bị tắt (không gửi thư tới các địa chỉ trong dữ liệu mẫu), Cloudinary dùng URL giả, và backend không gọi AI Service.
- Kiểm thử backend và frontend dùng `node:test` có sẵn (cần **Node.js 22 trở lên**), không cài thêm thư viện.
- Ca nhận diện biển số chỉ dùng ảnh tổng hợp để kiểm tra model phát hiện đúng **vùng biển**, không dùng để đánh giá độ chính xác đọc ký tự.

---

## Tài Khoản Mẫu

Sau khi chạy seed, mật khẩu mặc định của mọi tài khoản là **`123456`**. Có thể đăng nhập bằng email, CCCD hoặc số điện thoại.

| Vai trò | Họ tên | CCCD | Email |
|---------|--------|------|-------|
| Quản trị viên | Trần Quản Trị | `001090000001` | `admin@traffic.gov.vn` |
| Cán bộ công an | Nguyễn Văn Cảnh Sát | `001090123456` | `officer@traffic.gov.vn` |
| Công dân | Nguyễn Sỹ Huy Hoàng | `040204001821` | `michaelhoang2902@gmail.com` |
| Công dân | Huy Hoàng | `001095777666` | `michael290204@gmail.com` |
| Công dân | Michael Hoàng | `001095333222` | `nshhoang2902@gmail.com` |

Tài khoản công dân phải đổi mật khẩu ở lần đăng nhập đầu. Công dân do cán bộ tạo mới cũng có mật khẩu mặc định `123456` và nhận thông tin tài khoản qua email.

---

## Phân Quyền

| Chức năng | CITIZEN | OFFICER | ADMIN |
|-----------|:-------:|:-------:|:-----:|
| Đăng nhập, đổi mật khẩu | ✅ | ✅ | ✅ |
| Xem phương tiện, vi phạm, hóa đơn, GPLX, thông báo của bản thân | ✅ | — | — |
| Xác nhận / phản hồi thông tin phương tiện | ✅ | — | — |
| Quét, tra cứu biển số | ❌ | ✅ | ✅ |
| Quản lý công dân, GPLX, phương tiện | ❌ | ✅ | ✅ |
| Quản lý vi phạm, duyệt hàng đợi AI | ❌ | ✅ | ✅ |
| Phát hành, hủy hóa đơn | ❌ | ✅ | ✅ |
| Giám sát camera, xem báo cáo | ❌ | ✅ | ✅ |
| Thống kê hệ thống, quản lý người dùng, thêm cán bộ, khóa tài khoản | ❌ | ❌ | ✅ |

---

## Tài Liệu Thiết Kế

| Tài liệu | Đường dẫn |
|----------|-----------|
| Lược đồ quan hệ CSDL | [`docs/LuocDoQuanHe.png`](docs/LuocDoQuanHe.png) |
| Mô hình hoạt động tổng quát | [`docs/MoHinhHoatDongTongQuat.png`](docs/MoHinhHoatDongTongQuat.png) |
| ERD | [`docs/erd/`](docs/erd/) |
| Use case tổng quát | [`docs/usecase/UseCaseTongQuat.png`](docs/usecase/UseCaseTongQuat.png) |
| Use case phân rã | [`docs/usecase/phan_ra/`](docs/usecase/phan_ra/) |
| Sơ đồ hoạt động | [`docs/activity/`](docs/activity/) |
| Sơ đồ tuần tự | [`docs/sequence/`](docs/sequence/) |
| Thiết kế giao diện | [`docs/giaodien/`](docs/giaodien/) |
| Báo cáo đồ án (Phụ lục 2: kết quả kiểm thử) | [`docs/NguyenSyHuyHoang_DATN.docx`](docs/NguyenSyHuyHoang_DATN.docx) |

---

## Ghi Chú Phát Triển

- **Lệnh database** (trong `backend/`):
  - `npm run db:migrate` — tạo / cập nhật bảng
  - `npm run db:seed` — **xóa dữ liệu** các bảng chính rồi nạp lại dữ liệu mẫu (giữ nguyên cấu trúc bảng; không xóa `camera_analysis_jobs` và file trên Cloudinary)
  - `npm run db:reset` — rollback toàn bộ → migrate → seed (dùng khi cấu trúc bảng hỏng hoặc sửa migration cũ)
  - Lệnh chạy vào CSDL nào là do biến môi trường của cửa sổ terminal: không đặt gì thì theo `backend/.env` (local); đặt `$env:DB_*` trỏ tới TiDB thì chạy trên CSDL đang deploy
- **Migration:** bảng gốc đặt tiền tố `001_` … `009_`; thay đổi bổ sung đặt tiền tố ngày `YYYYMMDD_` để đảm bảo thứ tự chạy
- **Không đổi tên** `backend/knexfile.js` và `backend/src/db/knex.js`: toàn bộ code `require` theo đúng tên này
- **Cổng MySQL** expose ra `3309` để tránh trùng MySQL cài sẵn (`3306`)
- **Model AI** (`.pt`, mỗi file < 50 MB) được commit thẳng lên GitHub, không dùng Git LFS; kết quả training (`ai-service/*.zip`) không commit
- **AI Service chỉ chạy 1 worker:** trạng thái giám sát camera được giữ trong bộ nhớ của tiến trình
- **TanStack Router:** `src/routeTree.gen.ts` được sinh tự động khi chạy `npm run dev` / `npm run build`
- **Build frontend** chạy `tsc` trước `vite build`: lỗi TypeScript sẽ làm build (và deploy Vercel) thất bại
- **Kiểm thử:** chạy `npm test` trong `backend/` sau mỗi lần sửa API; thêm ca mới vào `backend/test/` (dùng `setupIntegration()` trong `helpers.js` để có DB sạch và server riêng)
