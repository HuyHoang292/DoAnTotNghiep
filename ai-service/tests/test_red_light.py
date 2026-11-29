"""
Kiểm thử đơn vị logic phát hiện vượt đèn đỏ (red_light.py):
chu kỳ đèn giả lập, đọc màu đèn thật từ ảnh, vị trí xe so với vạch dừng
và gộp kết quả đọc biển số qua nhiều khung hình. Dùng ảnh tổng hợp bằng numpy/OpenCV.
"""
import cv2
import numpy as np
import pytest

from red_light import (
    PLATE_MIN_CHARS, SimulatedSignal, StopLine, VisionSignal, _iou, _rank_plates, build_signal,
)


# ─── Đèn giả lập ────────────────────────────────────────────────────────────

@pytest.mark.parametrize('t, expected', [
    (0, 'GREEN'), (9.9, 'GREEN'), (10, 'YELLOW'), (12.9, 'YELLOW'),
    (13, 'RED'), (19.9, 'RED'), (20, 'GREEN'), (33, 'RED'),
])
def test_den_gia_lap_chu_ky_xanh_vang_do(t, expected):
    signal = SimulatedSignal(green=10, yellow=3, red=7)
    assert signal.state_at(t) == expected


def test_den_gia_lap_co_do_lech_pha():
    assert SimulatedSignal(green=10, yellow=3, red=7, offset=13).state_at(0) == 'RED'


def test_build_signal_chon_dung_nguon_tin_hieu():
    assert isinstance(build_signal({'mode': 'VISION', 'roi': {'x1': 0, 'y1': 0, 'x2': 1, 'y2': 1}}), VisionSignal)
    assert isinstance(build_signal({'mode': 'SIMULATED', 'green': 1, 'yellow': 1, 'red': 1}), SimulatedSignal)


# ─── Đọc màu đèn thật ───────────────────────────────────────────────────────

ROI = {'x1': 0.4, 'y1': 0.1, 'x2': 0.5, 'y2': 0.4}  # cột đèn 3 bóng xếp dọc


def _frame_with_lamp(lamp):
    """Khung hình 200x200 tối, bật một bóng (0 = đỏ trên cùng, 1 = vàng, 2 = xanh dưới cùng)."""
    frame = np.zeros((200, 200, 3), dtype=np.uint8)
    colors = [(0, 0, 255), (0, 200, 255), (60, 255, 60)]
    x, top, bottom = 90, 20, 80
    cy = top + (bottom - top) * (2 * lamp + 1) // 6
    if lamp is not None:
        cv2.circle(frame, (x, cy), 6, colors[lamp], -1)
    return frame


@pytest.mark.parametrize('lamp, expected', [(0, 'RED'), (1, 'YELLOW'), (2, 'GREEN')])
def test_doc_den_that_theo_bong_dang_sang(lamp, expected):
    signal = VisionSignal(ROI)
    assert signal.state_at(0, _frame_with_lamp(lamp)) == expected


def test_doc_den_that_chua_thay_den_nao_sang_tra_unknown():
    assert VisionSignal(ROI).state_at(0, np.zeros((200, 200, 3), dtype=np.uint8)) == 'UNKNOWN'


def test_doc_den_that_lay_da_so_qua_nhieu_khung_hinh():
    signal = VisionSignal(ROI)
    for lamp in (0, 0, 0, 2):  # một khung nhiễu xanh không làm đổi kết quả
        state = signal.state_at(0, _frame_with_lamp(lamp))
    assert state == 'RED'
    # khung hình tối (LED nhấp nháy) giữ nguyên kết quả trước đó
    assert signal.state_at(0, np.zeros((200, 200, 3), dtype=np.uint8)) == 'RED'


# ─── Vạch dừng ──────────────────────────────────────────────────────────────

def test_vach_dung_xac_dinh_phia_cua_xe():
    line = StopLine(0.1, 0.5, 0.9, 0.5, travel_side=1, width=1000, height=1000)
    assert line.side_of(500, 700) == 1     # đã qua vạch (phía dưới)
    assert line.side_of(500, 300) == -1    # chưa tới vạch
    assert line.side_of(500, 502) == 0     # nằm trong vùng đệm 4px quanh vạch


def test_vach_dung_chi_ap_dung_trong_pham_vi_hai_dau_vach():
    line = StopLine(0.1, 0.5, 0.9, 0.5, travel_side=1, width=1000, height=1000)
    assert line.spans(500, 600) is True
    assert line.spans(50, 600) is False
    assert line.spans(950, 600) is False


def test_vach_dung_xien():
    line = StopLine(0.0, 0.4, 1.0, 0.6, travel_side=-1, width=1000, height=1000)
    assert line.side_of(500, 300) == -1
    assert line.side_of(500, 700) == 1


# ─── Gộp kết quả đọc biển số ────────────────────────────────────────────────

def _crop(w, h):
    return np.full((h, w, 3), 255, dtype=np.uint8)


def test_gop_bien_so_uu_tien_chuoi_xuat_hien_nhieu_va_bo_chuoi_qua_ngan():
    readings = [
        {'text': '51A60216', 'confidence': 0.70, 'image': _crop(60, 20)},
        {'text': '51A60216', 'confidence': 0.80, 'image': _crop(120, 40)},
        {'text': '51A60218', 'confidence': 0.95, 'image': _crop(60, 20)},
        {'text': '51A6', 'confidence': 0.99, 'image': _crop(60, 20)},  # ngắn hơn 7 ký tự
    ]
    ranked = _rank_plates(readings)
    assert [r['text'] for r in ranked] == ['51A60216', '51A60218']
    assert ranked[0]['confidence'] == 0.8
    assert ranked[0]['image'].startswith('data:image/jpeg;base64,')
    assert all(len(r['text']) >= PLATE_MIN_CHARS for r in ranked)


def test_gop_bien_so_khong_co_ket_qua_hop_le():
    assert _rank_plates([{'text': '12', 'confidence': 1.0, 'image': _crop(10, 10)}]) == []


def test_iou_khung_xe():
    assert _iou((0, 0, 10, 10), {'x1': 0, 'y1': 0, 'x2': 10, 'y2': 10}) == pytest.approx(1.0)
    assert _iou((0, 0, 10, 10), {'x1': 20, 'y1': 20, 'x2': 30, 'y2': 30}) == 0
