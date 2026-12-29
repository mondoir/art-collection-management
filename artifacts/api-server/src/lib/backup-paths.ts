import fs from "node:fs";
import path from "node:path";
const DATA_ROOT = process.env["MONDOIR_CM_DATA_DIR"] || path.resolve(process.cwd(), "data");
export const BACKUP_DIR = path.join(DATA_ROOT, "backups");
export const UPDATER_DIR = path.join(DATA_ROOT, "updater");
export const MEDIA_DIR = path.join(DATA_ROOT, "media");
export const DOCS_DIR = path.join(DATA_ROOT, "documents");

export function ensureSystemDirs() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.mkdirSync(UPDATER_DIR, { recursive: true });
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  fs.mkdirSync(DOCS_DIR, { recursive: true });
}
