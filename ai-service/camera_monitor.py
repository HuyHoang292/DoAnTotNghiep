"""
Giám sát liên tục một camera trong luồng nền: đọc từng khung hình, phát hiện vi phạm,
giữ khung hình đã vẽ mới nhất để cán bộ theo dõi và giữ danh sách vi phạm để backend lấy về.

Hiện dùng video mẫu lặp lại để mô phỏng luồng camera. Khi có camera thật chỉ cần đổi
nguồn đọc khung hình sang RTSP.
"""
from collections import deque
import hashlib
import logging
import math
import os
import shutil
import tempfile
import threading
import time
import urllib.request
import uuid

import cv2
import numpy as np
import onnxruntime
import torch
from ultralytics import YOLO

from red_light import SAMPLE_FPS, VEHICLE_IMGSZ, RedLightDetector, build_signal

VEHICLE_MODEL_PATH = 'models/yolo11n.pt'
MAX_VIDEO_BYTES = 500 * 1024 * 1024
MAX_EVENTS_KEPT = 100
PREVIEW_WIDTH = 1280
PREVIEW_QUALITY = 70
# Giao diện lấy khung hình xem trực tiếp tối đa 5 lần/giây, nén nhiều hơn là phí CPU
PREVIEW_INTERVAL = 0.15
# Phần tiền / hậu xử lý của Ultralytics vẫn dùng PyTorch: giới hạn số luồng để không giành nhân CPU
# với ONNX Runtime (phát hiện xe và đọc biển chạy song song)
PLATE_TORCH_THREADS = 4
# Bản ONNX của mô hình xe được tạo một lần từ yolo11n.pt, để ngoài thư mục mã nguồn
ONNX_CACHE_DIR = os.path.join(tempfile.gettempdir(), 'ai_service_models')

# Số luồng CPU của từng phiên ONNX Runtime. Mặc định mỗi phiên lấy hết nhân CPU và cho luồng chờ quay vòng,
# nên phát hiện xe và đọc biển chạy song song sẽ giẫm lên nhau. Chia nhân: phát hiện xe (việc phải kịp
# 8 khung hình/giây) được nhiều nhân hơn, đọc biển chạy nền với ít nhân hơn.
VEHICLE_ORT_THREADS = int(os.environ.get('VEHICLE_ORT_THREADS', 6))
PLATE_ORT_THREADS = int(os.environ.get('PLATE_ORT_THREADS', 4))

torch.set_num_threads(PLATE_TORCH_THREADS)
logger = logging.getLogger(__name__)

_ort_threads = {}  # đường dẫn file .onnx -> số luồng
_OrtSession = onnxruntime.InferenceSession


def _ort_session(path, sess_options=None, *args, **kwargs):
    """Ultralytics tạo phiên ONNX không kèm tuỳ chọn: gắn số luồng và tắt chờ quay vòng cho mô hình của giám sát."""
    threads = _ort_threads.get(os.path.abspath(str(path))) if sess_options is None else None
    if threads:
        sess_options = onnxruntime.SessionOptions()
        sess_options.intra_op_num_threads = threads
        sess_options.inter_op_num_threads = 1
        sess_options.add_session_config_entry('session.intra_op.allow_spinning', '0')
    return _OrtSession(path, sess_options, *args, **kwargs)


onnxruntime.InferenceSession = _ort_session

_plate_models = {}
_plate_models_lock = threading.Lock()
_onnx_lock = threading.Lock()


def _vehicle_input_shape(width, height):
    """
    Kích thước ảnh đưa vào mô hình xe, giống hệt cách Ultralytics thu nhỏ ảnh khi chạy bản .pt: cạnh dài
    VEHICLE_IMGSZ, giữ tỉ lệ khung hình, làm tròn lên bội số 32 (vd 2560x1920 -> 960x736).
    """
    ratio = VEHICLE_IMGSZ / max(width, height)
    return [math.ceil(height * ratio / 32) * 32, math.ceil(width * ratio / 32) * 32]


_model_digests = {}  # (đường dẫn, mtime, kích thước) -> mã băm nội dung file .pt


def _model_digest(pt_path):
    """Mã băm ngắn của file .pt: thay model mới (cùng tên file) thì bản ONNX cũ trong cache không còn được dùng."""
    stat = os.stat(pt_path)
    key = (os.path.abspath(pt_path), stat.st_mtime_ns, stat.st_size)
    if key not in _model_digests:
        digest = hashlib.sha1()
        with open(pt_path, 'rb') as file:
            for chunk in iter(lambda: file.read(1024 * 1024), b''):
                digest.update(chunk)
        _model_digests[key] = digest.hexdigest()[:12]
    return _model_digests[key]


def _export_onnx(pt_path, name, **export_args):
    """Xuất bản ONNX của một mô hình .pt vào thư mục cache (một lần cho mỗi phiên bản model), trả về đường dẫn."""
    stem, ext = os.path.splitext(name)
    path = os.path.join(ONNX_CACHE_DIR, f'{stem}_{_model_digest(pt_path)}{ext}')
    with _onnx_lock:
        if not os.path.exists(path):
            os.makedirs(ONNX_CACHE_DIR, exist_ok=True)
            work = os.path.join(ONNX_CACHE_DIR, f'export-{uuid.uuid4().hex}')
            os.makedirs(work)
            try:
                source = shutil.copy(pt_path, work)
                exported = YOLO(source).export(format='onnx', simplify=True, verbose=False, **export_args)
                os.replace(exported, path)
            finally:
                shutil.rmtree(work, ignore_errors=True)
    return path


def _onnx_model(pt_path):
    """
    Mô hình biển số / ký tự chạy qua ONNX Runtime, kết quả giống hệt bản .pt (đã đối chiếu từng ký tự và độ tin
    cậy) nhưng nhanh hơn: tìm biển 77 -> 26 ms, đọc ký tự 495 -> 314 ms mỗi lần.
    Ảnh biển có tỉ lệ khác nhau nên xuất bản kích thước động; Ultralytics chạy bản .pt ở kích thước lúc huấn luyện
    (ký tự: 800) còn bản ONNX thì mặc định 640, nên ghi lại kích thước đó để mọi lần gọi dùng đúng như bản .pt.
    Lỗi khi tạo bản ONNX thì dùng lại bản .pt.
    """
    try:
        imgsz = YOLO(pt_path).overrides.get('imgsz', 640)
        name = f'{os.path.splitext(os.path.basename(pt_path))[0]}_{imgsz}_dynamic.onnx'
        path = _export_onnx(pt_path, name, imgsz=imgsz, dynamic=True)
        _ort_threads[os.path.abspath(path)] = PLATE_ORT_THREADS
        model = YOLO(path, task='detect')
        model.overrides['imgsz'] = imgsz
        return model
    except Exception as error:
        logger.warning('Không tạo được bản ONNX của %s, dùng PyTorch: %s', pt_path, error)
        return YOLO(pt_path)


def _vehicle_model(width, height):
    """
    Mô hình phát hiện xe yolo11n.pt chạy qua ONNX Runtime: cùng trọng số, cùng kích thước ảnh và ngưỡng,
    nhưng trên CPU nhanh hơn PyTorch gần 2 lần (đo trên video cam-001: 145 ms -> 83 ms mỗi khung).
    Bản ONNX có kích thước đầu vào cố định nên tạo riêng cho từng tỉ lệ khung hình, một lần rồi dùng lại.
    Trả về (model, imgsz); lỗi khi tạo bản ONNX thì dùng lại bản .pt như trước.
    """
    shape = _vehicle_input_shape(width, height)
    try:
        path = _export_onnx(VEHICLE_MODEL_PATH, f'yolo11n_{shape[0]}x{shape[1]}.onnx', imgsz=shape)
        _ort_threads[os.path.abspath(path)] = VEHICLE_ORT_THREADS
        return YOLO(path, task='detect'), shape
    except Exception as error:
        logger.warning('Không tạo được bản ONNX của mô hình xe, dùng PyTorch: %s', error)
        return YOLO(VEHICLE_MODEL_PATH), VEHICLE_IMGSZ


def _shared_plate_models():
    # Tách khỏi model của API quét biển để hai luồng không gọi chung một đối tượng
    with _plate_models_lock:
        if not _plate_models:
            _plate_models['plate'] = _onnx_model('models/detect_plate.pt')
            _plate_models['char'] = _onnx_model('models/read_characters.pt')
    return _plate_models['plate'], _plate_models['char']


def _cached_video(url):
    """Tải video một lần rồi dùng lại, vì video được phát lặp để mô phỏng camera."""
    folder = os.path.join(tempfile.gettempdir(), 'ai_service_videos')
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, hashlib.sha256(url.encode('utf-8')).hexdigest() + '.mp4')
    if os.path.exists(path):
        return path

    partial = f'{path}.{uuid.uuid4().hex}.part'
    try:
        with urllib.request.urlopen(url, timeout=60) as response, open(partial, 'wb') as output:
            downloaded = 0
            while chunk := response.read(1024 * 1024):
                downloaded += len(chunk)
                if downloaded > MAX_VIDEO_BYTES:
                    raise ValueError('Video quá lớn để giám sát.')
                output.write(chunk)
        os.replace(partial, path)
    finally:
        if os.path.exists(partial):
            os.remove(partial)
    return path


class CameraMonitor(threading.Thread):
    def __init__(self, camera_id, video_url, stop_line, signal_config, turns=None):
        super().__init__(daemon=True, name=f'monitor-{camera_id}')
        self.camera_id = camera_id
        self.video_url = video_url
        self.stop_line = stop_line
        self.signal_config = signal_config
        self.turns = turns
        self.zoom_model = None
        self.session = str(uuid.uuid4())
        self.status = 'STARTING'
        self.error = None
        self.loops = 0
        self.video_time = 0.0
        self.signal_state = 'UNKNOWN'
        self.crossed_allowed = 0
        self.violations = 0
        self.processing_fps = 0.0
        self.frame_jpeg = None
        self.events = deque(maxlen=MAX_EVENTS_KEPT)
        self._next_seq = 1
        self._stop_event = threading.Event()

    def stop(self):
        self._stop_event.set()

    def _publish(self, events):
        for event in events:
            self.events.append({**event, 'seq': self._next_seq, 'loop': self.loops})
            self._next_seq += 1

    def _encode_preview(self, image):
        height, width = image.shape[:2]
        if width > PREVIEW_WIDTH:
            image = cv2.resize(image, (PREVIEW_WIDTH, int(height * PREVIEW_WIDTH / width)), interpolation=cv2.INTER_AREA)
        ok, encoded = cv2.imencode('.jpg', image, [cv2.IMWRITE_JPEG_QUALITY, PREVIEW_QUALITY])
        if ok:
            self.frame_jpeg = encoded.tobytes()

    def _play_once(self, path, plate_model, char_model):
        cap = cv2.VideoCapture(path)
        if not cap.isOpened():
            raise ValueError('Không mở được video của camera.')
        try:
            fps = cap.get(cv2.CAP_PROP_FPS) or 25
            width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
            height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
            stride = max(1, round(fps / SAMPLE_FPS))
            # Model xe tạo mới mỗi vòng để tracker không giữ trạng thái của vòng trước
            vehicle_model, vehicle_imgsz = _vehicle_model(width, height)
            # Chỉ camera có khoanh vùng lối ra mới cần dò lại xe mất dấu; tạo một lần vì không giữ trạng thái
            if self.zoom_model is None and (self.turns or {}).get('exitZones'):
                self.zoom_model, _ = _vehicle_model(width, height)
                # Nạp model trước khi phát để lần dò đầu tiên không làm chậm video
                self.zoom_model.predict(np.zeros((height, width, 3), np.uint8), imgsz=vehicle_imgsz, verbose=False)
            detector = RedLightDetector(
                self.stop_line, build_signal(self.signal_config),
                vehicle_model, plate_model, char_model, width, height, self.turns, vehicle_imgsz,
                self.zoom_model,
            )
            last_preview = 0.0

            started = time.monotonic()
            frame_index = -1
            while not self._stop_event.is_set() and cap.grab():
                frame_index += 1
                if frame_index % stride:
                    continue
                ok, frame = cap.retrieve()
                if not ok:
                    break

                t = frame_index / fps
                # Không chạy nhanh hơn thời gian thực. Máy yếu hơn thì hình chậm lại chứ không
                # bỏ khung hình, vì bỏ khung có thể làm sót xe đi qua vạch.
                delay = t - (time.monotonic() - started)
                if delay > 0 and self._stop_event.wait(delay):
                    break

                tick = time.monotonic()
                self._publish(detector.process(frame, t))
                if tick - last_preview >= PREVIEW_INTERVAL:
                    self._encode_preview(detector.draw(frame, t, PREVIEW_WIDTH))
                    last_preview = tick

                self.video_time = round(t, 2)
                self.signal_state = detector.state
                self.crossed_allowed = detector.crossed_allowed
                self.violations = detector.violations
                self.processing_fps = round(1 / max(time.monotonic() - tick, 1e-3), 1)
                self.status = 'RUNNING'
            self._publish(detector.flush())
        finally:
            cap.release()

    def run(self):
        try:
            path = _cached_video(self.video_url)
            plate_model, char_model = _shared_plate_models()
            while not self._stop_event.is_set():
                self._play_once(path, plate_model, char_model)
                self.loops += 1
            self.status = 'STOPPED'
        except Exception as error:
            self.error = str(error)
            self.status = 'FAILED'

    def info(self):
        return {
            'camera_id': self.camera_id,
            'session': self.session,
            'status': self.status,
            'error': self.error,
            'loops': self.loops,
            'video_time': self.video_time,
            'signal_state': self.signal_state,
            'crossed_allowed': self.crossed_allowed,
            'violations': self.violations,
            'processing_fps': self.processing_fps,
            'last_seq': self._next_seq - 1,
        }
