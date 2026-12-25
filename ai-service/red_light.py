"""
Phát hiện vượt đèn đỏ trên từng khung hình của camera cố định:
  YOLO + ByteTrack theo dõi xe -> kiểm tra xe cắt vạch dừng theo đúng chiều
  -> lấy trạng thái đèn tại đúng thời điểm đó -> đọc biển số của xe vi phạm.

Nguồn tín hiệu đèn chỉ cần có hàm state_at(t, frame): VisionSignal đọc màu đèn thật
trong khung hình, SimulatedSignal dùng cho camera không nhìn thấy đèn.

Rẽ phải khi đèn đỏ (và các hướng khác) xử lý chung theo 2 câu hỏi tách rời:
  1. Xe đi hướng nào? -> vùng lối ra (exit zone) mà xe đi vào sau khi qua vạch.
  2. Lúc xe qua vạch, hướng đó có được phép đi không? -> các "nguồn cho phép" của hướng đó:
     biển báo (SIGN, luôn cho phép) hoặc đèn mũi tên (ARROW_LIGHT, cho phép khi mũi tên đang xanh).
Camera chưa khoanh vùng lối ra thì giữ cách cũ: xe qua vạch lúc đèn đỏ / vàng là vi phạm.
"""
import base64
from collections import Counter, deque
from concurrent.futures import ThreadPoolExecutor
import os
import re
import threading

import cv2
import numpy as np

from plate_utils import ghep_ky_tu_thanh_bien_so

# Mã lớp phương tiện trong COCO
VEHICLE_CLASSES = {2: 'car', 3: 'motorcycle', 5: 'bus', 7: 'truck'}

TRACKER_CONFIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bytetrack_traffic.yaml')
VEHICLE_CONF = 0.15  # Ngưỡng phát hiện thấp, việc lọc nhiễu để cho tracker và bộ lọc xe đang chạy
VEHICLE_IMGSZ = 960  # Camera nhìn xa nên xe khá nhỏ so với khung hình
SAMPLE_FPS = 8  # Số khung hình xử lý mỗi giây video
LINE_DEADZONE = 0.004  # Vùng đệm quanh vạch (theo chiều cao khung hình) để xe đứng yên rung bbox không bị tính
MIN_MOVE = 0.01  # Quãng đường tối thiểu trong ~1 giây (theo đường chéo khung hình) để coi là xe đang chạy
PLATE_CROPS_KEPT = 12  # Số ảnh xe giữ lại trước khi qua vạch, lúc xe còn gần camera biển to hơn
PLATE_CROPS_READ = 5  # Chỉ đọc các ảnh lớn nhất để không làm khựng luồng giám sát
PLATE_MIN_CHARS = 7  # Biển số Việt Nam có ít nhất 7 ký tự, ngắn hơn là đọc thiếu
# Biển dân sự (đã bỏ dấu): mã tỉnh 2 số + sê-ri 1 chữ cái, có thể thêm 1 chữ/số + 4 hoặc 5 số.
# Gồm cả xe máy đời cũ 75G1xxxx (8 ký tự) lẫn đời mới 75G1xxxxx (9 ký tự), ô tô 75Axxxx / 75Axxxxx / 51LDxxxxx.
# Chuỗi sai định dạng chỉ bị xếp sau chứ không bỏ, để biển đặc biệt (quân đội, ngoại giao...) vẫn còn trong danh sách.
PLATE_PATTERN = re.compile(r'^\d{2}[A-Z][A-Z0-9]?\d{4,5}$')
# Chuỗi dài hơn đúng một ký tự (chuỗi ngắn = chuỗi dài bị rơi 1 ký tự) được ưu tiên khi đủ nhiều khung hình
# đọc giống nhau: model hay đọc thiếu ký tự (2 ký tự sát nhau bị gộp) hơn là đọc ra ký tự ảo lặp lại nhiều lần.
PLATE_LONGER_MIN_VOTES = 2
PLATE_LONGER_MIN_RATIO = 0.6
PLATE_READ_SECONDS = 1.5  # Tiếp tục đọc biển trong khoảng này sau khi xe qua vạch
TRACK_TTL_SECONDS = 5  # Bỏ track đã mất dấu quá lâu
PLATE_CANDIDATES_KEPT = 10
CLOSEUP_PADDING = 0.15  # Chừa viền quanh ảnh cận để không cắt mất ký tự
CLOSEUP_MIN_WIDTH = 480
DUPLICATE_SECONDS = 1.5
DUPLICATE_IOU = 0.3
# Vị trí biển hậu trong khung xe (theo tỉ lệ khung): giữa theo chiều ngang, phía dưới theo chiều dọc
PLATE_EXPECTED_Y = 0.75

# Đèn LED đang sáng: điểm ảnh rất sáng và đậm màu (OpenCV: H 0-180)
LAMP_LOW = np.array((0, 90, 170))
LAMP_HIGH = np.array((180, 255, 255))
LAMP_MIN_PIXELS = 12
SIGNAL_VOTES = 5  # Lấy đa số qua vài khung hình để tránh nhiễu do LED nhấp nháy

# Đèn mũi tên xanh: điểm ảnh sáng, đậm màu và có sắc xanh lá
ARROW_GREEN_LOW = np.array((40, 90, 150))
ARROW_GREEN_HIGH = np.array((95, 255, 255))

MOVEMENTS = ('RIGHT', 'STRAIGHT', 'LEFT')
MOVEMENT_LABELS = {'RIGHT': 'RE PHAI', 'STRAIGHT': 'DI THANG', 'LEFT': 'RE TRAI', 'UNKNOWN': 'CHUA RO HUONG'}
JUDGE_SECONDS = 4.0  # Mặc định thời gian chờ xe đi vào một vùng lối ra sau khi qua vạch (cấu hình được theo camera)
# Xe ở xa thì YOLO phát hiện chập chờn nên tracker hay cấp ID mới. Track MỚI xuất hiện sau vạch, gần chỗ xe đang
# xét hướng vừa mất dấu (trong khoảng thời gian / quãng đường này) và xa vạch hơn chỗ đó được coi là cùng một xe
HANDOVER_SECONDS = 2.0
HANDOVER_DISTANCE = 0.06  # theo đường chéo khung hình
# Xe bị xe khác che vẫn chạy tiếp, nên khoảng cách trên đo tới đoạn đường xe đi được trong lúc mất dấu
# (theo hướng và tốc độ ngay trước đó) chứ không chỉ tới điểm cuối cùng thấy xe
VELOCITY_MIN_SECONDS = 0.3  # Hai lần thấy xe gần nhau hơn mức này thì khung xe rung làm sai tốc độ
# Xe đang xét hướng mà YOLO mất dấu (xe ở xa, còn quá nhỏ sau khi thu ảnh về 960): cắt vùng quanh chỗ cuối cùng
# thấy xe trên ảnh gốc rồi dò lại. Mỗi lần tốn gần bằng dò cả khung hình nên chỉ chạy 1 lần mỗi vài khung
ZOOM_RATIO = 0.3  # Cạnh vùng cắt so với khung hình (cùng tỉ lệ để vừa kích thước đầu vào của mô hình)
ZOOM_EVERY = 3
ZOOM_CONF = 0.25

STATE_COLORS = {'RED': (0, 0, 255), 'YELLOW': (0, 200, 255), 'GREEN': (80, 200, 60), 'UNKNOWN': (160, 160, 160)}
STATE_LABELS = {'RED': 'DEN DO', 'YELLOW': 'DEN VANG', 'GREEN': 'DEN XANH', 'UNKNOWN': 'CHUA RO DEN'}

# Model biển số dùng chung giữa các camera nên chỉ một luồng được gọi tại một thời điểm
plate_lock = threading.Lock()
# Đọc biển trong luồng riêng để hình giám sát không bị khựng khi có vi phạm
plate_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix='plate-reader')


class SimulatedSignal:
    """Bộ đếm đèn giả lập, chu kỳ xanh -> vàng -> đỏ, tính theo thời gian của video."""

    roi = None

    def __init__(self, green, yellow, red, offset=0):
        self.green = green
        self.yellow = yellow
        self.red = red
        self.offset = offset

    def state_at(self, t, frame=None):
        phase = (t + self.offset) % (self.green + self.yellow + self.red)
        if phase < self.green:
            return 'GREEN'
        if phase < self.green + self.yellow:
            return 'YELLOW'
        return 'RED'


class VisionSignal:
    """Đọc màu đèn thật trong vùng đèn do cán bộ khoanh (camera cố định nên vùng này không đổi)."""

    def __init__(self, roi):
        self.roi = roi
        self.votes = deque(maxlen=SIGNAL_VOTES)

    def state_at(self, t, frame):
        crop = _crop_roi(frame, self.roi)
        if crop.size:
            # Vùng đèn là 3 bóng xếp dọc: đỏ - vàng - xanh. Xét bóng nào sáng thay vì xét màu,
            # vì đèn vàng LED qua camera có màu cam gần giống đỏ.
            lit = cv2.inRange(cv2.cvtColor(crop, cv2.COLOR_BGR2HSV), LAMP_LOW, LAMP_HIGH)
            lamps = np.array_split(lit, 3, axis=0)
            counts = {state: cv2.countNonZero(lamp) for state, lamp in zip(('RED', 'YELLOW', 'GREEN'), lamps)}
            state, pixels = max(counts.items(), key=lambda item: item[1])
            # Khung hình không thấy đèn nào sáng thì giữ nguyên phiếu trước đó
            if pixels >= LAMP_MIN_PIXELS:
                self.votes.append(state)
        return Counter(self.votes).most_common(1)[0][0] if self.votes else 'UNKNOWN'


def build_signal(config):
    if config.get('mode') == 'VISION':
        return VisionSignal(config['roi'])
    return SimulatedSignal(config['green'], config['yellow'], config['red'], config.get('offset', 0))


def _crop_roi(frame, roi):
    height, width = frame.shape[:2]
    return frame[
        int(roi['y1'] * height):int(roi['y2'] * height),
        int(roi['x1'] * width):int(roi['x2'] * width),
    ]


class SignPermission:
    """Biển báo / biển phụ cho phép (vd: được rẽ phải khi đèn đỏ): cố định, có thể chỉ áp dụng cho một số loại xe."""

    source = 'SIGN'
    roi = None

    def __init__(self, movement, vehicle_classes=()):
        self.movement = movement
        self.vehicle_classes = set(vehicle_classes or ())

    def update(self, t, frame):
        pass

    def active(self):
        return True

    def allows(self, vehicle_class):
        return self.active() and (not self.vehicle_classes or vehicle_class in self.vehicle_classes)


class ArrowLightPermission(SignPermission):
    """Đèn mũi tên riêng của một hướng (vd: mũi tên xanh rẽ phải): chỉ cho phép khi mũi tên đang sáng xanh."""

    source = 'ARROW_LIGHT'

    def __init__(self, movement, roi, vehicle_classes=()):
        super().__init__(movement, vehicle_classes)
        self.roi = roi
        self.votes = deque(maxlen=SIGNAL_VOTES)
        self.state = 'UNKNOWN'

    def update(self, t, frame):
        crop = _crop_roi(frame, self.roi)
        if crop.size:
            green = cv2.countNonZero(cv2.inRange(cv2.cvtColor(crop, cv2.COLOR_BGR2HSV), ARROW_GREEN_LOW, ARROW_GREEN_HIGH))
            self.votes.append('GREEN' if green >= LAMP_MIN_PIXELS else 'OFF')
        # Lấy đa số qua vài khung hình: LED nhấp nháy làm một khung hình lẻ trông như tắt
        self.state = Counter(self.votes).most_common(1)[0][0] if self.votes else 'UNKNOWN'

    def active(self):
        return self.state == 'GREEN'


def build_turn_rules(config):
    """Đọc cấu hình hướng đi: vùng lối ra của từng hướng và danh sách nguồn cho phép."""
    config = config or {}
    zones = {
        movement: np.array(points, dtype=np.float32)
        for movement, points in (config.get('exitZones') or {}).items()
        if movement in MOVEMENTS and len(points) >= 3
    }
    permissions = []
    for item in config.get('permissions') or []:
        if item.get('movement') not in MOVEMENTS:
            continue
        if item.get('source') == 'SIGN':
            permissions.append(SignPermission(item['movement'], item.get('vehicleClasses')))
        elif item.get('source') == 'ARROW_LIGHT' and item.get('roi'):
            permissions.append(ArrowLightPermission(item['movement'], item['roi'], item.get('vehicleClasses')))
    return zones, permissions


class StopLine:
    """Vạch dừng dùng toạ độ chuẩn hoá 0-1; travel_side là phía xe đi tới sau khi qua vạch (1 hoặc -1)."""

    def __init__(self, x1, y1, x2, y2, travel_side, width, height):
        self.ax, self.ay = x1 * width, y1 * height
        self.bx, self.by = x2 * width, y2 * height
        self.travel_side = travel_side
        self.dx, self.dy = self.bx - self.ax, self.by - self.ay
        self.length = (self.dx ** 2 + self.dy ** 2) ** 0.5
        self.deadzone = LINE_DEADZONE * height

    def side_of(self, x, y):
        """Trả về 1 hoặc -1, hoặc 0 nếu điểm còn nằm trong vùng đệm của vạch."""
        distance = (self.dx * (y - self.ay) - self.dy * (x - self.ax)) / self.length
        if abs(distance) <= self.deadzone:
            return 0
        return 1 if distance > 0 else -1

    def progress(self, x, y):
        """Khoảng cách có dấu từ vạch tới điểm, dương và tăng dần khi xe đi theo đúng chiều qua vạch."""
        return (self.dx * (y - self.ay) - self.dy * (x - self.ax)) / self.length * self.travel_side

    def spans(self, x, y):
        """Điểm có nằm trong phạm vi hai đầu vạch hay không (vạch chỉ áp dụng cho các làn nó phủ)."""
        u = ((x - self.ax) * self.dx + (y - self.ay) * self.dy) / (self.length ** 2)
        return 0 <= u <= 1


def _owned_plate(boxes, crop):
    """
    Chọn biển số của chính xe này trong ảnh cắt. Ảnh cắt của xe to (ô tô, xe tải) hay lẫn biển của
    xe máy đi cạnh hoặc phía trước, đọc chung thì biển xe kia bị gán cho xe này, nên:
      - tâm biển phải nằm trong khung xe (không tính phần viền chừa thêm khi cắt ảnh);
      - tâm biển nằm trong khung của một xe khác nhỏ hơn thì đó là biển của xe kia;
      - còn nhiều biển thì lấy biển gần vị trí biển hậu nhất (giữa, phía dưới khung xe).
    """
    ox1, oy1, ox2, oy2 = crop['own']
    width, height = max(ox2 - ox1, 1), max(oy2 - oy1, 1)
    own_area = width * height
    best, best_score = None, None
    for x1, y1, x2, y2, conf in boxes:
        cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
        if not (ox1 <= cx <= ox2 and oy1 <= cy <= oy2):
            continue
        if any(bx1 <= cx <= bx2 and by1 <= cy <= by2 and (bx2 - bx1) * (by2 - by1) < own_area
               for bx1, by1, bx2, by2 in crop['others']):
            continue
        score = conf - abs(cx - (ox1 + ox2) / 2) / width - abs(cy - (oy1 + PLATE_EXPECTED_Y * height)) / height
        if best_score is None or score > best_score:
            best, best_score = (x1, y1, x2, y2), score
    return best


def _read_plates(crop, plate_model, char_model):
    """Đọc biển số của xe trong ảnh cắt, trả về danh sách gồm chuỗi ký tự, độ tin cậy và ảnh biển."""
    image = crop['image']
    readings = []
    with plate_lock:
        boxes = [(*map(int, box.xyxy[0]), float(box.conf[0])) for box in plate_model(image, conf=0.4, verbose=False)[0].boxes]
        owned = _owned_plate(boxes, crop)
        if owned is not None:
            x1, y1, x2, y2 = owned
            plate_crop = image[y1:y2, x1:x2]
            if plate_crop.size == 0:
                return readings
            closeup = _pad_crop(image, x1, y1, x2, y2).copy()
            # Đọc trên vùng biển sát viền (phần viền của ảnh cận làm model đọc sai), cả bản gốc lẫn bản
            # tăng tương phản: biển tối hoặc mờ thường chỉ đọc đủ ký tự ở một trong hai bản.
            # Giữ cả lần đọc thiếu ký tự vì ảnh vẫn giúp người xem.
            for variant in (plate_crop, _enhance_contrast(plate_crop)):
                text, confidence = ghep_ky_tu_thanh_bien_so(char_model(variant, conf=0.3, verbose=False), char_model.names)
                readings.append({'text': text, 'confidence': confidence, 'image': closeup})
    return readings


def _pad_crop(image, x1, y1, x2, y2):
    pad_x, pad_y = int((x2 - x1) * CLOSEUP_PADDING), int((y2 - y1) * CLOSEUP_PADDING)
    return image[max(0, y1 - pad_y):y2 + pad_y, max(0, x1 - pad_x):x2 + pad_x]


def _enhance_contrast(image):
    lightness, a, b = cv2.split(cv2.cvtColor(image, cv2.COLOR_BGR2LAB))
    lightness = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(4, 4)).apply(lightness)
    return cv2.cvtColor(cv2.merge((lightness, a, b)), cv2.COLOR_LAB2BGR)


def _encode_closeup(image):
    """Phóng to ảnh cận để người xem nhìn rõ; chỉ nội suy nên không thêm được chi tiết mới."""
    height, width = image.shape[:2]
    if width < CLOSEUP_MIN_WIDTH:
        scale = CLOSEUP_MIN_WIDTH / width
        image = cv2.resize(image, (CLOSEUP_MIN_WIDTH, int(height * scale)), interpolation=cv2.INTER_CUBIC)
    ok, encoded = cv2.imencode('.jpg', image, [cv2.IMWRITE_JPEG_QUALITY, 92])
    if not ok:
        raise RuntimeError('Không mã hoá được ảnh cận.')
    return 'data:image/jpeg;base64,' + base64.b64encode(encoded).decode('ascii')


def _area(image):
    return image.shape[0] * image.shape[1]


def _crop_vehicle(frame, box, frame_boxes=()):
    """Cắt ảnh xe, kèm khung của chính xe và của các xe khác trong cùng khung hình (toạ độ theo ảnh cắt)."""
    x1, y1, x2, y2 = box
    pad_x, pad_y = int((x2 - x1) * 0.05), int((y2 - y1) * 0.05)
    left, top = max(0, x1 - pad_x), max(0, y1 - pad_y)
    image = frame[top:y2 + pad_y, left:x2 + pad_x].copy()
    height, width = image.shape[:2]
    others = [
        (bx1 - left, by1 - top, bx2 - left, by2 - top)
        for bx1, by1, bx2, by2 in frame_boxes
        if (bx1, by1, bx2, by2) != tuple(box) and bx2 > left and bx1 < left + width and by2 > top and by1 < top + height
    ]
    return {'image': image, 'own': (x1 - left, y1 - top, x2 - left, y2 - top), 'others': others}


def _iou(box, other):
    x1, y1, x2, y2 = box
    inter_w = max(0, min(x2, other['x2']) - max(x1, other['x1']))
    inter_h = max(0, min(y2, other['y2']) - max(y1, other['y1']))
    inter = inter_w * inter_h
    union = (x2 - x1) * (y2 - y1) + (other['x2'] - other['x1']) * (other['y2'] - other['y1']) - inter
    return inter / union if union > 0 else 0


def _drops_one_char(short, long):
    """long bỏ đi đúng một ký tự thì thành short."""
    return len(long) == len(short) + 1 and any(long[:i] + long[i + 1:] == short for i in range(len(long)))


def _rank_plates(readings):
    """
    Gộp kết quả đọc qua nhiều khung hình rồi xếp hạng:
      1. chuỗi đúng định dạng biển Việt Nam đứng trước chuỗi sai định dạng;
      2. chuỗi xuất hiện nhiều và tin cậy cao (tổng độ tin cậy) đứng trước;
      3. nếu chuỗi đứng đầu chỉ là một chuỗi khác bị rơi một ký tự, và chuỗi dài kia cũng được
         đọc lặp lại đủ nhiều, thì lấy chuỗi dài.
    """
    groups = {}
    for reading in readings:
        if len(reading['text']) < PLATE_MIN_CHARS:
            continue
        group = groups.setdefault(reading['text'], {'score': 0.0, 'best': 0.0, 'votes': 0, 'image': reading['image']})
        group['score'] += reading['confidence']
        group['best'] = max(group['best'], reading['confidence'])
        group['votes'] += 1
        if _area(reading['image']) > _area(group['image']):
            group['image'] = reading['image']

    ranked = sorted(
        groups.items(),
        key=lambda item: (bool(PLATE_PATTERN.match(item[0])), item[1]['score']),
        reverse=True,
    )
    if ranked and PLATE_PATTERN.match(ranked[0][0]):
        top_text, top = ranked[0]
        longer = [
            (text, group) for text, group in ranked[1:]
            if PLATE_PATTERN.match(text) and _drops_one_char(top_text, text)
            and group['votes'] >= PLATE_LONGER_MIN_VOTES and group['score'] >= PLATE_LONGER_MIN_RATIO * top['score']
        ]
        if longer:
            ranked.remove(longer[0])
            ranked.insert(0, longer[0])

    return [
        {'text': text, 'confidence': round(group['best'], 4), 'image': _encode_closeup(group['image'])}
        for text, group in ranked[:PLATE_CANDIDATES_KEPT]
    ]


class RedLightDetector:
    """Giữ trạng thái theo dõi của một camera; gọi process() lần lượt cho từng khung hình."""

    def __init__(self, stop_line, signal, vehicle_model, plate_model, char_model, width, height, turns=None,
                 vehicle_imgsz=VEHICLE_IMGSZ, zoom_model=None):
        self.line = StopLine(
            stop_line['x1'], stop_line['y1'], stop_line['x2'], stop_line['y2'],
            stop_line['travelSide'], width, height,
        )
        self.signal = signal
        self.vehicle_model = vehicle_model
        # Phải là đối tượng riêng: gọi chung vehicle_model sẽ làm hỏng trạng thái của tracker
        self.zoom_model = zoom_model
        self.plate_model = plate_model
        self.char_model = char_model
        # Bản ONNX cần đúng kích thước [cao, rộng] lúc xuất mô hình, bản .pt nhận cạnh dài
        self.vehicle_imgsz = vehicle_imgsz
        self.min_move = MIN_MOVE * (width ** 2 + height ** 2) ** 0.5
        self.tracks = {}
        self.pending = []
        self.recent = deque(maxlen=8)
        self.state = 'UNKNOWN'
        self.boxes = []
        self.frame_count = 0
        self.crossed_allowed = 0
        self.violations = 0
        zones, self.permissions = build_turn_rules(turns)
        # Giao lộ xa vạch dừng thì xe cần lâu hơn mới tới chỗ rẽ
        self.judge_seconds = float((turns or {}).get('judgeSeconds') or JUDGE_SECONDS)
        self.handover_distance = HANDOVER_DISTANCE * (width ** 2 + height ** 2) ** 0.5
        # Vùng lối ra theo toạ độ điểm ảnh, dùng cho cv2.pointPolygonTest
        self.zones = {
            movement: (points * np.array((width, height), dtype=np.float32)).astype(np.int32)
            for movement, points in zones.items()
        }

    def _snapshot(self, frame, box, state, t):
        image = frame.copy()
        color = STATE_COLORS[state]
        cv2.line(image, (int(self.line.ax), int(self.line.ay)), (int(self.line.bx), int(self.line.by)), color, 4)
        cv2.rectangle(image, (box[0], box[1]), (box[2], box[3]), color, 4)
        scale = image.shape[1] / 1920
        label = f"{STATE_LABELS[state]} - t={t:.1f}s"
        cv2.rectangle(image, (16, 16), (int(16 + 420 * scale), int(16 + 56 * scale)), (0, 0, 0), -1)
        cv2.putText(image, label, (28, int(16 + 40 * scale)), cv2.FONT_HERSHEY_SIMPLEX, scale, color, max(2, int(2 * scale)), cv2.LINE_AA)
        ok, encoded = cv2.imencode('.jpg', image, [cv2.IMWRITE_JPEG_QUALITY, 88])
        if not ok:
            raise RuntimeError('Không mã hoá được ảnh bằng chứng.')
        return 'data:image/jpeg;base64,' + base64.b64encode(encoded).decode('ascii')

    def process(self, frame, t):
        """Xử lý một khung hình, trả về các vi phạm vừa hoàn tất việc đọc biển số."""
        self.frame_count += 1
        self.state = self.signal.state_at(t, frame)
        for permission in self.permissions:
            permission.update(t, frame)
        results = self.vehicle_model.track(
            frame, persist=True, tracker=TRACKER_CONFIG, classes=list(VEHICLE_CLASSES),
            conf=VEHICLE_CONF, imgsz=self.vehicle_imgsz, verbose=False,
        )[0].boxes

        self.boxes = []
        if results.id is not None:
            # Lấy hết khung xe trong khung hình trước, để khi cắt ảnh từng xe biết biển nào thuộc xe khác
            detections = [
                (tuple(map(int, raw_box)), int(raw_id), int(raw_cls), float(raw_conf))
                for raw_box, raw_id, raw_cls, raw_conf in zip(results.xyxy, results.id, results.cls, results.conf)
            ]
            frame_boxes = [box for box, *_ in detections]
            for box, track_id, class_id, confidence in detections:
                self._update_track(frame, t, box, track_id, class_id, confidence, frame_boxes)

        if self.zoom_model is not None and self.frame_count % ZOOM_EVERY == 0:
            self._find_lost_vehicle(frame, t)

        # Xe qua vạch quá lâu mà chưa vào vùng lối ra nào (mất dấu, dừng giữa giao lộ...)
        for event in [e for e in self.pending if e.get('_judging') and t - e['video_timestamp'] > self.judge_seconds]:
            self._decide(event, 'UNKNOWN')

        for track_id in [k for k, v in self.tracks.items() if t - v['last_seen'] > TRACK_TTL_SECONDS]:
            del self.tracks[track_id]

        return self._collect_finished(t)

    def _allowed_movements(self, vehicle_class):
        """Các hướng loại xe này được đi khi đèn chính đỏ / vàng, tại thời điểm hiện tại."""
        return {p.movement for p in self.permissions if p.allows(vehicle_class)}

    def _lost_position(self, event, t, ignore=None):
        """(x, y, thời điểm, vận tốc) thấy xe lần cuối nếu xe đang mất dấu chưa quá HANDOVER_SECONDS, ngược lại None."""
        owners = [v for k, v in self.tracks.items() if v['event'] is event and k != ignore]
        # Còn track nào đang thấy (mất dấu chưa tới 1 khung hình xử lý) thì chưa mất dấu
        if any(t - v['last_seen'] < 1.5 / SAMPLE_FPS for v in owners):
            return None
        seen = [(*v['path'][-1], self._velocity(v['path'][0], v['path'][-1])) for v in owners]
        if event.get('_zoom'):
            seen.append(event['_zoom'])
        last = max(seen, key=lambda p: p[2], default=None)
        return last if last and t - last[2] <= HANDOVER_SECONDS else None

    @staticmethod
    def _velocity(first, last, default=(0.0, 0.0)):
        """Vận tốc (điểm ảnh / giây) giữa hai lần thấy xe (x, y, thời điểm)."""
        seconds = last[2] - first[2]
        if seconds < VELOCITY_MIN_SECONDS:
            return default
        return (last[0] - first[0]) / seconds, (last[1] - first[1]) / seconds

    @staticmethod
    def _gap(x, y, last, t):
        """Khoảng cách từ điểm tới đoạn đường xe đi được từ lúc mất dấu, nếu giữ nguyên hướng và tốc độ."""
        dx, dy = (v * (t - last[2]) for v in last[3])
        length = dx ** 2 + dy ** 2
        u = min(max(((x - last[0]) * dx + (y - last[1]) * dy) / length, 0), 1) if length else 0
        return ((x - last[0] - u * dx) ** 2 + (y - last[1] - u * dy) ** 2) ** 0.5

    def _moves_on(self, x, y, last):
        """Xe đi tiếp ra xa vạch, không quay ngược về phía vạch."""
        return self.line.progress(x, y) >= self.line.progress(last[0], last[1]) - self.handover_distance / 4

    def _find_lost_vehicle(self, frame, t):
        """Dò lại một xe đang xét hướng bị mất dấu trên vùng ảnh gốc quanh vị trí cuối cùng của xe."""
        lost = [(e, p) for e in self.pending if e.get('_judging') and (p := self._lost_position(e, t))]
        if not lost:
            return
        # Nhiều xe cùng mất dấu thì lần lượt từng xe, xe lâu chưa dò nhất trước
        event, last = min(lost, key=lambda item: item[0].get('_zoom_at', 0))
        event['_zoom_at'] = t
        height, width = frame.shape[:2]
        crop_w, crop_h = int(width * ZOOM_RATIO), int(height * ZOOM_RATIO)
        left = int(min(max(last[0] - crop_w / 2, 0), width - crop_w))
        top = int(min(max(last[1] - crop_h / 2, 0), height - crop_h))
        found = self.zoom_model.predict(
            frame[top:top + crop_h, left:left + crop_w], classes=list(VEHICLE_CLASSES),
            conf=ZOOM_CONF, imgsz=self.vehicle_imgsz, verbose=False,
        )[0].boxes

        is_motorcycle = event['vehicle_class'] == 'motorcycle'
        # Mất dấu càng lâu thì xe có thể đi càng xa
        best, best_distance = None, self.handover_distance * min(1, 0.5 + (t - last[2]) / 2)
        for raw_box, raw_cls in zip(found.xyxy.tolist(), found.cls.tolist()):
            box = (int(raw_box[0]) + left, int(raw_box[1]) + top, int(raw_box[2]) + left, int(raw_box[3]) + top)
            x, y = (box[0] + box[2]) / 2, box[3]
            if (VEHICLE_CLASSES[int(raw_cls)] == 'motorcycle') != is_motorcycle or not self._moves_on(x, y, last):
                continue
            # Xe khác đang được tracker theo dõi
            bbox = {'x1': box[0], 'y1': box[1], 'x2': box[2], 'y2': box[3]}
            if any(_iou(other['box'], bbox) > DUPLICATE_IOU for other in self.boxes):
                continue
            distance = self._gap(x, y, last, t)
            if distance <= best_distance:
                best, best_distance = box, distance
        if best is None:
            return
        x, y = (best[0] + best[2]) / 2, best[3]
        event['_zoom'] = (x, y, t, self._velocity(last, (x, y, t), last[3]))
        self.boxes.append({
            'box': best, 'id': event['track_id'], 'class': event['vehicle_class'], 'violating': False, 'judging': True,
        })
        movement = self._zone_of(x, y)
        if movement is not None:
            self._decide(event, movement)

    def _adopt_lost_event(self, track_id, track, x, y, t):
        """Track mới xuất hiện sau vạch, gần chỗ một xe đang xét hướng vừa mất dấu: nhận lại sự kiện của xe đó."""
        if self.line.side_of(x, y) != self.line.travel_side:
            return
        best, best_distance = None, self.handover_distance
        for event in self.pending:
            if not event.get('_judging'):
                continue
            last = self._lost_position(event, t, ignore=track_id)
            if last is None or not self._moves_on(x, y, last):
                continue
            distance = self._gap(x, y, last, t)
            if distance <= best_distance:
                best, best_distance = event, distance
        if best is not None:
            track['event'] = best
            track['crossed'] = True
            track['side'] = self.line.travel_side

    def _zone_of(self, x, y):
        for movement, contour in self.zones.items():
            if cv2.pointPolygonTest(contour, (float(x), float(y)), False) >= 0:
                return movement
        return None

    def _decide(self, event, movement):
        """
        Kết luận cho xe đã qua vạch lúc đèn đỏ / vàng khi biết hướng đi:
          - hướng được phép lúc qua vạch (vd rẽ phải có biển, mũi tên xanh): hợp lệ, bỏ sự kiện;
          - hướng không được phép: vi phạm;
          - không xác định được hướng: vẫn ghi vi phạm, nhưng nếu lúc đó có hướng được phép thì
            đánh dấu cần cán bộ xem lại (có thể xe đã rẽ phải hợp lệ) để không tự duyệt.
        """
        event['_judging'] = False
        event['movement'] = movement
        if movement in event['permitted_movements']:
            # Không vi phạm thì không cần biển số: huỷ các lần đọc biển còn đang chờ để nhường CPU
            for future in event['_futures']:
                future.cancel()
            self.pending.remove(event)
            for track in self.tracks.values():
                if track['event'] is event:
                    track['event'] = None
            self.crossed_allowed += 1
            return
        event['needs_review'] = movement == 'UNKNOWN' and bool(event['permitted_movements'])
        self.violations += 1

    def _update_track(self, frame, t, box, track_id, class_id, confidence, frame_boxes=()):
        line = self.line
        # Điểm chạm mặt đường của xe
        x, y = (box[0] + box[2]) / 2, box[3]
        is_new = track_id not in self.tracks
        track = self.tracks.setdefault(track_id, {
            'side': 0,
            'path': deque(maxlen=SAMPLE_FPS),
            'crops': deque(maxlen=PLATE_CROPS_KEPT),
            'event': None,
            'crossed': False,
        })
        if is_new and self.zones:
            self._adopt_lost_event(track_id, track, x, y, t)
        track['last_seen'] = t
        track['path'].append((x, y, t))

        crop = _crop_vehicle(frame, box, frame_boxes)
        event = track['event']
        if event is not None:
            if t - event['video_timestamp'] <= PLATE_READ_SECONDS and self.frame_count % 3 == 0:
                event['_futures'].append(plate_executor.submit(_read_plates, crop, self.plate_model, self.char_model))
        elif self.frame_count % 2 == 0:
            track['crops'].append(crop)

        if event is not None and event.get('_judging'):
            movement = self._zone_of(x, y)
            if movement is not None:
                self._decide(event, movement)
                event = track['event']

        self.boxes.append({
            'box': box, 'id': track_id, 'class': VEHICLE_CLASSES[class_id],
            'violating': event is not None and not event.get('_judging'),
            'judging': event is not None and event.get('_judging'),
        })

        side = line.side_of(x, y)
        if side == 0:
            return
        previous = track['side']
        track['side'] = side
        if previous != -line.travel_side or side != line.travel_side or track['crossed']:
            return
        if not line.spans(x, y):
            return
        start_x, start_y, _ = track['path'][0]
        if ((x - start_x) ** 2 + (y - start_y) ** 2) ** 0.5 < self.min_move:
            return

        # Mỗi xe chỉ tính một lần, tại khung hình đầu tiên cắt qua vạch
        track['crossed'] = True
        if self.state not in ('RED', 'YELLOW'):
            self.crossed_allowed += 1
            return

        # YOLO đôi khi tách một xe thành hai track; khung trùng nhau gần cùng lúc chỉ tính một lần.
        # Track trùng vẫn gắn vào sự kiện đang xét hướng: tracker hay bỏ một trong hai ID giữa chừng,
        # track nào của xe đi vào vùng lối ra cũng kết luận được hướng đi
        duplicate = next((
            e for e in self.recent
            if t - e['video_timestamp'] <= DUPLICATE_SECONDS and _iou(box, e['bbox']) > DUPLICATE_IOU
        ), None)
        if duplicate is not None:
            if duplicate.get('_judging'):
                track['event'] = duplicate
                self.boxes[-1]['judging'] = True
            return

        largest = sorted(track['crops'], key=lambda c: _area(c['image']), reverse=True)[:PLATE_CROPS_READ]
        futures = [plate_executor.submit(_read_plates, earlier, self.plate_model, self.char_model) for earlier in largest]
        track['crops'].clear()

        vehicle_class = VEHICLE_CLASSES[class_id]
        judging = bool(self.zones)
        event = {
            'track_id': track_id,
            'video_timestamp': round(t, 3),
            'signal_state': self.state,
            'vehicle_class': vehicle_class,
            'vehicle_confidence': round(confidence, 4),
            # Hướng đi xác định sau khi xe vào vùng lối ra; None khi camera chưa khoanh vùng lối ra
            'movement': None,
            # Các hướng được phép lúc xe qua vạch (theo biển báo / đèn mũi tên)
            'permitted_movements': sorted(self._allowed_movements(vehicle_class)),
            'needs_review': False,
            'bbox': {'x1': box[0], 'y1': box[1], 'x2': box[2], 'y2': box[3]},
            'frame_size': {'width': frame.shape[1], 'height': frame.shape[0]},
            'snapshot': self._snapshot(frame, box, self.state, t),
            '_futures': futures,
            '_vehicle_crop': (max(largest, key=lambda c: _area(c['image'])) if largest else crop)['image'],
            '_judging': judging,
        }
        track['event'] = event
        self.pending.append(event)
        self.recent.append(event)
        if judging:
            self.boxes[-1]['judging'] = True
        else:
            self.violations += 1
            self.boxes[-1]['violating'] = True

    def _collect_finished(self, t, flush=False):
        finished = [
            e for e in self.pending
            if flush or (
                not e.get('_judging') and t - e['video_timestamp'] > PLATE_READ_SECONDS and all(f.done() for f in e['_futures'])
            )
        ]
        self.pending = [e for e in self.pending if e not in finished]
        for event in finished:
            readings = [reading for future in event.pop('_futures') for reading in future.result()]
            vehicle_crop = event.pop('_vehicle_crop')
            for key in ('_judging', '_zoom', '_zoom_at'):
                event.pop(key, None)
            event['plate_candidates'] = _rank_plates(readings)
            # Không tìm thấy biển thì dùng ảnh cận của xe
            event['closeup'] = _encode_closeup(
                max((r['image'] for r in readings), key=_area) if readings else vehicle_crop,
            )
        return finished

    def flush(self):
        """Lấy nốt các vi phạm đang chờ đọc biển khi video kết thúc."""
        for event in [e for e in self.pending if e.get('_judging')]:
            self._decide(event, 'UNKNOWN')
        return self._collect_finished(0, flush=True)

    def draw(self, frame, t, width=None):
        """
        Vẽ khung xe, vạch dừng và trạng thái đèn để cán bộ theo dõi quá trình AI kiểm tra.
        Có width thì thu nhỏ ảnh trước rồi mới vẽ (ảnh xem trực tiếp không cần độ phân giải gốc), đỡ tốn CPU.
        """
        ratio = 1.0
        if width and frame.shape[1] > width:
            ratio = width / frame.shape[1]
            image = cv2.resize(frame, (width, round(frame.shape[0] * ratio)), interpolation=cv2.INTER_AREA)
        else:
            image = frame.copy()

        def at(x, y):
            return int(x * ratio), int(y * ratio)

        scale = image.shape[1] / 1280
        thickness = max(2, int(2 * scale))
        color = STATE_COLORS[self.state]
        cv2.line(image, at(self.line.ax, self.line.ay), at(self.line.bx, self.line.by), color, thickness * 2)

        roi = self.signal.roi
        if roi:
            height, width = image.shape[:2]
            cv2.rectangle(
                image,
                (int(roi['x1'] * width), int(roi['y1'] * height)),
                (int(roi['x2'] * width), int(roi['y2'] * height)),
                color, thickness,
            )

        # Vùng lối ra: xanh khi hướng đó đang được phép đi lúc đèn đỏ (biển báo / mũi tên xanh), xám khi không
        for movement, contour in self.zones.items():
            contour = (contour * ratio).astype(np.int32)
            allowed = any(p.movement == movement and p.active() for p in self.permissions)
            zone_color = (80, 200, 60) if allowed else (160, 160, 160)
            cv2.polylines(image, [contour], True, zone_color, thickness)
            x, y = contour.min(axis=0)
            label = MOVEMENT_LABELS[movement] + (' - DUOC PHEP' if allowed else '')
            cv2.putText(image, label, (int(x) + 4, int(y) + int(20 * scale)), cv2.FONT_HERSHEY_SIMPLEX, 0.55 * scale, zone_color, thickness, cv2.LINE_AA)
        for permission in self.permissions:
            if permission.roi:
                roi = permission.roi
                height, width = image.shape[:2]
                cv2.rectangle(
                    image,
                    (int(roi['x1'] * width), int(roi['y1'] * height)),
                    (int(roi['x2'] * width), int(roi['y2'] * height)),
                    (80, 200, 60) if permission.active() else (160, 160, 160), thickness,
                )

        for item in self.boxes:
            x1, y1 = at(*item['box'][:2])
            x2, y2 = at(*item['box'][2:])
            box_color = (0, 0, 255) if item['violating'] else (0, 200, 255) if item['judging'] else (80, 200, 60)
            cv2.rectangle(image, (x1, y1), (x2, y2), box_color, thickness)
            label = f"#{item['id']} {item['class']}" + (' VI PHAM' if item['violating'] else ' DANG XET HUONG' if item['judging'] else '')
            cv2.putText(image, label, (x1, max(int(18 * scale), y1 - int(6 * scale))), cv2.FONT_HERSHEY_SIMPLEX, 0.55 * scale, box_color, thickness, cv2.LINE_AA)

        header = f"{STATE_LABELS[self.state]} | qua vach hop le: {self.crossed_allowed} | vi pham: {self.violations} | t={t:.1f}s"
        cv2.rectangle(image, (0, 0), (image.shape[1], int(34 * scale)), (0, 0, 0), -1)
        cv2.putText(image, header, (int(10 * scale), int(24 * scale)), cv2.FONT_HERSHEY_SIMPLEX, 0.65 * scale, color, thickness, cv2.LINE_AA)
        return image
