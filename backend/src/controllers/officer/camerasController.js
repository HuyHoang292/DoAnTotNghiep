const db = require('../../db/knex');
const { mapCamera, mapCameraEvent } = require('../../utils/mappers');
const { isStoredVideoUrl } = require('../../services/imageStorage');
const cameraMonitoring = require('../../services/cameraMonitoring');
const { now } = require('./helpers');

// Gắn / gỡ video mẫu cho camera (videoUrl rỗng = gỡ video)
exports.updateCameraVideo = async (req, res) => {
  try {
    const camera = await db('cameras').where('id', req.params.id).first();
    if (!camera) {
      return res.status(404).json({ message: 'Không tìm thấy camera.' });
    }

    const videoUrl = String(req.body?.videoUrl ?? '').trim();
    if (videoUrl && !isStoredVideoUrl(videoUrl)) {
      return res.status(400).json({ message: 'Link video phải là video trên Cloudinary của hệ thống (…/video/upload/…).' });
    }

    await db('cameras').where('id', camera.id).update({ video_url: videoUrl || null, updated_at: now() });
    const updated = await db('cameras').where('id', camera.id).first();
    return res.json({ camera: mapCamera(updated) });
  } catch (error) {
    console.error('Update camera video error:', error);
    return res.status(500).json({ message: 'Không thể cập nhật video camera.' });
  }
};

function parseStopLine(input) {
  const line = {};
  for (const key of ['x1', 'y1', 'x2', 'y2']) {
    const value = Number(input?.[key]);
    if (input?.[key] === null || !Number.isFinite(value) || value < 0 || value > 1) return null;
    line[key] = value;
  }
  if (line.x1 === line.x2 && line.y1 === line.y2) return null;
  line.travelSide = Number(input?.travelSide);
  return line.travelSide === 1 || line.travelSide === -1 ? line : null;
}

function parseSignalConfig(input) {
  if (input?.mode === 'VISION') {
    const roi = parseRoi(input.roi);
    return roi ? { mode: 'VISION', roi } : null;
  }
  const signal = {
    mode: 'SIMULATED',
    green: Number(input?.green),
    yellow: Number(input?.yellow),
    red: Number(input?.red),
    offset: Number(input?.offset ?? 0),
  };
  const valid = [signal.green, signal.yellow, signal.red, signal.offset].every(Number.isFinite)
    && signal.green > 0 && signal.yellow >= 0 && signal.red > 0 && signal.offset >= 0;
  return valid ? signal : null;
}

const MOVEMENTS = ['RIGHT', 'STRAIGHT', 'LEFT'];
const PERMISSION_SOURCES = ['SIGN', 'ARROW_LIGHT'];
const AI_VEHICLE_CLASSES = ['car', 'motorcycle', 'bus', 'truck'];
const JUDGE_SECONDS_DEFAULT = 4;

function parseRoi(input) {
  const roi = {};
  for (const key of ['x1', 'y1', 'x2', 'y2']) {
    const value = Number(input?.[key]);
    if (input?.[key] === null || !Number.isFinite(value) || value < 0 || value > 1) return null;
    roi[key] = value;
  }
  return roi.x2 > roi.x1 && roi.y2 > roi.y1 ? roi : null;
}

/**
 * Cấu hình hướng đi khi đèn đỏ, dùng chung cho biển báo và đèn mũi tên:
 *   exitZones:   { RIGHT | STRAIGHT | LEFT: [[x, y], ...] } vùng lối ra (đa giác, toạ độ 0..1) sau vạch dừng
 *   permissions: [{ movement, source: 'SIGN' | 'ARROW_LIGHT', vehicleClasses: [], roi? }]
 *                hướng được đi khi đèn chính đỏ; SIGN luôn cho phép, ARROW_LIGHT cho phép khi mũi tên trong roi sáng xanh;
 *                vehicleClasses rỗng = mọi loại xe (biển phụ có thể chỉ áp dụng cho một số loại xe).
 *   judgeSeconds: thời gian tối đa chờ xe qua vạch đi tới vùng lối ra (giao lộ xa vạch dừng thì cần lâu hơn)
 * Trả về { value } (null = không dùng, xe qua vạch lúc đèn đỏ là vi phạm như trước) hoặc { error }.
 */
function parseTurnConfig(input) {
  if (input === undefined || input === null) return { value: null };
  const exitZones = {};
  for (const [movement, points] of Object.entries(input.exitZones || {})) {
    if (!MOVEMENTS.includes(movement)) return { error: `Hướng đi không hợp lệ: ${movement}.` };
    if (!Array.isArray(points) || points.length === 0) continue;
    const valid = points.length >= 3 && points.length <= 20 && points.every((point) => Array.isArray(point)
      && point.length === 2 && point.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1));
    if (!valid) return { error: 'Vùng lối ra phải là đa giác từ 3 đến 20 điểm nằm trong khung hình.' };
    exitZones[movement] = points.map(([x, y]) => [x, y]);
  }

  const permissions = [];
  for (const item of input.permissions || []) {
    if (!MOVEMENTS.includes(item?.movement) || !PERMISSION_SOURCES.includes(item?.source)) {
      return { error: 'Nguồn cho phép không hợp lệ.' };
    }
    if (!exitZones[item.movement]) {
      return { error: 'Cần khoanh vùng lối ra của hướng được phép để AI biết xe có đi đúng hướng đó không.' };
    }
    const vehicleClasses = Array.isArray(item.vehicleClasses) ? [...new Set(item.vehicleClasses)] : [];
    if (!vehicleClasses.every((c) => AI_VEHICLE_CLASSES.includes(c))) return { error: 'Loại xe không hợp lệ.' };
    const permission = { movement: item.movement, source: item.source, vehicleClasses };
    if (item.source === 'ARROW_LIGHT') {
      permission.roi = parseRoi(item.roi);
      if (!permission.roi) return { error: 'Cần khoanh vùng đèn mũi tên.' };
    }
    permissions.push(permission);
  }

  if (Object.keys(exitZones).length === 0) {
    return permissions.length ? { error: 'Cần khoanh vùng lối ra.' } : { value: null };
  }
  const judgeSeconds = Number(input.judgeSeconds ?? JUDGE_SECONDS_DEFAULT);
  if (!Number.isFinite(judgeSeconds) || judgeSeconds < 2 || judgeSeconds > 20) {
    return { error: 'Thời gian chờ xe tới vùng lối ra phải từ 2 đến 20 giây.' };
  }
  return { value: { exitZones, permissions, judgeSeconds } };
}

// Lưu vạch dừng, nguồn tín hiệu đèn và cấu hình hướng đi của camera
exports.updateCameraRedLightConfig = async (req, res) => {
  try {
    const camera = await db('cameras').where('id', req.params.id).first();
    if (!camera) {
      return res.status(404).json({ message: 'Không tìm thấy camera.' });
    }

    const stopLine = parseStopLine(req.body?.stopLine);
    if (!stopLine) {
      return res.status(400).json({ message: 'Vạch dừng không hợp lệ.' });
    }
    const signalConfig = parseSignalConfig(req.body?.signalConfig);
    if (!signalConfig) {
      return res.status(400).json({ message: 'Cấu hình đèn không hợp lệ: cần khoanh vùng đèn, hoặc thời gian đèn xanh và đỏ phải lớn hơn 0.' });
    }
    const turnConfig = parseTurnConfig(req.body?.turnConfig);
    if (turnConfig.error) {
      return res.status(400).json({ message: turnConfig.error });
    }

    await db('cameras').where('id', camera.id).update({
      stop_line: JSON.stringify(stopLine),
      signal_config: JSON.stringify(signalConfig),
      turn_config: turnConfig.value ? JSON.stringify(turnConfig.value) : null,
      updated_at: now(),
    });
    const updated = await db('cameras').where('id', camera.id).first();
    // Đang giám sát thì áp dụng cấu hình mới ngay
    if (updated.monitoring) await cameraMonitoring.startMonitoring(updated);
    return res.json({ camera: mapCamera(updated) });
  } catch (error) {
    console.error('Update camera red light config error:', error);
    return res.status(500).json({ message: 'Không thể lưu cấu hình.' });
  }
};

// Bật giám sát liên tục: AI theo dõi camera và tự ghi nhận vi phạm
exports.startCameraMonitoring = async (req, res) => {
  try {
    const camera = await db('cameras').where('id', req.params.id).first();
    if (!camera) {
      return res.status(404).json({ message: 'Không tìm thấy camera.' });
    }
    if (!camera.video_url || !camera.stop_line || !camera.signal_config) {
      return res.status(400).json({ message: 'Camera cần có video, vạch dừng và cấu hình đèn trước khi giám sát.' });
    }

    await cameraMonitoring.startMonitoring(camera);
    await db('cameras').where('id', camera.id).update({ monitoring: true, updated_at: now() });
    const updated = await db('cameras').where('id', camera.id).first();
    return res.json({ camera: mapCamera(updated) });
  } catch (error) {
    console.error('Start camera monitoring error:', error);
    return res.status(502).json({ message: error.message || 'Không bật được giám sát.' });
  }
};

exports.stopCameraMonitoring = async (req, res) => {
  try {
    const camera = await db('cameras').where('id', req.params.id).first();
    if (!camera) {
      return res.status(404).json({ message: 'Không tìm thấy camera.' });
    }

    await db('cameras').where('id', camera.id).update({ monitoring: false, updated_at: now() });
    await cameraMonitoring.stopMonitoring(camera.id);
    const updated = await db('cameras').where('id', camera.id).first();
    return res.json({ camera: mapCamera(updated) });
  } catch (error) {
    console.error('Stop camera monitoring error:', error);
    return res.status(500).json({ message: 'Không tắt được giám sát.' });
  }
};

// Trạng thái giám sát và các vi phạm AI vừa ghi nhận
exports.getCameraMonitoring = async (req, res) => {
  try {
    const events = await db('camera_events')
      .where({ camera_id: req.params.id, is_violation: true })
      .orderBy('created_at', 'desc')
      .limit(12);
    return res.json({
      status: await cameraMonitoring.getStatus(req.params.id),
      events: events.map(mapCameraEvent),
    });
  } catch (error) {
    console.error('Get camera monitoring error:', error);
    return res.status(500).json({ message: 'Không tải được trạng thái giám sát.' });
  }
};

// Khung hình mới nhất đã vẽ khung xe; dùng fetch kèm token nên không cần đưa token lên URL
exports.getCameraLiveFrame = async (req, res) => {
  try {
    const frame = await cameraMonitoring.getFrame(req.params.id);
    if (!frame) return res.status(204).end();
    res.set('Cache-Control', 'no-store');
    return res.type('image/jpeg').send(frame);
  } catch (error) {
    return res.status(204).end();
  }
};
