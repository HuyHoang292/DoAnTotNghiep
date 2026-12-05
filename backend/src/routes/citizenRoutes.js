const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const requireRoles = require('../middlewares/roleMiddleware');
const citizenController = require('../controllers/citizenController');
const paymentReportController = require('../controllers/paymentReportController');

router.use(authMiddleware, requireRoles('CITIZEN'));
router.get('/dashboard', citizenController.getDashboard);
router.get('/driver-licenses', citizenController.listDriverLicenses);
router.get('/notifications', citizenController.listNotifications);
router.post('/notifications/read-all', citizenController.markAllNotificationsRead);
router.post('/notifications/:id/read', citizenController.markNotificationRead);
router.post('/vehicles/:id/approve', citizenController.approveVehicle);
router.post('/vehicles/:id/request-revision', citizenController.requestRevision);
router.post('/vehicles/:id/reject', citizenController.rejectVehicle);

// Nộp phạt bằng chuyển khoản VietQR, SePay báo về thì hệ thống tự xác nhận
router.get('/invoices/:id/vietqr', paymentReportController.getInvoiceVietQr);
router.get('/invoices/:id/payment-status', paymentReportController.getInvoicePaymentStatus);

module.exports = router;
