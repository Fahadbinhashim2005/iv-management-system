import { Router } from 'express';
import { requireAuth, supabaseAdmin } from '../middleware/auth.js';
import {
  getVapidPublicKey,
  isPushConfigured,
  saveSubscription,
  removeSubscription,
  sendTestPushToUser,
} from '../services/pushService.js';

const router = Router();
router.use(requireAuth);

router.get('/vapid-public-key', (_req, res) => {
  const publicKey = getVapidPublicKey();
  return res.json({
    ok: true,
    configured: isPushConfigured(),
    publicKey: publicKey || null,
  });
});

router.post('/subscribe', async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(503).json({ ok: false, error: 'Database unavailable.' });
    }
    const subscription = req.body?.subscription || req.body;
    const saved = await saveSubscription(supabaseAdmin, {
      userId: req.user.id,
      role: req.user.role,
      subscription,
      userAgent: req.headers['user-agent'] || '',
    });
    return res.status(201).json({ ok: true, subscription: saved });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'Failed to save push subscription.',
    });
  }
});

router.delete('/subscribe', async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(503).json({ ok: false, error: 'Database unavailable.' });
    }
    const endpoint = req.body?.endpoint || '';
    await removeSubscription(supabaseAdmin, { userId: req.user.id, endpoint });
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ ok: false, error: 'Failed to remove push subscription.' });
  }
});

router.post('/test', async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(503).json({ ok: false, error: 'Database unavailable.' });
    }
    if (!isPushConfigured()) {
      return res.status(503).json({ ok: false, error: 'Push VAPID keys are not configured on server.' });
    }
    const result = await sendTestPushToUser(supabaseAdmin, req.user.id);
    return res.json({ ok: true, ...result });
  } catch {
    return res.status(500).json({ ok: false, error: 'Failed to send test notification.' });
  }
});

export default router;
