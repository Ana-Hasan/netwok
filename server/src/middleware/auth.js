import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { config } from '../config.js';
import { HttpError, asyncRoute } from '../lib/errors.js';

export const requireAuth = asyncRoute(async (req, res, next) => {
  const token = req.cookies[config.cookieName];
  if (!token) throw new HttpError(401, 'Please sign in to continue.');
  let payload;
  try { payload = jwt.verify(token, config.jwtSecret); } catch { throw new HttpError(401, 'Your session has expired. Please sign in again.'); }
  const user = await User.findById(payload.sub);
  if (!user) throw new HttpError(401, 'Your account is no longer available.');
  req.user = user;
  next();
});

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) return next(new HttpError(403, 'You do not have access to this area.'));
  next();
};
