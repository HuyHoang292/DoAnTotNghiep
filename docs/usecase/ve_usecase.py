"""Vẽ các biểu đồ ca sử dụng phân rã (Mục 2.5) theo cùng kiểu với sơ đồ tổng quát.

Chạy: python ve_usecase.py  -> ghi các tệp PNG vào thư mục phan_ra/.
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont

FONT_DIR = 'C:/Windows/Fonts'
F_TEXT = ImageFont.truetype(f'{FONT_DIR}/times.ttf', 30)
F_BOLD = ImageFont.truetype(f'{FONT_DIR}/timesbd.ttf', 32)
F_TITLE = ImageFont.truetype(f'{FONT_DIR}/timesbd.ttf', 40)
F_ITAL = ImageFont.truetype(f'{FONT_DIR}/timesi.ttf', 25)
F_STEREO = ImageFont.truetype(f'{FONT_DIR}/timesi.ttf', 24)
LW = 3
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'phan_ra')


def text_center(draw, x, y, text, font):
    lines = text.split('\n')
    heights = [draw.textbbox((0, 0), ln, font=font)[3] for ln in lines]
    lh = max(heights) + 4
    top = y - lh * len(lines) / 2
    for i, ln in enumerate(lines):
        w = draw.textlength(ln, font=font)
        draw.text((x - w / 2, top + i * lh), ln, font=font, fill='black')


def ellipse_point(c, a, b, toward):
    dx, dy = toward[0] - c[0], toward[1] - c[1]
    t = 1 / math.sqrt((dx / a) ** 2 + (dy / b) ** 2)
    return c[0] + dx * t, c[1] + dy * t


def rect_point(c, hw, hh, toward):
    dx, dy = toward[0] - c[0], toward[1] - c[1]
    t = min(hw / abs(dx) if dx else 1e9, hh / abs(dy) if dy else 1e9)
    return c[0] + dx * t, c[1] + dy * t


def dashed(draw, p, q, dash=14, gap=9):
    length = math.dist(p, q)
    ux, uy = (q[0] - p[0]) / length, (q[1] - p[1]) / length
    s = 0
    while s < length:
        e = min(s + dash, length)
        draw.line([(p[0] + ux * s, p[1] + uy * s), (p[0] + ux * e, p[1] + uy * e)], fill='black', width=LW - 1)
        s += dash + gap


def arrow_head(draw, p, q, size=20):
    ang = math.atan2(q[1] - p[1], q[0] - p[0])
    for d in (math.radians(155), math.radians(-155)):
        draw.line([q, (q[0] + size * math.cos(ang + d), q[1] + size * math.sin(ang + d))], fill='black', width=LW - 1)


def draw_actor(draw, x, y, name):
    draw.ellipse([x - 28, y - 148, x + 28, y - 92], outline='black', width=LW)
    draw.line([(x, y - 92), (x, y + 5)], fill='black', width=LW)
    draw.line([(x - 52, y - 55), (x + 52, y - 55)], fill='black', width=LW)
    draw.line([(x, y + 5), (x - 40, y + 85)], fill='black', width=LW)
    draw.line([(x, y + 5), (x + 40, y + 85)], fill='black', width=LW)
    # Nhãn nhiều dòng: dòng đầu luôn nằm dưới chân hình người
    text_center(draw, x, y + 123 + 18 * name.count('\n'), name, F_BOLD)
    return (x, y - 55)


def render(d):
    W, H = d['size']
    img = Image.new('RGB', (W, H), 'white')
    draw = ImageDraw.Draw(img)
    bx1, by1, bx2, by2 = d['boundary']
    draw.rectangle([bx1, by1, bx2, by2], outline='black', width=LW + 1)
    text_center(draw, (bx1 + bx2) / 2, by1 + 55, d['title'], F_TITLE)

    ucs = {}
    for key, (text, x, y, w) in d['ucs'].items():
        h = 100 if '\n' not in text else 118
        draw.ellipse([x - w / 2, y - h / 2, x + w / 2, y + h / 2], outline='black', width=LW)
        text_center(draw, x, y, text, F_TEXT)
        ucs[key] = ((x, y), w / 2, h / 2)

    anchors = {}
    for key, (name, x, y) in d.get('actors', {}).items():
        anchors[key] = ('actor', draw_actor(draw, x, y, name))
    for key, (name, x, y) in d.get('systems', {}).items():
        hw, hh = 165, 85
        draw.rectangle([x - hw, y - hh, x + hw, y + hh], outline='black', width=LW)
        text_center(draw, x, y - 50, '«system»', F_STEREO)
        text_center(draw, x, y + 18, name, F_BOLD)
        anchors[key] = ('system', ((x, y), hw, hh))

    for actor, uc in d['assoc']:
        c, a, b = ucs[uc]
        kind, data = anchors[actor]
        if kind == 'actor':
            # Nối vào mép trái của ca sử dụng để đường không cắt qua ca khác
            start, end = data, (c[0] - a, c[1])
        else:
            start = rect_point(data[0], data[1], data[2], c)
            end = ellipse_point(c, a, b, start)
        draw.line([start, end], fill='black', width=LW - 1)

    for src, dst, kind in d['rels']:
        (c1, a1, b1), (c2, a2, b2) = ucs[src], ucs[dst]
        p, q = ellipse_point(c1, a1, b1, c2), ellipse_point(c2, a2, b2, c1)
        q = (q[0] - (q[0] - p[0]) * 8 / math.dist(p, q), q[1] - (q[1] - p[1]) * 8 / math.dist(p, q))
        dashed(draw, p, q)
        arrow_head(draw, p, q)
        label = f'«{kind}»'
        mx, my = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
        tw = draw.textlength(label, font=F_ITAL)
        draw.rectangle([mx - tw / 2 - 4, my - 16, mx + tw / 2 + 4, my + 14], fill='white')
        text_center(draw, mx, my, label, F_ITAL)

    path = os.path.join(OUT, d['file'])
    img.save(path)
    print('saved', path)


C1, C2 = 790, 1560  # tâm cột ca sử dụng chính / ca bao gồm-mở rộng

DIAGRAMS = [
    {
        'file': 'UC12_TraCuuPhatNguoi.png', 'size': (2000, 900), 'boundary': (480, 50, 1900, 850),
        'title': 'Tra cứu phạt nguội công khai',
        'actors': {'nd': ('Người dùng\n(kể cả chưa có\ntài khoản)', 190, 420)},
        'ucs': {
            'tc': ('Tra cứu phạt nguội\ntheo biển số', C1, 450, 450),
            'nhap': ('Nhập biển số', C2, 200, 470), 'kt': ('Kiểm tra định dạng\nbiển số', C2, 350, 470),
            'anh': ('Xem ảnh bằng chứng', C2, 560, 470), 'vao': ('Vào hệ thống để nộp phạt', C2, 710, 470),
        },
        'assoc': [('nd', 'tc')],
        'rels': [('tc', 'nhap', 'include'), ('tc', 'kt', 'include'), ('anh', 'tc', 'extend'), ('vao', 'tc', 'extend')],
    },
    {
        'file': 'UC06_DuyetViPhamAI.png', 'size': (2000, 1290), 'boundary': (480, 50, 1900, 1240),
        'title': 'Duyệt vi phạm do AI phát hiện',
        'actors': {'cb': ('Cán bộ công an', 190, 500), 'ai': ('Dịch vụ AI\nnhận diện', 190, 1060)},
        'ucs': {
            'hd': ('Xem hàng đợi vi phạm AI', C1, 220, 450), 'ct': ('Xem chi tiết hồ sơ', C2, 220, 470),
            'xm': ('Xác minh vi phạm', C1, 440, 450), 'sua': ('Kiểm tra, sửa biển số', C2, 380, 470),
            'ph': ('Xác minh và phát hành\nhóa đơn', C2, 510, 470),
            'tc': ('Từ chối vi phạm', C1, 680, 450), 'ld': ('Nhập lý do từ chối', C2, 680, 470),
            'gn': ('Ghi nhận vi phạm tự động', C1, 1000, 450), 'nd': ('Nhận diện biển số\ntừ ảnh camera', C2, 920, 470),
            'tu': ('Tự xác minh vi phạm', C2, 1100, 470),
        },
        'assoc': [('cb', 'hd'), ('cb', 'xm'), ('cb', 'tc'), ('ai', 'gn')],
        'rels': [('ct', 'hd', 'extend'), ('sua', 'xm', 'extend'), ('ph', 'xm', 'extend'), ('tc', 'ld', 'include'),
                 ('gn', 'nd', 'include'), ('tu', 'gn', 'extend')],
    },
    {
        'file': 'UC01_XacThuc.png', 'size': (2000, 1130), 'boundary': (480, 50, 1900, 1080),
        'title': 'Xác thực và quản lý tài khoản',
        'actors': {'nd': ('Người dùng', 190, 600)},
        'ucs': {
            'dn': ('Đăng nhập', C1, 220, 450), 'ld': ('Đổi mật khẩu lần đầu', C2, 220, 470),
            'dx': ('Đăng xuất', C1, 380, 450),
            'dmk': ('Đổi mật khẩu', C1, 540, 450),
            'qmk': ('Quên mật khẩu', C1, 830, 450), 'otp': ('Gửi mã OTP qua email', C2, 700, 470),
            'xt': ('Xác thực mã OTP', C2, 830, 470), 'moi': ('Đặt mật khẩu mới', C2, 960, 470),
        },
        'assoc': [('nd', k) for k in ('dn', 'dx', 'dmk', 'qmk')],
        'rels': [('ld', 'dn', 'extend'), ('qmk', 'otp', 'include'), ('qmk', 'xt', 'include'), ('qmk', 'moi', 'include')],
    },
    {
        'file': 'UC07_QuanLyHoaDon.png', 'size': (2350, 1610), 'boundary': (480, 50, 1900, 1560),
        'title': 'Quản lý hóa đơn và nộp phạt',
        'actors': {'cb': ('Cán bộ công an', 190, 560), 'cd': ('Công dân', 190, 1250)},
        'systems': {'sepay': ('Cổng thanh toán\nSePay', 2150, 1400)},
        'ucs': {
            'ds': ('Xem danh sách biên lai', C1, 290, 450), 'tk': ('Tìm kiếm, lọc biên lai', C2, 230, 470),
            'ct': ('Xem chi tiết biên lai', C2, 360, 470),
            'ph': ('Phát hành hóa đơn', C1, 490, 450),
            'huy': ('Hủy biên lai', C1, 650, 450), 'ld': ('Nhập lý do hủy', C2, 650, 470),
            'xn': ('Xác nhận nộp phạt\ntại cơ quan', C1, 820, 450), 'ctu': ('Nhập số chứng từ\nthu tiền', C2, 820, 470),
            'dshd': ('Xem danh sách hóa đơn', C1, 1060, 450), 'loc': ('Lọc hóa đơn theo trạng thái', C2, 1060, 500),
            'cthd': ('Xem chi tiết hóa đơn', C1, 1230, 450), 'qr': ('Nộp phạt qua VietQR', C2, 1230, 470),
            'tdxn': ('Tự động xác nhận\nthanh toán', C2, 1400, 470),
        },
        'assoc': [('cb', k) for k in ('ds', 'ph', 'huy', 'xn')] + [('cd', 'dshd'), ('cd', 'cthd'), ('sepay', 'tdxn')],
        'rels': [('tk', 'ds', 'extend'), ('ct', 'ds', 'extend'), ('huy', 'ld', 'include'), ('xn', 'ctu', 'include'),
                 ('loc', 'dshd', 'extend'), ('qr', 'cthd', 'extend'), ('qr', 'tdxn', 'include')],
    },
    {
        'file': 'UC08_GiamSatCamera.png', 'size': (2000, 1340), 'boundary': (480, 50, 1900, 1220),
        'title': 'Giám sát camera',
        'actors': {'cb': ('Cán bộ công an', 190, 480), 'ai': ('Dịch vụ AI\nnhận diện', 190, 1130)},
        'ucs': {
            'ds': ('Xem danh sách camera', C1, 220, 450), 'tt': ('Xem trạng thái và\nkhung hình phân tích', C2, 220, 480),
            'video': ('Cập nhật video camera', C1, 380, 450),
            'cfg': ('Cấu hình vạch dừng\nvà đèn tín hiệu', C1, 540, 450), 'den': ('Chọn chế độ đèn: theo\nchu kỳ / đọc đèn thật', C2, 540, 480),
            'tat': ('Tắt giám sát AI', C1, 710, 450),
            'bat': ('Bật giám sát AI', C1, 870, 450), 'kt': ('Kiểm tra đủ cấu hình', C2, 870, 480),
            'pd': ('Phát hiện xe vượt đèn đỏ', C1, 1090, 450), 'ghi': ('Ghi nhận vi phạm chờ duyệt', C2, 1090, 480),
        },
        'assoc': [('cb', k) for k in ('ds', 'video', 'cfg', 'bat', 'tat')] + [('ai', 'pd')],
        'rels': [('tt', 'ds', 'extend'), ('cfg', 'den', 'include'), ('bat', 'kt', 'include'), ('bat', 'pd', 'include'),
                 ('pd', 'ghi', 'include')],
    },
    {
        'file': 'UC09_ThongKeBaoCao.png', 'size': (2000, 1060), 'boundary': (480, 50, 1900, 1010),
        'title': 'Thống kê và báo cáo vi phạm',
        'actors': {'cb': ('Cán bộ công an', 190, 420), 'qt': ('Quản trị viên', 190, 870)},
        'ucs': {
            'tq': ('Xem tổng quan nghiệp vụ', C1, 330, 450), 'ngay': ('Xem vi phạm theo ngày', C2, 200, 470),
            'cam': ('Xem vi phạm theo camera', C2, 330, 470), 'moi': ('Xem vi phạm mới nhất', C2, 460, 470),
            'bc': ('Xem báo cáo thống kê', C1, 730, 450), 'ky': ('Chọn kỳ báo cáo', C2, 650, 470),
            'pdf': ('Xuất báo cáo PDF', C2, 810, 470),
        },
        'assoc': [('cb', 'tq'), ('cb', 'bc'), ('qt', 'bc')],
        'rels': [('tq', 'ngay', 'include'), ('tq', 'cam', 'include'), ('tq', 'moi', 'include'),
                 ('bc', 'ky', 'include'), ('pdf', 'bc', 'extend')],
    },
    {
        'file': 'UC10_TraCuuViPhamCongDan.png', 'size': (2000, 1260), 'boundary': (480, 50, 1900, 1210),
        'title': 'Tra cứu và nhận thông báo (công dân)',
        'actors': {'cd': ('Công dân', 190, 640)},
        'ucs': {
            'tq': ('Xem tổng quan cá nhân', C1, 200, 450),
            'ds': ('Xem danh sách vi phạm', C1, 350, 450), 'loc': ('Lọc theo xe, loại vi phạm,\ntrạng thái, thời gian', C2, 350, 500),
            'ct': ('Xem chi tiết vi phạm', C1, 560, 450), 'hd': ('Xem hóa đơn liên quan', C2, 560, 470),
            'tb': ('Nhận thông báo vi phạm', C1, 790, 450), 'doc': ('Đánh dấu đã đọc', C2, 790, 470),
            'hs': ('Xem hồ sơ cá nhân', C1, 960, 450), 'gplx': ('Xem giấy phép lái xe', C2, 960, 470),
            'mail': ('Nhận thông báo tài khoản,\nmật khẩu qua email', C1, 1110, 450),
        },
        'assoc': [('cd', k) for k in ('tq', 'ds', 'ct', 'tb', 'hs', 'mail')],
        'rels': [('loc', 'ds', 'extend'), ('hd', 'ct', 'extend'), ('doc', 'tb', 'extend'),
                 ('gplx', 'hs', 'extend')],
    },
    {
        'file': 'UC11_QuanTriHeThong.png', 'size': (2000, 1330), 'boundary': (480, 50, 1900, 1280),
        'title': 'Quản trị hệ thống',
        'actors': {'qt': ('Quản trị viên', 190, 700)},
        'ucs': {
            'tk': ('Xem thống kê hệ thống', C1, 250, 450), 'ky': ('Chọn kỳ thống kê', C2, 190, 470),
            'pdf': ('Xuất báo cáo PDF', C2, 310, 470),
            'nd': ('Quản lý người dùng', C1, 500, 450), 'loc': ('Lọc theo vai trò, trạng thái', C2, 440, 480),
            'xem': ('Xem thông tin tài khoản', C2, 560, 480),
            'cap': ('Cấp tài khoản cán bộ', C1, 760, 450), 'trung': ('Kiểm tra trùng email,\nsố hiệu công an', C2, 710, 480),
            'mail': ('Gửi tài khoản qua email', C2, 840, 480),
            'khoa': ('Khóa / mở khóa tài khoản', C1, 1000, 450), 'ld': ('Nhập lý do khóa', C2, 1000, 480),
            'ls': ('Xem lịch sử đăng nhập', C1, 1170, 450),
        },
        'assoc': [('qt', k) for k in ('tk', 'nd', 'cap', 'khoa', 'ls')],
        'rels': [('tk', 'ky', 'include'), ('pdf', 'tk', 'extend'), ('loc', 'nd', 'extend'), ('xem', 'nd', 'extend'),
                 ('cap', 'trung', 'include'), ('cap', 'mail', 'include'), ('khoa', 'ld', 'include')],
    },
]

if __name__ == '__main__':
    for diagram in DIAGRAMS:
        render(diagram)
