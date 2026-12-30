// Imports jersey designs from a Telegram Desktop export (JSON format).
//
//   npm run import:telegram                  # looks for import/**/result.json
//   npm run import:telegram -- path/to/ChatExport_2026-12-04
//
// Each photo post becomes one design. Photos sent together as an album (same
// timestamp, only one caption) are grouped into one design: 1st image = front,
// 2nd = back, the rest = detail. The caption's first line becomes the name and
// the rest the description. Designs are created as DRAFTS with code TG-<id>,
// so running the import again skips anything already imported.
import path from "node:path";
import { existsSync } from "node:fs";
import { readFile, readdir, open, stat } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const EXTENSIONS = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
const TYPE_KEYWORDS = [
  ["Futsal", /\bfutsal\b/i],
  ["Football", /\b(football|soccer|bola)\b/i],
  ["Basketball", /\b(basketball|bball|bola keranjang)\b/i],
  ["Esports", /\b(e-?sports?|gaming|gamer)\b/i],
  ["Running", /\b(running|run|marathon|larian)\b/i],
  ["Cycling", /\b(cycling|bike|basikal)\b/i],
  ["Volleyball", /\b(volleyball|bola tampar)\b/i],
  ["Badminton", /\bbadminton\b/i],
  ["Corporate", /\b(corporate|company|korporat|family day)\b/i],
];

async function findExport(start) {
  const candidate = path.join(start, "result.json");
  if (existsSync(candidate)) return candidate;
  let entries = [];
  try { entries = await readdir(start, { withFileTypes: true }); } catch { return null; }
  for (const entry of entries) {
    if (entry.isDirectory() && !entry.name.startsWith(".")) {
      const found = await findExport(path.join(start, entry.name));
      if (found) return found;
    }
  }
  return null;
}

function captionText(message) {
  const text = message.text;
  if (typeof text === "string") return text;
  if (Array.isArray(text)) return text.map((part) => (typeof part === "string" ? part : part.text || "")).join("");
  return "";
}

async function detectType(filePath) {
  const handle = await open(filePath, "r");
  try {
    const buffer = Buffer.alloc(12);
    await handle.read(buffer, 0, 12, 0);
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
    if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
    if (buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
    return null;
  } finally {
    await handle.close();
  }
}

function imagePath(message) {
  if (message.photo && typeof message.photo === "string") return message.photo;
  if (message.file && typeof message.file === "string" && /^image\/(jpeg|png|webp)$/.test(message.mime_type || "")) return message.file;
  return null;
}

export function groupPosts(messages) {
  const groups = [];
  let current = null;
  for (const message of messages) {
    if (message.type !== "message") continue;
    const image = imagePath(message);
    if (!image) {
      current = null;
      continue;
    }
    const caption = captionText(message).trim();
    // Album photos share the same timestamp and sender.
    const sameAlbum = current && current.date === message.date && current.from === (message.from || "") && current.images.length < 12;
    if (sameAlbum) {
      current.images.push(image);
      if (caption && !current.caption) current.caption = caption;
    } else {
      current = { id: message.id, date: message.date, from: message.from || "", caption, images: [image] };
      groups.push(current);
    }
  }
  return groups;
}

export async function importTelegram(db, { source, storage, log = console.log }) {
  const resultFile = await findExport(path.resolve(source));
  if (!resultFile) throw new Error(`No Telegram export (result.json) found under ${source}. Export with format "Machine-readable JSON".`);
  const exportDir = path.dirname(resultFile);
  const data = JSON.parse(await readFile(resultFile, "utf8"));
  const groups = groupPosts(data.messages || []);
  log(`Found ${groups.length} photo post(s) in "${data.name || "Telegram export"}".`);

  const category = await db.get("SELECT id FROM categories ORDER BY id LIMIT 1");
  if (!category) throw new Error("No categories exist. Start the server once (or run npm run db:seed) first.");
  const types = await db.query("SELECT id, name FROM jersey_types");

  const summary = { created: 0, skipped: 0, failed: 0 };
  for (const group of groups) {
    const code = `TG-${group.id}`;
    if (await db.get("SELECT id FROM designs WHERE code = ?", [code])) {
      summary.skipped += 1;
      continue;
    }
    const files = [];
    for (const relative of group.images) {
      const absolute = path.resolve(exportDir, relative);
      if (!absolute.startsWith(exportDir) || !existsSync(absolute)) continue;
      const info = await stat(absolute);
      if (info.size > (Number(process.env.MAX_UPLOAD_MB) || 50) * 1024 * 1024) continue;
      const mime = await detectType(absolute);
      if (!mime) continue;
      const fileName = `${randomUUID()}${EXTENSIONS[mime]}`;
      files.push(await storage.saveBuffer(await readFile(absolute), fileName, mime));
    }
    if (!files.length) {
      log(`  ! ${code}: no usable JPG/PNG/WebP image, skipped`);
      summary.failed += 1;
      continue;
    }
    const lines = group.caption.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const name = (lines[0] || `Telegram design ${group.id}`).replace(/[#*_`]/g, "").slice(0, 120);
    const description = lines.slice(1).join("\n").slice(0, 2000);
    const typeName = TYPE_KEYWORDS.find(([, pattern]) => pattern.test(group.caption))?.[0];
    const type = types.find((item) => item.name === typeName);
    await db.transaction(async (tx) => {
      const result = await tx.run(
        `INSERT INTO designs (name, code, category_id, type_id, description, fabric, image_url, is_featured, is_published)
         VALUES (?, ?, ?, ?, ?, '', ?, 0, 0)`,
        [name, code, category.id, type?.id ?? null, description, files[0]],
      );
      for (const [order, url] of files.entries()) {
        const view = order === 0 ? "front" : order === 1 ? "back" : "detail";
        await tx.run("INSERT INTO design_images (design_id, url, view, sort_order) VALUES (?, ?, ?, ?)", [result.insertId, url, view, order]);
      }
    });
    summary.created += 1;
    log(`  + ${code}  ${name}  (${files.length} image${files.length === 1 ? "" : "s"}${type ? `, ${type.name}` : ""})`);
  }
  log(`Done: ${summary.created} imported as drafts, ${summary.skipped} already imported, ${summary.failed} skipped.`);
  return summary;
}
