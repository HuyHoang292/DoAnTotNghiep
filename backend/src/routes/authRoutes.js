const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const passwordResetController = require('../controllers/passwordResetController');
const authMiddleware = require('../middlewares/authMiddleware');

router.post('/login', authController.login);
router.post('/logout', authMiddleware, authController.logout);
router.get('/me', authMiddleware, authController.getMe);
router.patch('/change-password', authMiddleware, authController.changePassword);

// Quên mật khẩu: gửi mã OTP qua email → xác thực mã → đặt mật khẩu mới
router.post('/forgot-password', passwordResetController.forgotPassword);
router.post('/verify-otp', passwordResetController.verifyOtp);
router.post('/reset-password', passwordResetController.resetPassword);

module.exports = router;