const express = require('express');
const router = express.Router();
const bankTransactionController = require('../controllers/bankTransactionController');

// Webhook từ dịch vụ bên ngoài: không dùng JWT, mỗi handler tự xác thực (SePay: header "Authorization: Apikey ...")
router.post('/sepay', bankTransactionController.sepayWebhook);

module.exports = router;
