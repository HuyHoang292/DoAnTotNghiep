"""
Kiểm thử tích hợp API của AI Service bằng FastAPI TestClient.
Nạp model YOLO thật trong models/ (detect_plate.pt, read_characters.pt) giống khi chạy uvicorn.
Không mở luồng giám sát video thật (cần tải video từ Internet).
"""
import logging

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

import main


@pytest.fixture(scope='module')
def client():
    return TestClient(main.app)


def _jpeg(image):
    ok, data = cv2.imencode('.jpg', image)
    assert ok
    return data.tobytes()


def test_health(client):
    res = client.get('/health')
    assert res.status_code == 200
    assert res.json()['success'] is True


def test_model_nap_dung_va_co_lop_ky_tu():
    assert len(main.char_model.names) >= 30  # 0-9 và các chữ cái trên biển số
    assert len(main.detect_model.names) >= 1


def test_nhan_dien_anh_khong_co_bien_so_tra_danh_sach_rong(client):
    blank = np.full((480, 640, 3), 255, dtype=np.uint8)
    res = client.post('/api/ai/detect-plate', files={'file': ('blank.jpg', _jpeg(blank), 'image/jpeg')})
    assert res.status_code == 200
    assert res.json() == {'success': True, 'detections': []}


def test_nhan_dien_anh_bien_so_tong_hop_tra_vung_bien_so(client):
    """Ảnh tổng hợp: nền xám, tấm biển trắng viền đen chữ "51A-602.16".
    Chỉ kiểm tra model phát hiện đúng VÙNG biển; font máy tính khác font biển thật
    nên không dùng ca này để đánh giá độ chính xác đọc ký tự."""
    image = np.full((480, 640, 3), 90, dtype=np.uint8)
    cv2.rectangle(image, (170, 200), (470, 280), (255, 255, 255), -1)
    cv2.rectangle(image, (170, 200), (470, 280), (0, 0, 0), 3)
    cv2.putText(image, '51A-602.16', (185, 258), cv2.FONT_HERSHEY_SIMPLEX, 1.5, (0, 0, 0), 4)

    res = client.post('/api/ai/detect-plate', files={'file': ('plate.jpg', _jpeg(image), 'image/jpeg')})
    assert res.status_code == 200
    detections = res.json()['detections']
    assert len(detections) >= 1
    box = detections[0]['bbox']
    # tâm khung phát hiện nằm trong tấm biển đã vẽ
    assert 170 <= (box['x1'] + box['x2']) / 2 <= 470
    assert 200 <= (box['y1'] + box['y2']) / 2 <= 280
    assert 0 < detections[0]['plate_detection_confidence'] <= 1
    assert isinstance(detections[0]['plate_text'], str)


def test_nhan_dien_thieu_tep_anh_tra_422(client):
    assert client.post('/api/ai/detect-plate').status_code == 422


def test_giam_sat_camera_chua_bat_tra_404(client):
    for path in ('/api/ai/monitors/cam-x', '/api/ai/monitors/cam-x/events', '/api/ai/monitors/cam-x/frame'):
        assert client.get(path).status_code == 404, path


def test_bat_giam_sat_kiem_tra_du_lieu_dau_vao(client):
    base = {
        'video_url': 'https://res.cloudinary.com/demo/video/upload/a.mp4',
        'stop_line': {'x1': 0.1, 'y1': 0.5, 'x2': 0.9, 'y2': 0.5, 'travelSide': 1},
        'signal': {'mode': 'SIMULATED', 'green': 10, 'yellow': 3, 'red': 7},
    }
    http = {**base, 'video_url': 'http://example.com/a.mp4'}
    assert client.post('/api/ai/monitors/cam-x', json=http).status_code == 400

    side = {**base, 'stop_line': {**base['stop_line'], 'travelSide': 2}}
    assert client.post('/api/ai/monitors/cam-x', json=side).status_code == 400

    out_of_range = {**base, 'stop_line': {**base['stop_line'], 'x1': 1.5}}
    assert client.post('/api/ai/monitors/cam-x', json=out_of_range).status_code == 422
    assert 'cam-x' not in main.monitors


def test_dung_giam_sat_camera_chua_bat_van_thanh_cong(client):
    assert client.delete('/api/ai/monitors/cam-x').json() == {'success': True}


def test_an_log_cac_request_thanh_cong_lap_lai_khi_giam_sat():
    log_filter = main.MonitorPollingLogFilter()

    def record(method, path, status):
        return logging.LogRecord('uvicorn.access', logging.INFO, '', 0, '%s %s %s %s %s',
                                 ('127.0.0.1', method, path, '1.1', status), None)

    assert log_filter.filter(record('GET', '/api/ai/monitors/cam-001/frame', 200)) is False
    assert log_filter.filter(record('GET', '/api/ai/monitors/cam-001/frame', 404)) is True
    assert log_filter.filter(record('POST', '/api/ai/detect-plate', 200)) is True
