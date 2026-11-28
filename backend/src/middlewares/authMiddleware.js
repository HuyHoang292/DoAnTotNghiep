const jwt = require('jsonwebtoken');
const db = require('../db/knex');

module.exports = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ message: 'Không có quyền truy cập. Thiếu Token.' });
  }

  const token = authHeader.split(' ')[1];
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET || 'super_secret_key_traffic_app');
  } catch (error) {
    return res.status(401).json({ message: 'Token không hợp lệ hoặc đã hết hạn.' });
  }

  try {
    // Tài khoản bị quản trị viên khóa thì token cũ cũng mất hiệu lực ngay
    const user = await db('users').where('id', decoded.id).first('status');
    if (!user) {
      return res.status(401).json({ message: 'Tài khoản không còn tồn tại.' });
    }
    if (user.status !== 'ACTIVE') {
      return res.status(401).json({ message: 'Tài khoản đã bị khóa.' });
    }
  } catch (error) {
    console.error('Auth status check error:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ nội bộ.' });
  }

  req.user = decoded;
  next();
};
