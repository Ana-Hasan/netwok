import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { config } from '../config.js';
import User from '../models/User.js';

if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 10) {
  console.error('Set ADMIN_PASSWORD to a value of at least 10 characters in the project .env file.');
  process.exit(1);
}

try {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10000 });
  let admin = await User.findOne({ email: config.admin.email }).select('+passwordHash');
  if (!admin) {
    if (await User.exists({ role: 'admin' })) {
      throw new Error(`An admin exists, but not at the configured address ${config.admin.email}. Update ADMIN_EMAIL to that account, then rerun.`);
    }
    admin = await User.create({
      name: config.admin.name,
      email: config.admin.email,
      passwordHash: await bcrypt.hash(config.admin.password, 12),
      role: 'admin',
      emailVerifiedAt: new Date()
    });
    console.info(`Created the configured admin account (${admin.email}).`);
  } else {
    if (admin.role !== 'admin') throw new Error('The configured email belongs to a non-admin account; no password was changed.');
    admin.passwordHash = await bcrypt.hash(config.admin.password, 12);
    admin.emailVerifiedAt ||= new Date();
    await admin.save();
    console.info(`Reset the password for the configured admin account (${admin.email}).`);
  }
} catch (error) {
  console.error(`Admin password reset failed: ${error.code || error.name}: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect().catch(() => {});
}
