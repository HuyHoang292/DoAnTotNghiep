"""
Kiểm thử đơn vị thuật toán ghép ký tự thành biển số (plate_utils.py):
loại khung trùng (NMS), sắp xếp biển 1 hàng / 2 hàng, bù độ nghiêng và độ tin cậy trung bình.
Dùng kết quả YOLO giả lập nên không cần model.
"""
import pytest

from plate_utils import _iou, _nms_chars, ghep_ky_tu_thanh_bien_so


class _Value:
    def __init__(self, value):
        self.value = value

    def tolist(self):
        return list(self.value)

    def item(self):
        return self.value


class _Box:
    def __init__(self, x1, y1, x2, y2, cls, conf):
        self.xyxy = [_Value((x1, y1, x2, y2))]
        self.cls = [cls]
        self.conf = [_Value(conf)]


class _Result:
    def __init__(self, boxes):
        self.boxes = boxes


NAMES = {i: ch for i, ch in enumerate('0123456789ABCDEFGHKLMNPSTUVXYZ')}
INDEX = {ch: i for i, ch in NAMES.items()}


def _char_boxes(text, y, x0=10, width=20, height=30, gap=4, slope=0.0, conf=0.9):
    boxes = []
    for i, ch in enumerate(text):
        x1 = x0 + i * (width + gap)
        y1 = y + slope * (x1 - x0)
        boxes.append(_Box(x1, y1, x1 + width, y1 + height, INDEX[ch], conf))
    return boxes


def _read(boxes):
    return ghep_ky_tu_thanh_bien_so([_Result(boxes)], NAMES)


def test_bien_mot_hang_doc_trai_sang_phai_du_dau_vao_lon_xon():
    boxes = _char_boxes('51A60216', y=10)
    text, conf = _read(list(reversed(boxes)))
    assert text == '51A60216'
    assert conf == pytest.approx(0.9)


def test_bien_hai_hang_xe_may_doc_hang_tren_roi_hang_duoi():
    boxes = _char_boxes('29B1', y=10, x0=30) + _char_boxes('12345', y=60, x0=10)
    text, _ = _read(boxes[::-1])
    assert text == '29B112345'


def test_bien_hai_hang_bi_nghieng_van_tach_dung_hang():
    # Biển nghiêng ~11 độ: ký tự cuối hàng trên thấp gần bằng ký tự đầu hàng dưới
    boxes = _char_boxes('75G1', y=10, x0=10, slope=0.2) + _char_boxes('07682', y=55, x0=10, slope=0.2)
    text, _ = _read(boxes)
    assert text == '75G107682'


def test_nms_bo_khung_trung_giu_khung_tin_cay_cao():
    boxes = [
        _Box(10, 10, 30, 40, INDEX['8'], 0.95),
        _Box(11, 10, 31, 40, INDEX['B'], 0.40),  # cùng vị trí, tin cậy thấp hơn
        _Box(34, 10, 54, 40, INDEX['3'], 0.90),
    ]
    text, conf = _read(boxes)
    assert text == '83'
    assert conf == pytest.approx((0.95 + 0.90) / 2)


def test_nms_khong_xoa_ky_tu_hep_canh_ky_tu_khac():
    chars = [
        {'x1': 10, 'y1': 10, 'x2': 30, 'y2': 40, 'confidence': 0.9},
        {'x1': 28, 'y1': 10, 'x2': 34, 'y2': 40, 'confidence': 0.8},  # số 1 hẹp, chạm nhẹ khung bên trái
    ]
    assert len(_nms_chars(chars)) == 2


def test_iou():
    a = {'x1': 0, 'y1': 0, 'x2': 10, 'y2': 10}
    b = {'x1': 5, 'y1': 0, 'x2': 15, 'y2': 10}
    assert _iou(a, a) == pytest.approx(1.0)
    assert _iou(a, b) == pytest.approx(50 / 150)
    assert _iou(a, {'x1': 20, 'y1': 20, 'x2': 30, 'y2': 30}) == 0


def test_khong_co_ky_tu_tra_chuoi_rong():
    assert _read([]) == ('', 0.0)
