const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const controller = require('../../controllers/integrations/googleSheetsSyncController');

const syncLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many Google Sheets sync requests. Try again later.' },
});

router.post('/sync', syncLimit, controller.authenticateSync, controller.sync);
module.exports = router;
