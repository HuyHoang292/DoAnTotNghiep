const crypto = require('crypto');
const db = require('../../db/knex');
const { mapVehicle } = require('../../utils/mappers');
const { now } = require('./helpers');

/**
 * Đổi trạng thái xác nhận của phương tiện và ghi lịch sử trong cùng một giao dịch,
 * để không có trường hợp trạng thái đã đổi mà thiếu dòng vehicle_verification_history.
 * Điều kiện "chưa APPROVED" nằm trong câu UPDATE nên hai yêu cầu gửi cùng lúc không ghi đè nhau.
 * Trả về false nếu phương tiện đã được xác nhận trước đó.
 */
function recordVerification(vehicleId, patch, action, feedback, actorId) {
  return db.transaction(async (trx) => {
    const changed = await trx('vehicles')
      .where('id', vehicleId)
      .whereNot('verification_status', 'APPROVED')
      .update({ ...patch, updated_at: now() });
    if (changed === 0) return false;

    await trx('vehicle_verification_history').insert({
      id: crypto.randomUUID(),
      vehicle_id: vehicleId,
      action,
      feedback,
      actor_id: actorId,
      created_at: now(),
      updated_at: now(),
    });
    return true;
  });
}

// Duyệt thông tin phương tiện
exports.approveVehicle = async (req, res) => {
  try {
    const vehicle = await db('vehicles as veh')
      .leftJoin('users as u', 'u.id', 'veh.owner_id')
      .where({ 'veh.id': req.params.id, 'veh.owner_id': req.user.id })
      .select(
        'veh.*',
        'u.full_name as owner_name',
        'u.phone as owner_phone',
        'u.national_id as owner_national_id',
        'u.email as owner_email',
      )
      .first();

    if (!vehicle) {
      return res.status(404).json({ message: 'Không tìm thấy phương tiện.' });
    }

    if (vehicle.verification_status === 'APPROVED') {
      return res.status(400).json({ message: 'Phương tiện đã được duyệt trước đó.' });
    }

    const ok = await recordVerification(
      vehicle.id,
      { verification_status: 'APPROVED', citizen_feedback: null, verified_at: now() },
      'APPROVED',
      null,
      req.user.id,
    );
    if (!ok) {
      return res.status(409).json({ message: 'Phương tiện đã được xác nhận trước đó.' });
    }

    const updated = await db('vehicles as veh')
      .leftJoin('users as u', 'u.id', 'veh.owner_id')
      .where('veh.id', vehicle.id)
      .select(
        'veh.*',
        'u.full_name as owner_name',
        'u.phone as owner_phone',
        'u.national_id as owner_national_id',
        'u.email as owner_email',
      )
      .first();
    return res.json({ 
      vehicle: mapVehicle(updated),
      message: 'Đã xác nhận thông tin phương tiện chính xác.' 
    });
  } catch (error) {
    console.error('Approve vehicle error:', error);
    return res.status(500).json({ message: 'Không thể duyệt phương tiện.' });
  }
};

// Yêu cầu chỉnh sửa thông tin phương tiện
exports.requestRevision = async (req, res) => {
  try {
    const feedback = String(req.body?.feedback || '').trim();
    
    if (!feedback) {
      return res.status(400).json({ message: 'Vui lòng nhập nội dung cần chỉnh sửa.' });
    }

    const vehicle = await db('vehicles as veh')
      .leftJoin('users as u', 'u.id', 'veh.owner_id')
      .where({ 'veh.id': req.params.id, 'veh.owner_id': req.user.id })
      .select(
        'veh.*',
        'u.full_name as owner_name',
        'u.phone as owner_phone',
        'u.national_id as owner_national_id',
        'u.email as owner_email',
      )
      .first();

    if (!vehicle) {
      return res.status(404).json({ message: 'Không tìm thấy phương tiện.' });
    }

    if (vehicle.verification_status === 'APPROVED') {
      return res.status(400).json({ message: 'Không thể yêu cầu sửa phương tiện đã được duyệt.' });
    }

    const ok = await recordVerification(
      vehicle.id,
      { verification_status: 'REVISION_REQUESTED', citizen_feedback: feedback },
      'REVISION_REQUESTED',
      feedback,
      req.user.id,
    );
    if (!ok) {
      return res.status(409).json({ message: 'Phương tiện đã được xác nhận trước đó.' });
    }

    const updated = await db('vehicles as veh')
      .leftJoin('users as u', 'u.id', 'veh.owner_id')
      .where('veh.id', vehicle.id)
      .select(
        'veh.*',
        'u.full_name as owner_name',
        'u.phone as owner_phone',
        'u.national_id as owner_national_id',
        'u.email as owner_email',
      )
      .first();
    return res.json({ 
      vehicle: mapVehicle(updated),
      message: 'Đã gửi yêu cầu chỉnh sửa thông tin cho công an.' 
    });
  } catch (error) {
    console.error('Request revision error:', error);
    return res.status(500).json({ message: 'Không thể gửi yêu cầu chỉnh sửa.' });
  }
};

// Từ chối thông tin phương tiện
exports.rejectVehicle = async (req, res) => {
  try {
    const feedback = String(req.body?.feedback || '').trim();
    
    if (!feedback) {
      return res.status(400).json({ message: 'Vui lòng nhập lý do từ chối.' });
    }

    const vehicle = await db('vehicles as veh')
      .leftJoin('users as u', 'u.id', 'veh.owner_id')
      .where({ 'veh.id': req.params.id, 'veh.owner_id': req.user.id })
      .select(
        'veh.*',
        'u.full_name as owner_name',
        'u.phone as owner_phone',
        'u.national_id as owner_national_id',
        'u.email as owner_email',
      )
      .first();

    if (!vehicle) {
      return res.status(404).json({ message: 'Không tìm thấy phương tiện.' });
    }

    if (vehicle.verification_status === 'APPROVED') {
      return res.status(400).json({ message: 'Không thể từ chối phương tiện đã được duyệt.' });
    }

    const ok = await recordVerification(
      vehicle.id,
      { verification_status: 'REJECTED', citizen_feedback: feedback },
      'REJECTED',
      feedback,
      req.user.id,
    );
    if (!ok) {
      return res.status(409).json({ message: 'Phương tiện đã được xác nhận trước đó.' });
    }

    const updated = await db('vehicles as veh')
      .leftJoin('users as u', 'u.id', 'veh.owner_id')
      .where('veh.id', vehicle.id)
      .select(
        'veh.*',
        'u.full_name as owner_name',
        'u.phone as owner_phone',
        'u.national_id as owner_national_id',
        'u.email as owner_email',
      )
      .first();
    return res.json({ 
      vehicle: mapVehicle(updated),
      message: 'Đã từ chối thông tin phương tiện này.' 
    });
  } catch (error) {
    console.error('Reject vehicle error:', error);
    return res.status(500).json({ message: 'Không thể từ chối phương tiện.' });
  }
};
