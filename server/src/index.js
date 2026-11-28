import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import User from './models/User.js';
import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import profileRoutes from './routes/profiles.js';
import discoveryRoutes from './routes/discovery.js';
import requestRoutes from './routes/requests.js';
import notificationRoutes from './routes/notifications.js';
import safetyRoutes from './routes/safety.js';
import dashboardRoutes from './routes/dashboard.js';
import { errorHandler } from './lib/errors.js';
import { reconcileRequestCounters, startRequestScheduler } from './jobs/requestScheduler.js';

const app = express();
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const profileMediaRoot = process.env.PROFILE_MEDIA_DIR ? (path.isAbsolute(process.env.PROFILE_MEDIA_DIR) ? process.env.PROFILE_MEDIA_DIR : path.resolve(serverRoot, '..', process.env.PROFILE_MEDIA_DIR)) : path.join(serverRoot, 'profile-media');
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: config.clientUrl, credentials: true }));
app.use(express.json({ limit: '8mb' }));
app.use('/api/media/profiles', express.static(profileMediaRoot, { maxAge: '1y', immutable: true, fallthrough: false, setHeaders: (res) => res.setHeader('Cache-Control', 'public, max-age=31536000, immutable') }));
app.use(cookieParser());
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' } }));
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/profiles', profileRoutes);
app.use('/api/discovery', discoveryRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/safety', safetyRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use((req, res) => res.status(404).json({ error: 'Route not found.' }));
app.use(errorHandler);

async function connectMongo() {
  while (true) {
    try {
      await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
      console.info(`[db] Connected to MongoDB at ${new URL(config.mongoUri).host}.`);
      return;
    } catch (error) {
      console.error(`[db] MongoDB connection failed (${error.code || error.name}): ${error.message}. Retrying in 5 seconds.`);
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}
await connectMongo();
const adminExists = await User.exists({ role: 'admin' });
if (!adminExists) {
  await User.create({ name: config.admin.name, email: config.admin.email, passwordHash: await bcrypt.hash(config.admin.password, 12), role: 'admin', emailVerifiedAt: new Date() });
  console.info(`Seeded admin account: ${config.admin.email}`);
}
await reconcileRequestCounters();
const server = app.listen(config.port, config.host, () => console.info(`Netwok API listening on http://${config.host}:${config.port}`));
server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') console.error(`[server] Port ${config.port} is already in use. Stop the other process or set a free PORT in .env.`);
  else if (error.code === 'EACCES') console.error(`[server] Permission denied binding ${config.host}:${config.port}. Choose another PORT in .env.`);
  else console.error('[server] Failed to bind the API listener:', error);
  void mongoose.disconnect().finally(() => process.exit(1));
});
startRequestScheduler();
