import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError } from './errors.js';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const privateStorageRoot = process.env.PRIVATE_STORAGE_DIR ? (path.isAbsolute(process.env.PRIVATE_STORAGE_DIR) ? process.env.PRIVATE_STORAGE_DIR : path.resolve(appRoot, process.env.PRIVATE_STORAGE_DIR)) : path.join(appRoot, 'server', 'private-uploads');
export async function storePdf({ filename, contentType, data, ownerId }) {
  if (contentType !== 'application/pdf' || typeof filename !== 'string' || path.extname(filename).toLowerCase() !== '.pdf' || typeof data !== 'string' || data.length > 7_000_000 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data)) throw new HttpError(400, 'Choose a valid PDF file under 5 MB.');
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > 5 * 1024 * 1024 || bytes.toString('ascii',0,5) !== '%PDF-') throw new HttpError(400, 'That file is not a valid PDF under 5 MB.');
  await fs.mkdir(privateStorageRoot,{recursive:true});
  const safeName = `${ownerId}-${crypto.randomBytes(18).toString('hex')}.pdf`;
  await fs.writeFile(path.join(privateStorageRoot,safeName),bytes,{flag:'wx',mode:0o600});
  return { filename:safeName, originalName:path.basename(filename).slice(0,180), size:bytes.length };
}
export async function copyPrivatePdf(filename, ownerId) {
  const source = privateFilePath(filename);
  const targetName = `${ownerId}-${crypto.randomBytes(18).toString('hex')}.pdf`;
  await fs.copyFile(source,path.join(privateStorageRoot,targetName));
  await fs.chmod(path.join(privateStorageRoot,targetName),0o600).catch(()=>{});
  return targetName;
}
export async function removePrivateFile(filename) { if (filename) await fs.unlink(path.join(privateStorageRoot,path.basename(filename))).catch(()=>{}); }
export const privateFilePath = (filename) => path.join(privateStorageRoot,path.basename(filename));
