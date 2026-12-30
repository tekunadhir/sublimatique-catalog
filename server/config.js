import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

dotenv.config({ path: path.join(root, ".env"), quiet: true });

export function uploadDirectory() {
  return path.resolve(root, process.env.UPLOAD_DIR || "uploads");
}
