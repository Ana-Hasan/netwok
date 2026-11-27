import { Router } from 'express';
import { z } from 'zod';
import Notification from '../models/Notification.js';
import { asyncRoute, HttpError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);
router.get('/', asyncRoute(async (req, res) => {
  const [items, unread] = await Promise.all([
    Notification.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(30).lean(),
    Notification.countDocuments({ userId: req.user.id, readAt: null })
  ]);
  res.json({ unread, notifications: items.map((item) => ({ id: String(item._id), type: item.type, title: item.title, message: item.message, requestId: item.requestId ? String(item.requestId) : null, read: !!item.readAt, createdAt: item.createdAt })) });
}));
router.patch('/read-all', asyncRoute(async (req, res) => {
  await Notification.updateMany({ userId: req.user.id, readAt: null }, { $set: { readAt: new Date() } });
  res.json({ ok: true });
}));
router.patch('/:id/read', asyncRoute(async (req, res) => {
  const parsed = z.string().regex(/^[a-f\d]{24}$/i).safeParse(req.params.id);
  if (!parsed.success) throw new HttpError(400, 'Notification not found.');
  const item = await Notification.findOneAndUpdate({ _id: parsed.data, userId: req.user.id }, { $set: { readAt: new Date() } }, { new: true });
  if (!item) throw new HttpError(404, 'Notification not found.');
  res.json({ ok: true });
}));
export default router;
