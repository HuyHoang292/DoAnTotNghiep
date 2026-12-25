# Hệ Thống Quản Lý Và Xử Lý Vi Phạm Giao Thông

Ứng dụng web hỗ trợ lực lượng cảnh sát giao thông **phát hiện, xác minh và xử phạt vi phạm** dựa trên camera giám sát kết hợp **AI (YOLO)**: nhận diện biển số từ ảnh và **tự phát hiện xe vượt đèn đỏ từ video camera**. Công dân có thể **tra cứu vi phạm, hóa đơn, giấy phép lái xe, nhận thông báo**, xác nhận thông tin phương tiện và **nộp phạt bằng chuyển khoản VietQR** (hệ thống **tự đối soát qua webhook SePay**). Người dân không cần tài khoản vẫn **tra cứu phạt nguội theo biển số** ngay trên trang chủ.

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
- [Tài Khoản Mẫu](#tài-khoản-mẫu)
- [Phân Quyền](#phân-quyền)
- [Tài Liệu Thiết Kế](#tài-liệu-thiết-kế)
- [Ghi Chú Phát Triển](#ghi-chú-phát-triển)

---

## Chức Năng

### Khách (không cần tài khoản)
- **Trang chủ tra cứu phạt nguội:** nhập biển số, xem các vi phạm đã được xác minh (thời gian, địa điểm, mức phạt, trạng thái nộp phạt); không có vi phạm thì hiện lời chúc mừng
- Nút **Đăng nhập** ở góc trên bên phải

### Chung (mọi người dùng)
- Đăng nhập bằng **email, số CCCD hoặc số điện thoại**; đăng xuất
- Bắt buộc **đổi mật khẩu ở lần đăng nhập đầu tiên** (tài khoản do cán bộ / quản trị viên cấp)
- **Quên mật khẩu:** nhận mã OTP qua email, xác thực mã rồi đặt mật khẩu mới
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
| Hóa đơn | Danh sách biên lai, phát hành hóa đơn từ vi phạm đã xác minh, hủy biên lai (kèm lý do), **xác nhận nộp trực tiếp tại cơ quan** (nhập mã giao dịch), xuất biên lai PDF |
| Camera | Danh sách camera, gắn video, **cấu hình vạch dừng, đèn tín hiệu và hướng đi khi đèn đỏ** (vùng lối ra, biển báo / đèn mũi tên cho phép rẽ phải), **bật / tắt giám sát AI**, xem **khung hình trực tiếp** có vẽ khung xe và biển số |
| Báo cáo | **Chọn kỳ thống kê** (các mốc có sẵn hoặc khoảng ngày tự chọn): diễn biến vi phạm và thu phạt, cơ cấu loại vi phạm, địa điểm nhiều vi phạm; **xuất báo cáo PDF** |

**Giám sát camera bằng AI (vượt đèn đỏ):** khi bật giám sát, AI Service phát video của camera theo vòng lặp, dùng YOLO (`yolo11n.pt`) + ByteTrack theo dõi từng xe, xác định trạng thái đèn và phát hiện xe **vượt vạch dừng khi đèn đỏ** (đèn vàng cũng được tính như đèn đỏ). Biển số được đọc từ nhiều khung hình lúc xe còn gần camera. Backend định kỳ lấy sự kiện mới, lưu vào `camera_events` và tạo vi phạm `AI_PENDING` (gộp sự kiện trùng của cùng một xe) để cán bộ duyệt.

**Rẽ phải khi đèn đỏ:** cán bộ khoanh **vùng lối ra** (rẽ phải, đi thẳng, rẽ trái) trên video và chọn nguồn cho phép rẽ phải: **biển báo** (luôn được rẽ) hoặc **đèn mũi tên** (chỉ khi mũi tên sáng xanh). Xe qua vạch lúc đèn đỏ được theo dõi tiếp để biết hướng đi:
- Đi đúng hướng được phép → không vi phạm
- Đi hướng khác → vi phạm, ghi kèm hướng đi
- Không tới vùng lối ra nào trong thời gian chờ → vi phạm với hướng "chưa rõ"; nếu lúc đó có hướng được phép thì bắt buộc cán bộ duyệt

Camera không khoanh vùng lối ra thì mọi xe qua vạch lúc đèn đỏ đều là vi phạm.

**Tự động duyệt:** biển số có độ tin cậy từ 70% (`AUTO_VERIFY_MIN_CONFIDENCE`) và khớp phương tiện đã đăng ký thì vi phạm được xác minh ngay và báo cho chủ xe. Không tự duyệt khi loại xe AI thấy khác loại đã đăng ký (ô tô / xe máy), khi hướng đi cần kiểm tra lại, hoặc khi xe vừa bị ghi vi phạm ở cùng camera trong vòng 60 giây.

**Mức phạt theo loại xe:** cùng một lỗi nhưng ô tô và xe máy có mức phạt khác nhau (vd vượt đèn đỏ: ô tô 18–20 triệu, xe máy 4–6 triệu). Loại xe lấy theo đăng ký; chưa xác định được xe thì lấy theo loại xe AI nhận ra.

### Công dân (`CITIZEN`)
| Màn hình | Chức năng |
|----------|-----------|
| Trang chủ | Tổng quan phương tiện, vi phạm và hóa đơn của bản thân |
| Hồ sơ cá nhân | Thông tin cá nhân, **giấy phép lái xe**, đổi mật khẩu |
| Thông báo | **Chuông thông báo** trong ứng dụng khi có vi phạm mới được xác minh; đánh dấu đã đọc |
| Phương tiện | Xem phương tiện đứng tên; **xác nhận**, **yêu cầu chỉnh sửa** hoặc **từ chối** thông tin do cán bộ đăng ký |
| Vi phạm | Tra cứu vi phạm, lọc theo xe / loại / trạng thái / thời gian, xem chi tiết (mức phạt theo loại xe, căn cứ xử phạt) và hóa đơn liên quan |
| Hóa đơn | Danh sách hóa đơn theo trạng thái (chưa nộp, quá hạn, đã nộp), xem chi tiết, **nộp phạt bằng mã VietQR**, xuất hóa đơn PDF |

Khi vi phạm được xác minh, công dân nhận **thông báo trong ứng dụng** và **email** (nếu có email).

Công dân và cán bộ đều **xuất được hoá đơn / biên lai ra file PDF** (số tiền ghi cả bằng chữ).

**Nộp phạt bằng chuyển khoản (VietQR + SePay):**
1. Công dân mở hóa đơn chưa nộp → backend tạo **mã VietQR động** (chuẩn NAPAS/EMVCo, tạo ngay trên server) chứa số tài khoản nhận, số tiền và nội dung chuẩn `CSGT <mã biên lai> <lỗi> <tên>`.
2. Công dân quét mã bằng app ngân hàng và chuyển khoản.
3. SePay theo dõi tài khoản nhận tiền, gọi webhook `POST /api/webhooks/sepay`. Giao dịch **khớp cả mã biên lai và số tiền** → hóa đơn tự chuyển `PAID`, công dân nhận thông báo + email. Không cần gửi ảnh bill, không cần cán bộ duyệt.
4. Trang hóa đơn hỏi trạng thái vài giây một lần nên công dân thấy kết quả ngay sau khi chuyển.
5. Giao dịch thiếu mã, sai số tiền hoặc chuyển vào hóa đơn đã nộp / đã hủy được lưu lại để cán bộ **gán tay** hoặc **đóng** (`/api/officer/bank-transactions`). Nộp tiền mặt tại cơ quan thì cán bộ xác nhận trực tiếp trên hóa đơn.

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
                            └──────────────┘  │ • Gmail API (gửi mail)          │
                                              │ • SePay ──webhook──▶ backend    │
                                              │   (báo giao dịch chuyển khoản)  │
                                              └─────────────────────────────────┘
```

**Luồng xử lý vi phạm**

1. Vi phạm được ghi nhận từ 3 nguồn:
   - **Giám sát camera:** AI phát hiện xe vượt đèn đỏ từ video → backend tạo vi phạm `AI_PENDING`
   - **Ảnh:** cán bộ tải ảnh lên → AI nhận diện biển số (YOLO phát hiện vùng biển số, sau đó đọc từng ký tự)
   - **Thủ công:** cán bộ lập vi phạm (`source = OFFICER`)
2. Vi phạm do AI ghi nhận nằm trong **hàng đợi AI** (trừ trường hợp đủ điều kiện **tự động duyệt**); cán bộ kiểm tra, sửa biển số nếu cần → **xác minh** (`OFFICER_VERIFIED`) hoặc **từ chối** (`REJECTED`)
3. Khi xác minh, chủ phương tiện nhận **thông báo trong ứng dụng + email**
4. Phát hành hóa đơn → vi phạm chuyển sang `INVOICED`, hóa đơn ở trạng thái `UNPAID` (quá hạn nộp → `OVERDUE`)
5. Công dân đăng nhập để tra cứu vi phạm và hóa đơn của mình; người không có tài khoản tra cứu phạt nguội theo biển số ở trang chủ
6. Công dân nộp phạt bằng VietQR → SePay báo giao dịch → hóa đơn tự chuyển `PAID` (hoặc cán bộ xác nhận khi nộp trực tiếp)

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
| pdfmake | 0.2 | Xuất báo cáo thống kê và hóa đơn ra PDF ngay trên trình duyệt |
| Zustand | 4.5 | Quản lý state |
| Lucide React, Sonner | — | Icon, thông báo toast |

### Backend
| Công nghệ | Phiên bản | Mục đích |
|-----------|-----------|----------|
| Node.js | 18+ (Docker: 18, Render: 24) | Runtime |
| Express | 5.2 | REST API |
| Knex.js + mysql2 | 3.3 / 3.24 | Query builder, migration, seed (hỗ trợ SSL cho DB cloud) |
| jsonwebtoken, bcryptjs | 9.0 / 3.0 | Xác thực JWT, băm mật khẩu |
| axios, form-data | 1.20 / 4.0 | Gọi AI Service, Gmail API |
| cloudinary | 2.11 | Lưu ảnh biển số, ảnh bằng chứng, video camera |
| nodemailer | 6.10 | Dựng nội dung email; gửi qua SMTP khi chạy local |
| sharp | 0.33 | Xử lý ảnh |
| qrcode | 1.5 | Vẽ ảnh mã VietQR nộp phạt |

### AI Service
| Công nghệ | Mục đích |
|-----------|----------|
| Python 3.11, FastAPI, Uvicorn | Web service |
| Ultralytics YOLO | `detect_plate.pt`: phát hiện vùng biển số · `read_characters.pt`: nhận dạng ký tự · `yolo11n.pt`: phát hiện xe trong video |
| ByteTrack (`bytetrack_traffic.yaml`) | Theo dõi từng xe qua các khung hình |
| OpenCV, NumPy | Đọc video, cắt ảnh |
| ONNX Runtime | Chạy các model của phần giám sát camera nhanh hơn trên CPU (bản ONNX tự tạo từ file `.pt` ở lần chạy đầu) |
| PyTorch (bản CPU) | Chạy model quét biển số từ ảnh, tạo bản ONNX |

### Cơ sở dữ liệu & triển khai
MySQL 8.0 (local) / TiDB Cloud (tương thích MySQL, khi deploy), Docker Compose, Vercel, Render, ngrok.

---

## Cấu Trúc Dự Án

```
DoAnTotNghiep/
├── docker-compose.yml               # MySQL + Backend + AI Service
├── docs/                            # Tài liệu thiết kế (ERD, use case, activity, sequence, giao diện,
│   │                                # quy trình huấn luyện model)
│   ├── NguyenSyHuyHoang_2251220179.docx  # Báo cáo đồ án (Word)
│   └── NguyenSyHuyHoang_2251220179.pdf   # Báo cáo đồ án (PDF)
│
├── frontend/                        # React + TypeScript SPA
│   ├── vercel.json                  # Rewrite mọi đường dẫn về index.html khi deploy trên Vercel
│   └── src/
│       ├── components/              # AppShell, ui, ChangePasswordModal, PlateImageUpload,
│       │                            # LiveFeed, RedLightVideo, NotificationBell, DriverLicenseList,
│       │                            # VietQrPayment, ExportInvoiceButton, PeriodFilter
│       ├── lib/                     # api.ts, auth.tsx, types.ts, format.ts, cn.ts,
│       │                            # pdfReport.ts (báo cáo), pdfInvoice.ts (hoá đơn PDF)
│       └── routes/
│           ├── index.tsx            # Trang chủ: tra cứu phạt nguội theo biển số
│           ├── login.tsx            # Đăng nhập
│           ├── forgot_password.tsx  # Quên mật khẩu bằng mã OTP qua email
│           ├── admin/               # dashboard, users
│           ├── citizen/             # dashboard, profile, vehicles/, violations/, invoices/
│           └── officer/             # dashboard, scan, citizens, vehicles, violations/,
│                                    # violation_queues, invoices, cameras, reports
│
├── backend/                         # Node.js + Express REST API
│   ├── knexfile.js                  # Cấu hình DB (có SSL khi DB_SSL=true)
│   ├── .env.example
│   └── src/
│       ├── server.js                # Entry point, khởi động vòng đồng bộ giám sát camera
│       ├── routes/                  # authRoutes, adminRoutes, citizenRoutes, officerRoutes,
│       │                            # publicRoutes (tra cứu không cần đăng nhập),
│       │                            # webhookRoutes (nhận webhook SePay)
│       ├── controllers/             # auth, passwordReset (quên mật khẩu), public, admin/,
│       │                            # citizen/, officer/, violation/, paymentReport (VietQR,
│       │                            # xác nhận nộp), bankTransaction (giao dịch SePay)
│       ├── middlewares/             # authMiddleware (JWT), roleMiddleware (phân quyền)
│       ├── services/
│       │   ├── plateRecognition.js  # Gọi AI nhận diện biển số
│       │   ├── cameraMonitoring.js  # Bật/tắt giám sát, lấy sự kiện từ AI, tạo vi phạm
│       │   ├── notifications.js     # Thông báo trong ứng dụng + email vi phạm / hóa đơn
│       │   ├── accountEmail.js      # Email cấp tài khoản, mã OTP quên mật khẩu
│       │   ├── mailer.js            # Gửi email: Gmail API / SMTP
│       │   ├── imageStorage.js      # Upload Cloudinary
│       │   ├── vietqr.js            # Tạo chuỗi + ảnh mã VietQR (CRC16, không gọi dịch vụ ngoài)
│       │   ├── sepayWebhook.js      # Xác thực webhook SePay, đối chiếu giao dịch với hóa đơn
│       │   └── invoicePayment.js    # Xác nhận hóa đơn đã nộp (dùng chung cho webhook / cán bộ)
│       ├── utils/                   # mappers, trustSystemCa
│       └── db/
│           ├── knex.js              # Khởi tạo kết nối Knex
│           ├── fineRates.js         # Lấy mức phạt theo loại xe (dùng chung cho các truy vấn)
│           ├── migrations/          # Tạo bảng + các migration bổ sung
│           └── seeds/               # 001_seed_data (dữ liệu mẫu)
│
└── ai-service/                      # Python FastAPI
    ├── Dockerfile                   # Python 3.11-slim, torch CPU, port 7860
    ├── requirements.txt             # Thư viện tối thiểu (dùng cho cả Docker và local)
    ├── main.py                      # API: health, detect-plate, monitors
    ├── camera_monitor.py            # Luồng giám sát từng camera (phát video lặp lại)
    ├── red_light.py                 # Phát hiện vượt đèn đỏ, xác định hướng đi (YOLO + ByteTrack + đọc biển)
    ├── plate_utils.py               # Ghép ký tự thành chuỗi biển số
    ├── bytetrack_traffic.yaml       # Cấu hình tracker
    ├── models/                      # detect_plate.pt, read_characters.pt, yolo11n.pt
    └── KetQuaTrain/KyTu/            # Kết quả huấn luyện model đọc ký tự (args, results.csv,
                                     # đường cong P/R/F1, confusion matrix, weights)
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
| `fines` | Danh mục loại vi phạm và mức phạt chung, dùng khi loại xe chưa có mức riêng (`RED_LIGHT`, `WRONG_LANE`, `SPEEDING`, `ILLEGAL_PARKING`, `HELMET_LESS`, `WRONG_WAY`) |
| `fine_rates` | Mức phạt riêng theo loại vi phạm và loại xe (`CAR` / `MOTORBIKE` / `TRUCK` / `BUS` / `OTHER`): thấp nhất, cao nhất, mặc định, căn cứ pháp lý |
| `cameras` | Camera giám sát: mã, vị trí, tọa độ, trạng thái, video, **vạch dừng** (`stop_line`), **cấu hình đèn** (`signal_config`), **hướng đi khi đèn đỏ** (`turn_config`), cờ `monitoring` |
| `camera_events` | Sự kiện AI ghi nhận từ camera: biển số, độ tin cậy, trạng thái đèn, loại xe, hướng đi (`movement`), cờ cần cán bộ duyệt (`needs_review`), `track_id`, khung biển số |
| `camera_analysis_jobs` | Lịch sử các lần AI phân tích video camera (tiến độ, số vi phạm tạo, số bản trùng bỏ qua, lỗi) |
| `violations` | Vi phạm: nguồn (`AI` / `OFFICER`), biển số AI đọc và biển số đã hiệu chỉnh, ảnh bằng chứng, ảnh và khung biển số, loại xe AI nhận ra (`detected_vehicle_type`), hướng đi (`movement`), trạng thái `AI_PENDING` → `OFFICER_VERIFIED` / `REJECTED` → `INVOICED` |
| `invoices` | Hóa đơn phạt: mã, số tiền, hạn nộp, mã giao dịch ngân hàng, trạng thái `UNPAID` / `PAID` / `OVERDUE` / `CANCELLED` |
| `bank_transactions` | Giao dịch SePay báo về (lưu nguyên gốc, chống trùng theo mã SePay) và kết quả đối chiếu: `MATCHED` / `MANUAL_MATCHED` / `UNMATCHED` / `AMOUNT_MISMATCH` / `INVOICE_NOT_PAYABLE` / `IGNORED` / `DISMISSED` |
| `payment_reports` | Báo nộp kèm ảnh bill của luồng cũ (trước khi có SePay), giữ lại để tương thích dữ liệu |
| `password_resets` | Yêu cầu quên mật khẩu: bản băm mã OTP (hết hạn 10 phút, tối đa 5 lần nhập sai), bản băm reset token dùng một lần |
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
| POST | `/forgot-password` | — | Gửi mã OTP đặt lại mật khẩu tới email |
| POST | `/verify-otp` | — | Xác thực mã OTP, trả `resetToken` |
| POST | `/reset-password` | — | Đặt mật khẩu mới bằng `resetToken` |

### Công khai — `/api/public`
| Method | Endpoint | Auth | Mô tả |
|--------|----------|:----:|-------|
| GET | `/violations/lookup?plate=` | — | Tra cứu phạt nguội theo biển số (chỉ vi phạm đã xác minh, không trả thông tin chủ xe, tối đa 30 lượt/phút mỗi IP) |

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
| GET | `/invoices/:id/vietqr` | Mã VietQR để nộp phạt hóa đơn (ảnh QR, số tài khoản, số tiền, nội dung chuyển khoản) |
| GET | `/invoices/:id/payment-status` | Trạng thái nộp phạt của hóa đơn (trang hóa đơn hỏi định kỳ) |

### Cán bộ — `/api/officer` (role `OFFICER` hoặc `ADMIN`)
| Method | Endpoint | Mô tả |
|--------|----------|-------|
| GET | `/dashboard` | Thống kê vi phạm |
| GET | `/plates?plate=` | Tra cứu theo biển số |
| POST | `/scan-plate` | Nhận diện biển số từ ảnh (qua AI Service) |
| POST | `/plate-images` | Tải ảnh biển số / bằng chứng lên Cloudinary |
| PATCH | `/cameras/:id/video` | Cập nhật / gỡ video của camera |
| PATCH | `/cameras/:id/red-light-config` | Cấu hình vạch dừng, đèn tín hiệu và hướng đi khi đèn đỏ (`turnConfig`) |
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
| POST | `/invoices/:id/confirm-payment` | Xác nhận đã nộp phạt (nộp trực tiếp, kèm mã giao dịch) |
| GET | `/bank-transactions` | Giao dịch SePay chưa khớp / cần xử lý |
| POST | `/bank-transactions/:id/assign` | Gán giao dịch vào một hóa đơn → hóa đơn `PAID` |
| POST | `/bank-transactions/:id/dismiss` | Đóng giao dịch (vd đã hoàn tiền ngoài hệ thống) |

### Webhook — `/api/webhooks`
| Method | Endpoint | Auth | Mô tả |
|--------|----------|:----:|-------|
| POST | `/sepay` | `Authorization: Apikey <SEPAY_WEBHOOK_KEY>` | SePay báo biến động số dư; tự đối chiếu với hóa đơn theo mã biên lai và số tiền |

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

> Build AI Service báo `CERTIFICATE_VERIFY_FAILED` là do phần mềm diệt virus quét HTTPS (vd Avast). Thêm ngoại lệ cho `https://pypi.org/*`, `https://files.pythonhosted.org/*`, `https://download.pytorch.org/*`, `https://download-r2.pytorch.org/*` rồi build lại.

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
                                          │      └──────► Gmail API (gửi email)
                                          └──► ngrok ──► máy cá nhân: AI Service
```

| Thành phần | Nền tảng | Ghi chú |
|------------|----------|---------|
| Frontend | **Vercel** (Hobby) | Root Directory `frontend`, biến `VITE_API_URL` = URL backend trên Render |
| Backend | **Render** (Free Web Service) | Root Directory `backend`, Language **Node**, Build `npm install`, Start `npm start`, Health Check `/health`. Ngủ sau 15 phút không có request, lần gọi đầu mất ~30–50 giây |
| CSDL | **TiDB Cloud Starter** | Free 5 GiB, bắt buộc SSL (`DB_SSL=true`), user có tiền tố dạng `xxxx.root` |
| Email | **Gmail API** | Render free chặn cổng SMTP 25/465/587 → gửi qua Gmail API (HTTPS, OAuth 2.0) bằng `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` |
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
6. **Email (Gmail API):** Google Cloud Console → bật Gmail API → tạo OAuth client, để OAuth consent screen ở *In production* (Testing thì refresh token hết hạn sau 7 ngày) → dùng OAuth Playground cấp scope `https://www.googleapis.com/auth/gmail.send` để lấy refresh token → đặt `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `EMAIL_FROM` trên Render.
7. **AI Service:** bật AI trên máy (`docker compose up -d ai-service` hoặc `uvicorn`), mở tunnel và giữ cửa sổ này mở:
   ```powershell
   ngrok http --domain=<domain>.ngrok-free.dev 8000
   ```
   Trên Render đặt `AI_SERVICE_URL=https://<domain>.ngrok-free.dev`. Khi máy hoặc ngrok tắt, các chức năng AI báo "Không kết nối được AI service", các chức năng khác vẫn chạy.
8. **Nộp phạt (VietQR + SePay):** trên Render đặt `VIETQR_BANK_BIN`, `VIETQR_ACCOUNT_NO`, `VIETQR_ACCOUNT_NAME`. Trên [my.sepay.vn](https://my.sepay.vn) liên kết tài khoản nhận tiền phạt → tạo webhook trỏ tới `https://<ten>.onrender.com/api/webhooks/sepay`, kiểu chứng thực **API Key** → đặt cùng giá trị đó vào `SEPAY_WEBHOOK_KEY` trên Render. Để trống `SEPAY_WEBHOOK_KEY` thì webhook bị tắt, cán bộ xác nhận nộp phạt thủ công.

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
| `AUTO_VERIFY_MIN_CONFIDENCE` | (Tùy chọn) Độ tin cậy đọc biển tối thiểu để tự động duyệt vi phạm, từ 0 đến 1 (mặc định `0.7`) |
| `FRONTEND_URL` | URL frontend, dùng để tạo link trong email (local: `http://localhost:5173`) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER` | Lưu trữ ảnh, video |
| `EMAIL_USER`, `EMAIL_PASS` | Gmail và App Password — gửi mail khi chạy local |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` | Gửi mail qua Gmail API (ưu tiên cao nhất, dùng khi deploy) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | (Tùy chọn) Gửi mail qua một máy chủ SMTP khác khi chạy local |
| `EMAIL_FROM` | Địa chỉ người gửi, là chính tài khoản Gmail đã cấp quyền (để trống thì lấy `EMAIL_USER`) |
| `VIETQR_BANK_BIN` | Mã BIN 6 số của ngân hàng nhận tiền phạt (vd `970436` Vietcombank, `970418` BIDV, `970422` MB) |
| `VIETQR_ACCOUNT_NO`, `VIETQR_ACCOUNT_NAME` | Số tài khoản và tên chủ tài khoản (in hoa không dấu) in trong mã QR |
| `VIETQR_BANK_NAME` | (Tùy chọn) Tên ngân hàng hiển thị; để trống thì tra theo mã BIN |
| `SEPAY_WEBHOOK_KEY` | API key khai báo khi tạo webhook trên SePay; để trống = tắt webhook |
| `SEPAY_ACCOUNT_NO` | (Tùy chọn) Số tài khoản SePay theo dõi; để trống thì dùng `VIETQR_ACCOUNT_NO` |

**Cách gửi email được chọn theo thứ tự:** có đủ ba biến `GMAIL_*` → Gmail API; không có thì có `SMTP_HOST` → SMTP đó; không có cả hai → Gmail SMTP (`EMAIL_USER` + `EMAIL_PASS`). Gửi mail thất bại không làm hỏng thao tác chính, lỗi được ghi vào log (`Lỗi gửi email...`).

### AI Service (tùy chọn)
| Biến | Mô tả |
|------|-------|
| `VEHICLE_ORT_THREADS` | Số luồng CPU cho model phát hiện xe (mặc định `6`) |
| `PLATE_ORT_THREADS` | Số luồng CPU cho model đọc biển số (mặc định `4`) |

### Frontend
| Biến | Mô tả |
|------|-------|
| `VITE_API_URL` | URL tuyệt đối của backend khi deploy (bỏ trống khi chạy local để dùng proxy của Vite). Được gắn lúc build |

> ⚠️ Không commit file `.env`, không đưa API key / mật khẩu vào code.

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

Dữ liệu mẫu còn có thêm 2 cán bộ (`tuan.le@traffic.gov.vn`, `ha.pham@traffic.gov.vn`) và nhiều công dân, phương tiện, vi phạm, hóa đơn khác để xem thống kê.

Tài khoản có cờ `must_change_password` phải đổi mật khẩu ở lần đăng nhập đầu. Công dân do cán bộ tạo mới cũng có mật khẩu mặc định `123456` và nhận thông tin tài khoản qua email.

---

## Phân Quyền

| Chức năng | Khách | CITIZEN | OFFICER | ADMIN |
|-----------|:-----:|:-------:|:-------:|:-----:|
| Tra cứu phạt nguội theo biển số (trang chủ) | ✅ | ✅ | ✅ | ✅ |
| Quên mật khẩu (OTP qua email) | ✅ | ✅ | ✅ | ✅ |
| Đăng nhập, đổi mật khẩu | — | ✅ | ✅ | ✅ |
| Xem phương tiện, vi phạm, hóa đơn, GPLX, thông báo của bản thân | ❌ | ✅ | — | — |
| Xác nhận / phản hồi thông tin phương tiện | ❌ | ✅ | — | — |
| Nộp phạt bằng VietQR | ❌ | ✅ | — | — |
| Quét, tra cứu biển số | ❌ | ❌ | ✅ | ✅ |
| Quản lý công dân, GPLX, phương tiện | ❌ | ❌ | ✅ | ✅ |
| Quản lý vi phạm, duyệt hàng đợi AI | ❌ | ❌ | ✅ | ✅ |
| Phát hành, hủy hóa đơn, xác nhận nộp phạt, xử lý giao dịch chưa khớp | ❌ | ❌ | ✅ | ✅ |
| Giám sát camera, xem báo cáo | ❌ | ❌ | ✅ | ✅ |
| Thống kê hệ thống, quản lý người dùng, thêm cán bộ, khóa tài khoản | ❌ | ❌ | ❌ | ✅ |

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
| Thiết kế giao diện | [`docs/giaodien/`](docs/giaodien/) (màn hình mới: tra cứu phạt nguội, quên mật khẩu, hóa đơn VietQR ở [`docs/giaodien/moi/`](docs/giaodien/moi/)) |
| Quy trình xây dựng model AI (thu thập, gán nhãn, huấn luyện, kết quả) | [`docs/thuattoan/`](docs/thuattoan/) |
| Báo cáo đồ án | [`docs/NguyenSyHuyHoang_2251220179.docx`](docs/NguyenSyHuyHoang_2251220179.docx) · [`.pdf`](docs/NguyenSyHuyHoang_2251220179.pdf) |

---

## Ghi Chú Phát Triển

- **Lệnh database** (trong `backend/`):
  - `npm run db:migrate` — tạo / cập nhật bảng, không xóa dữ liệu đang có. Trên CSDL đã có dữ liệu, migration chỉ thêm mức phạt theo loại xe cho lỗi vượt đèn đỏ; mức của các lỗi còn lại nằm trong seed
  - `npm run db:seed` — **xóa dữ liệu** các bảng chính rồi nạp lại dữ liệu mẫu, kể cả `bank_transactions` và `password_resets` (giữ nguyên cấu trúc bảng; không xóa `camera_analysis_jobs` và file trên Cloudinary). Thêm bảng mới thì bổ sung tên bảng vào danh sách xóa trong `001_seed_data.js`
  - `npm run db:reset` — rollback toàn bộ → migrate → seed (dùng khi cấu trúc bảng hỏng hoặc sửa migration cũ)
  - Lệnh chạy vào CSDL nào là do biến môi trường của cửa sổ terminal: không đặt gì thì theo `backend/.env` (local); đặt `$env:DB_*` trỏ tới TiDB thì chạy trên CSDL đang deploy
- **Migration:** bảng gốc đặt tiền tố `001_` … `009_`; thay đổi bổ sung đặt tiền tố ngày `YYYYMMDD_` để đảm bảo thứ tự chạy
- **Không đổi tên** `backend/knexfile.js` và `backend/src/db/knex.js`: toàn bộ code `require` theo đúng tên này
- **Cổng MySQL** expose ra `3309` để tránh trùng MySQL cài sẵn (`3306`)
- **Model AI** (`.pt`, mỗi file < 50 MB) được commit thẳng lên GitHub, không dùng Git LFS; kết quả training (`ai-service/*.zip`) không commit
- **AI Service chỉ chạy 1 worker:** trạng thái giám sát camera được giữ trong bộ nhớ của tiến trình. Lần bật giám sát đầu tiên sau khi tạo container mất thêm khoảng 10–20 giây để tạo bản ONNX
- **TanStack Router:** `src/routeTree.gen.ts` được sinh tự động khi chạy `npm run dev` / `npm run build`
- **Build frontend** chạy `tsc` trước `vite build`: lỗi TypeScript sẽ làm build (và deploy Vercel) thất bại
- **Thử webhook SePay khi chạy local:** gọi thẳng `POST http://localhost:5000/api/webhooks/sepay` với header `Authorization: Apikey <SEPAY_WEBHOOK_KEY>` và JSON có `id`, `transferType: "in"`, `transferAmount`, `content: "CSGT <mã biên lai> ..."`, `accountNumber`. Gửi lại cùng `id` sẽ bị bỏ qua (chống trùng)
- **Rate limit tra cứu công khai:** `/api/public/violations/lookup` giới hạn 30 lượt/phút mỗi IP, đếm trong bộ nhớ tiến trình (khởi động lại backend thì đặt lại)
