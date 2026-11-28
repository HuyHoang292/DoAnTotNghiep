const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/authMiddleware');
const requireRoles = require('../middlewares/roleMiddleware');
const adminController = require('../controllers/adminController');

router.use(authMiddleware, requireRoles('ADMIN'));
router.get('/stats', adminController.getStats);
router.get('/users', adminController.listUsers);
router.get('/users/:id/login-history', adminController.getUserLoginHistory);
router.patch('/users/:id/status', adminController.updateUserStatus);
router.post('/officers', adminController.createOfficer);

module.exports = router;
