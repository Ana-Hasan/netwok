import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: [path.join(appRoot, '.env'), path.join(appRoot, 'server', '.env')] });

const split = (value, fallback = '') => (value || fallback).split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || !process.env.ADMIN_PASSWORD)) {
  throw new Error('JWT_SECRET and ADMIN_PASSWORD must be set in production.');
}
export const config = {
  env: process.env.NODE_ENV || 'development',
  host: process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1'),
  port: Number(process.env.PORT || 4100),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 0),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || ''
  },
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/netwok',
  jwtSecret: process.env.JWT_SECRET || 'local-development-secret-change-before-deploy',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  cookieName: process.env.COOKIE_NAME || 'netwok_session',
  cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : process.env.NODE_ENV === 'production',
  collegeDomains: split(process.env.COLLEGE_EMAIL_DOMAINS, 'thapar.edu'),
  admin: { name: process.env.ADMIN_NAME || 'Platform Admin', email: (process.env.ADMIN_EMAIL || 'admin@thapar.edu').toLowerCase(), password: process.env.ADMIN_PASSWORD || 'ChangeMe123!Secure' },
  tokenTtlMinutes: Number(process.env.TOKEN_TTL_MINUTES || 30)
};
