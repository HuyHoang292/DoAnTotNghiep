const express = require('express');
const router = express.Router();
const publicController = require('../controllers/publicController');

// API công khai cho khách chưa đăng nhập (trang chủ tra cứu phạt nguội)
router.get('/violations/lookup', publicController.lookupViolations);

module.exports = router;
