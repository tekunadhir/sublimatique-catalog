import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import multer from "multer";
import path from "node:path";
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { mkdir, open, unlink } from "node:fs/promises";
import { toIsoTimestamp } from "./db.js";
import { createStorage } from "./storage.js";

const allowedImageTypes = new Map([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
]);
export const IMAGE_VIEWS = ["front", "back", "side", "detail", "mockup", "other"];
const ENQUIRY_STATUSES = ["new", "contacted", "closed"];
const MAX_IMAGES = 12;
const MAX_COLOURS = 12;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const asyncRoute = (handler) => (request, response, next) =>
  Promise.resolve(handler(request, response, next)).catch(next);

const asBoolean = (value) => value === true || value === 1 || value === "true" || value === "1" || value === "on";

function text(value, { max, required = false, label }) {
  const result = typeof value === "string" ? value.trim() : "";
  if (required && !result) throw new HttpError(400, `${label} is required.`);
  if (result.length > max) throw new HttpError(400, `${label} must be ${max} characters or fewer.`);
  return result;
}

function positiveId(value, label = "id") {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(400, `Invalid ${label}.`);
  return id;
}

function parseJsonField(value, fallback, label) {
  if (value === undefined || value === "") return fallback;
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    throw new HttpError(400, `${label} is not valid.`);
  }
}

function hexToCmyk(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const k = 1 - Math.max(r, g, b);
  if (k >= 1) return "C0 M0 Y0 K100";
  const part = (value) => Math.round(((1 - value - k) / (1 - k)) * 100);
  return `C${part(r)} M${part(g)} Y${part(b)} K${Math.round(k * 100)}`;
}

function detectImageType(buffer) {
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

async function readHeader(filePath) {
  const handle = await open(filePath, "r");
  try {
    const buffer = Buffer.alloc(16);
    await handle.read(buffer, 0, 16, 0);
    return buffer;
  } finally {
    await handle.close();
  }
}

async function removeFile(filePath) {
  if (!filePath) return;
  try {
    await unlink(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") console.error(`Could not remove ${filePath}:`, error.message);
  }
}

export function createApp({ db, uploadDirectory, distDirectory, env = process.env, storage = createStorage(env, uploadDirectory) }) {
  const app = express();
  const production = env.NODE_ENV === "production";
  const jwtSecret = env.JWT_SECRET || "";
  if (jwtSecret.length < 32) throw new Error("JWT_SECRET must be set and at least 32 characters long. Run `npm run setup`.");
  const adminUsername = env.ADMIN_USERNAME;
  // ADMIN_PASSWORD (plain, e.g. set in a hosting dashboard) is hashed in memory at startup.
  let adminPasswordHash = env.ADMIN_PASSWORD_HASH;
  if ((!adminPasswordHash || !adminPasswordHash.startsWith("$2")) && env.ADMIN_PASSWORD) {
    if (env.ADMIN_PASSWORD.length < 10) throw new Error("ADMIN_PASSWORD must be at least 10 characters.");
    adminPasswordHash = bcrypt.hashSync(env.ADMIN_PASSWORD, 12);
  }
  if (!adminUsername || !adminPasswordHash || !adminPasswordHash.startsWith("$2")) {
    throw new Error("ADMIN_USERNAME and ADMIN_PASSWORD_HASH (or ADMIN_PASSWORD) must be set. Run `npm run setup`.");
  }
  const siteOrigin = (env.PUBLIC_BASE_URL || env.RENDER_EXTERNAL_URL || "").replace(/\/$/, "");
  const clientOrigin = env.CLIENT_ORIGIN || siteOrigin || "http://localhost:5173";
  const maxUploadMb = Math.min(Math.max(Number(env.MAX_UPLOAD_MB) || 50, 1), 200);
  const MAX_IMAGE_BYTES = maxUploadMb * 1024 * 1024;

  app.disable("x-powered-by");
  // Behind a reverse proxy (Caddy/Nginx) so req.protocol and client IPs are correct.
  if (env.TRUST_PROXY) app.set("trust proxy", Number(env.TRUST_PROXY) || 1);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        "img-src": ["'self'", "data:", "blob:", ...(storage.publicOrigin ? [storage.publicOrigin] : [])],
        "connect-src": ["'self'", ...(storage.publicOrigin ? [storage.publicOrigin] : [])],
      },
    },
  }));
  app.use(cors({ origin: clientOrigin, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: "200kb" }));

  app.use("/uploads", express.static(uploadDirectory, {
    dotfiles: "deny",
    index: false,
    fallthrough: false,
    maxAge: "7d",
    setHeaders(response, filePath) {
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      if (filePath.endsWith(".svg")) {
        response.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      }
    },
  }));

  // ---------- Uploads ----------
  const upload = multer({
    storage: multer.diskStorage({
      destination: (_request, _file, callback) => {
        mkdir(storage.tempDirectory, { recursive: true }).then(() => callback(null, storage.tempDirectory), callback);
      },
      filename: (_request, file, callback) => callback(null, `${randomUUID()}${allowedImageTypes.get(file.mimetype)}`),
    }),
    limits: { fileSize: MAX_IMAGE_BYTES, files: MAX_IMAGES, fields: 40, fieldSize: 64 * 1024 },
    fileFilter: (_request, file, callback) => {
      if (!allowedImageTypes.has(file.mimetype)) {
        callback(new HttpError(400, `"${file.originalname}" is not supported. Upload JPG, PNG or WebP images.`));
        return;
      }
      callback(null, true);
    },
  });

  const uploadImages = (request, response, next) => {
    upload.array("images", MAX_IMAGES)(request, response, async (error) => {
      if (error) {
        await Promise.all((request.files || []).map((file) => removeFile(file.path)));
        next(error);
        return;
      }
      try {
        for (const file of request.files || []) {
          if (detectImageType(await readHeader(file.path)) !== file.mimetype) {
            throw new HttpError(400, `"${file.originalname}" is not a valid JPG, PNG or WebP image.`);
          }
        }
        next();
      } catch (validationError) {
        await Promise.all((request.files || []).map((file) => removeFile(file.path)));
        next(validationError);
      }
    });
  };

  // Moves validated uploads into permanent storage (local folder or Supabase).
  async function persistUploads(request) {
    for (const file of request.files || []) {
      if (!file.url) file.url = await storage.saveUpload(file);
    }
  }
  const cleanupUploads = (request) => Promise.all((request.files || []).map((file) =>
    (file.url ? storage.remove(file.url) : removeFile(file.path))));



  // ---------- Auth ----------
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: { error: "Too many login attempts. Try again in 15 minutes." },
  });
  const enquiryLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 5,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many enquiries sent. Please try again in a few minutes." },
  });

  const cookieOptions = { httpOnly: true, secure: production, sameSite: "strict", path: "/" };

  function requireAdmin(request, _response, next) {
    const token = request.cookies?.admin_token;
    if (!token) return next(new HttpError(401, "Admin authentication required."));
    try {
      const payload = jwt.verify(token, jwtSecret, { algorithms: ["HS256"] });
      if (payload.sub !== adminUsername || payload.role !== "admin") throw new Error("bad subject");
    } catch {
      return next(new HttpError(401, "Your session has expired. Please sign in again."));
    }
    // Reject cross-site state-changing requests (defence in depth on top of SameSite cookies).
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
      const origin = request.get("origin");
      const allowed = new Set([clientOrigin, `${request.protocol}://${request.get("host")}`]);
      if (siteOrigin) allowed.add(siteOrigin);
      if (origin && !allowed.has(origin)) return next(new HttpError(403, "Request origin not allowed."));
    }
    return next();
  }

  let lastKeepAlive = 0;
  app.get("/api/health", asyncRoute(async (_request, response) => {
    await db.get("SELECT 1 AS ok");
    // Touch free-tier storage at most once a day so it isn't paused for inactivity.
    if (Date.now() - lastKeepAlive > 24 * 60 * 60 * 1000) {
      lastKeepAlive = Date.now();
      storage.keepAlive().catch((error) => console.error(error.message));
    }
    response.json({ status: "ok", database: db.driver || db.dialect, storage: storage.kind });
  }));

  app.get("/api/config", (_request, response) => {
    response.json({
      whatsapp: (env.PUBLIC_WHATSAPP || "").replace(/[^\d]/g, ""),
      email: env.PUBLIC_EMAIL || "",
      maxUploadMb,
    });
  });

  app.post("/api/admin/login", loginLimiter, asyncRoute(async (request, response) => {
    const username = typeof request.body?.username === "string" ? request.body.username : "";
    const password = typeof request.body?.password === "string" ? request.body.password : "";
    // Always run bcrypt so a wrong username takes as long as a wrong password.
    const passwordOk = await bcrypt.compare(password, adminPasswordHash);
    if (!passwordOk || username !== adminUsername) throw new HttpError(401, "Invalid username or password.");
    const token = jwt.sign({ sub: adminUsername, role: "admin" }, jwtSecret, { expiresIn: "8h", algorithm: "HS256" });
    response.cookie("admin_token", token, { ...cookieOptions, maxAge: 8 * 60 * 60 * 1000 });
    response.json({ username: adminUsername });
  }));

  app.get("/api/admin/me", requireAdmin, (_request, response) => response.json({ username: adminUsername }));

  app.post("/api/admin/logout", (_request, response) => {
    response.clearCookie("admin_token", cookieOptions);
    response.status(204).end();
  });

  // ---------- Taxonomies (categories and jersey types) ----------
  function taxonomyRoutes({ route, table, label, orderBy, extraInsert = "" }) {
    app.get(`/api/${route}`, asyncRoute(async (_request, response) => {
      const rows = await db.query(
        `SELECT x.id, x.name,
          (SELECT COUNT(*) FROM designs d WHERE d.${table === "categories" ? "category_id" : "type_id"} = x.id AND d.is_published = 1) AS published_count
         FROM ${table} x ORDER BY ${orderBy}`,
      );
      response.json(rows.map((row) => ({
        id: Number(row.id),
        name: row.name,
        publishedCount: Number(row.published_count),
      })));
    }));

    app.post(`/api/${route}`, requireAdmin, asyncRoute(async (request, response) => {
      const name = text(request.body?.name, { max: table === "categories" ? 80 : 60, required: true, label: `${label} name` });
      let result;
      if (extraInsert) {
        const next = await db.get(`SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM ${table}`);
        result = await db.run(`INSERT INTO ${table} (name, sort_order) VALUES (?, ?)`, [name, Number(next.next)]);
      } else {
        result = await db.run(`INSERT INTO ${table} (name) VALUES (?)`, [name]);
      }
      response.status(201).json({ id: result.insertId, name, publishedCount: 0 });
    }));

    app.put(`/api/${route}/:id`, requireAdmin, asyncRoute(async (request, response) => {
      const id = positiveId(request.params.id, `${label.toLowerCase()} id`);
      const name = text(request.body?.name, { max: table === "categories" ? 80 : 60, required: true, label: `${label} name` });
      const result = await db.run(`UPDATE ${table} SET name = ? WHERE id = ?`, [name, id]);
      if (!result.affectedRows) throw new HttpError(404, `${label} not found.`);
      response.json({ id, name });
    }));

    app.delete(`/api/${route}/:id`, requireAdmin, asyncRoute(async (request, response) => {
      const id = positiveId(request.params.id, `${label.toLowerCase()} id`);
      const column = table === "categories" ? "category_id" : "type_id";
      const used = await db.get(`SELECT COUNT(*) AS count FROM designs WHERE ${column} = ?`, [id]);
      if (Number(used.count) > 0) {
        throw new HttpError(409, `This ${label.toLowerCase()} is used by ${used.count} design(s). Reassign them before deleting it.`);
      }
      const result = await db.run(`DELETE FROM ${table} WHERE id = ?`, [id]);
      if (!result.affectedRows) throw new HttpError(404, `${label} not found.`);
      response.status(204).end();
    }));
  }

  taxonomyRoutes({ route: "categories", table: "categories", label: "Category", orderBy: "x.name" });
  taxonomyRoutes({ route: "types", table: "jersey_types", label: "Jersey type", orderBy: "x.sort_order, x.name", extraInsert: true });

  // ---------- Designs ----------
  const designSelect = `SELECT d.id, d.name, d.code, d.description, d.fabric, d.image_url,
      d.is_featured, d.is_published, d.created_at, d.updated_at,
      c.id AS category_id, c.name AS category_name, t.id AS type_id, t.name AS type_name
    FROM designs d
    JOIN categories c ON c.id = d.category_id
    LEFT JOIN jersey_types t ON t.id = d.type_id`;

  async function hydrate(rows) {
    if (!rows.length) return [];
    const ids = rows.map((row) => Number(row.id));
    const marks = ids.map(() => "?").join(",");
    const images = await db.query(
      `SELECT id, design_id, url, view, sort_order FROM design_images WHERE design_id IN (${marks}) ORDER BY sort_order, id`,
      ids,
    );
    const colours = await db.query(
      `SELECT id, design_id, name, hex, cmyk, source FROM design_colours WHERE design_id IN (${marks}) ORDER BY sort_order, id`,
      ids,
    );
    return rows.map((row) => {
      const id = Number(row.id);
      const designImages = images
        .filter((image) => Number(image.design_id) === id)
        .map((image) => ({ id: Number(image.id), url: image.url, view: image.view }));
      return {
        id,
        name: row.name,
        code: row.code,
        description: row.description || "",
        fabric: row.fabric || "",
        featured: Boolean(Number(row.is_featured)),
        published: Boolean(Number(row.is_published)),
        createdAt: toIsoTimestamp(row.created_at),
        updatedAt: toIsoTimestamp(row.updated_at),
        categoryId: Number(row.category_id),
        category: row.category_name,
        typeId: row.type_id === null || row.type_id === undefined ? null : Number(row.type_id),
        type: row.type_name || null,
        image: designImages[0]?.url || row.image_url || "",
        images: designImages,
        colours: colours
          .filter((colour) => Number(colour.design_id) === id)
          .map((colour) => ({ name: colour.name, hex: colour.hex, cmyk: colour.cmyk || hexToCmyk(colour.hex), source: colour.source || "manual" })),
      };
    });
  }

  async function findDesign(id, { publishedOnly }) {
    const rows = await db.query(`${designSelect} WHERE d.id = ?${publishedOnly ? " AND d.is_published = 1" : ""}`, [id]);
    const [design] = await hydrate(rows);
    return design;
  }

  function listFilters(query, { publishedOnly }) {
    const where = [];
    const params = [];
    if (publishedOnly) where.push("d.is_published = 1");
    if (query.category) { where.push("d.category_id = ?"); params.push(positiveId(query.category, "category")); }
    if (query.type) { where.push("d.type_id = ?"); params.push(positiveId(query.type, "type")); }
    const search = typeof query.q === "string" ? query.q.trim().slice(0, 80) : "";
    if (search) {
      const like = `%${search.toLowerCase().replace(/[!%_]/g, (match) => `!${match}`)}%`;
      where.push("(LOWER(d.name) LIKE ? ESCAPE '!' OR LOWER(d.code) LIKE ? ESCAPE '!' OR LOWER(d.description) LIKE ? ESCAPE '!' OR LOWER(c.name) LIKE ? ESCAPE '!' OR LOWER(COALESCE(t.name, '')) LIKE ? ESCAPE '!')");
      params.push(like, like, like, like, like);
    }
    return { sql: where.length ? ` WHERE ${where.join(" AND ")}` : "", params };
  }

  app.get("/api/designs", asyncRoute(async (request, response) => {
    const filters = listFilters(request.query, { publishedOnly: true });
    const rows = await db.query(`${designSelect}${filters.sql} ORDER BY d.created_at DESC, d.id DESC`, filters.params);
    response.json(await hydrate(rows));
  }));

  app.get("/api/designs/:id", asyncRoute(async (request, response) => {
    const design = await findDesign(positiveId(request.params.id, "design id"), { publishedOnly: true });
    if (!design) throw new HttpError(404, "This design is not available.");
    response.json(design);
  }));

  app.get("/api/admin/designs", requireAdmin, asyncRoute(async (request, response) => {
    const filters = listFilters(request.query, { publishedOnly: false });
    const rows = await db.query(`${designSelect}${filters.sql} ORDER BY d.created_at DESC, d.id DESC`, filters.params);
    response.json(await hydrate(rows));
  }));

  app.get("/api/admin/designs/:id", requireAdmin, asyncRoute(async (request, response) => {
    const design = await findDesign(positiveId(request.params.id, "design id"), { publishedOnly: false });
    if (!design) throw new HttpError(404, "Design not found.");
    response.json(design);
  }));

  function readDesignFields(body) {
    const code = text(body.code, { max: 40, required: true, label: "Design code" });
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(code)) {
      throw new HttpError(400, "Design code may only contain letters, numbers, dots, dashes and underscores.");
    }
    const colours = parseJsonField(body.colours, [], "Colour variations");
    if (!Array.isArray(colours) || colours.length > MAX_COLOURS) throw new HttpError(400, `Add up to ${MAX_COLOURS} colour variations.`);
    const cleanColours = colours.map((colour, index) => {
      const name = text(colour?.name, { max: 60, required: true, label: `Colour ${index + 1} name` });
      const hex = typeof colour?.hex === "string" ? colour.hex.trim().toLowerCase() : "";
      if (!/^#[0-9a-f]{6}$/.test(hex)) throw new HttpError(400, `Colour "${name}" needs a valid hex value like #1a2b3c.`);
      const rawCmyk = typeof colour?.cmyk === "string" ? colour.cmyk.trim().toUpperCase() : "";
      const valid = /^C(\d{1,3}) M(\d{1,3}) Y(\d{1,3}) K(\d{1,3})$/.exec(rawCmyk);
      if (rawCmyk && (!valid || valid.slice(1).some((value) => Number(value) > 100))) {
        throw new HttpError(400, `Colour "${name}" has an invalid CMYK value. Use the form C100 M70 Y0 K0.`);
      }
      return { name, hex, cmyk: rawCmyk || hexToCmyk(hex), source: colour?.source === "auto" ? "auto" : "manual" };
    });
    return {
      name: text(body.name, { max: 120, required: true, label: "Design name" }),
      code,
      description: text(body.description, { max: 2000, label: "Description" }),
      fabric: text(body.fabric, { max: 120, label: "Fabric" }),
      categoryId: positiveId(body.categoryId, "category"),
      typeId: body.typeId === undefined || body.typeId === "" || body.typeId === null ? null : positiveId(body.typeId, "jersey type"),
      featured: asBoolean(body.featured),
      published: body.published === undefined ? false : asBoolean(body.published),
      colours: cleanColours,
    };
  }

  // imageOrder: [{ kind: "existing", id, view } | { kind: "new", index, view }]
  function resolveImageOrder(body, files, existingImages) {
    const fallback = files.map((_file, index) => ({ kind: "new", index, view: index === 1 ? "back" : "front" }));
    const order = parseJsonField(body.imageOrder, existingImages.length ? null : fallback, "Image order");
    if (!Array.isArray(order)) throw new HttpError(400, "Image order is required when editing images.");
    const existingById = new Map(existingImages.map((image) => [image.id, image]));
    const usedExisting = new Set();
    const usedNew = new Set();
    const resolved = order.map((entry) => {
      const view = IMAGE_VIEWS.includes(entry?.view) ? entry.view : "other";
      if (entry?.kind === "existing") {
        const id = Number(entry.id);
        if (!existingById.has(id) || usedExisting.has(id)) throw new HttpError(400, "Image order references an unknown image.");
        usedExisting.add(id);
        return { kind: "existing", id, view };
      }
      if (entry?.kind === "new") {
        const index = Number(entry.index);
        if (!Number.isInteger(index) || !files[index] || usedNew.has(index)) throw new HttpError(400, "Image order references an unknown upload.");
        usedNew.add(index);
        return { kind: "new", file: files[index], view };
      }
      throw new HttpError(400, "Image order is not valid.");
    });
    if (usedNew.size !== files.length) throw new HttpError(400, "Every uploaded image must be included in the image order.");
    if (!resolved.length) throw new HttpError(400, "Add at least one jersey image.");
    if (resolved.length > MAX_IMAGES) throw new HttpError(400, `A design can have up to ${MAX_IMAGES} images.`);
    const removed = existingImages.filter((image) => !usedExisting.has(image.id));
    return { resolved, removed };
  }

  async function writeImagesAndColours(tx, designId, resolved, colours) {
    for (const [order, entry] of resolved.entries()) {
      if (entry.kind === "existing") {
        await tx.run("UPDATE design_images SET sort_order = ?, view = ? WHERE id = ? AND design_id = ?", [order, entry.view, entry.id, designId]);
      } else {
        await tx.run("INSERT INTO design_images (design_id, url, view, sort_order) VALUES (?, ?, ?, ?)", [
          designId, entry.file.url, entry.view, order,
        ]);
      }
    }
    await tx.run("DELETE FROM design_colours WHERE design_id = ?", [designId]);
    for (const [order, colour] of colours.entries()) {
      await tx.run("INSERT INTO design_colours (design_id, name, hex, cmyk, source, sort_order) VALUES (?, ?, ?, ?, ?, ?)", [designId, colour.name, colour.hex, colour.cmyk, colour.source, order]);
    }
    const cover = await tx.get("SELECT url FROM design_images WHERE design_id = ? ORDER BY sort_order, id LIMIT 1", [designId]);
    await tx.run("UPDATE designs SET image_url = ? WHERE id = ?", [cover?.url || "", designId]);
  }

  app.post("/api/designs", requireAdmin, uploadImages, asyncRoute(async (request, response) => {
    try {
      const fields = readDesignFields(request.body || {});
      const files = request.files || [];
      if (!files.length) throw new HttpError(400, "Upload at least one jersey image.");
      const { resolved } = resolveImageOrder(request.body, files, []);
      await persistUploads(request);
      const designId = await db.transaction(async (tx) => {
        const result = await tx.run(
          `INSERT INTO designs (name, code, category_id, type_id, description, fabric, image_url, is_featured, is_published)
           VALUES (?, ?, ?, ?, ?, ?, '', ?, ?)`,
          [fields.name, fields.code, fields.categoryId, fields.typeId, fields.description, fields.fabric, fields.featured, fields.published],
        );
        await writeImagesAndColours(tx, result.insertId, resolved, fields.colours);
        return result.insertId;
      });
      response.status(201).json(await findDesign(designId, { publishedOnly: false }));
    } catch (error) {
      await cleanupUploads(request);
      throw error;
    }
  }));

  app.put("/api/designs/:id", requireAdmin, uploadImages, asyncRoute(async (request, response) => {
    let removed = [];
    try {
      const id = positiveId(request.params.id, "design id");
      const fields = readDesignFields(request.body || {});
      const existing = await db.get("SELECT id FROM designs WHERE id = ?", [id]);
      if (!existing) throw new HttpError(404, "Design not found.");
      const existingImages = (await db.query("SELECT id, url FROM design_images WHERE design_id = ?", [id]))
        .map((image) => ({ id: Number(image.id), url: image.url }));
      const plan = resolveImageOrder(request.body, request.files || [], existingImages);
      removed = plan.removed;
      await persistUploads(request);
      await db.transaction(async (tx) => {
        await tx.run(
          `UPDATE designs SET name = ?, code = ?, category_id = ?, type_id = ?, description = ?, fabric = ?,
             is_featured = ?, is_published = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [fields.name, fields.code, fields.categoryId, fields.typeId, fields.description, fields.fabric, fields.featured, fields.published, id],
        );
        for (const image of removed) await tx.run("DELETE FROM design_images WHERE id = ?", [image.id]);
        await writeImagesAndColours(tx, id, plan.resolved, fields.colours);
      });
      await Promise.all(removed.map((image) => storage.remove(image.url)));
      response.json(await findDesign(id, { publishedOnly: false }));
    } catch (error) {
      await cleanupUploads(request);
      throw error;
    }
  }));

  app.patch("/api/designs/:id/status", requireAdmin, asyncRoute(async (request, response) => {
    const id = positiveId(request.params.id, "design id");
    const updates = [];
    const params = [];
    if (request.body?.published !== undefined) { updates.push("is_published = ?"); params.push(asBoolean(request.body.published)); }
    if (request.body?.featured !== undefined) { updates.push("is_featured = ?"); params.push(asBoolean(request.body.featured)); }
    if (!updates.length) throw new HttpError(400, "Nothing to update.");
    const result = await db.run(`UPDATE designs SET ${updates.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...params, id]);
    if (!result.affectedRows) throw new HttpError(404, "Design not found.");
    response.json(await findDesign(id, { publishedOnly: false }));
  }));

  app.delete("/api/designs/:id", requireAdmin, asyncRoute(async (request, response) => {
    const id = positiveId(request.params.id, "design id");
    const design = await db.get("SELECT id, image_url FROM designs WHERE id = ?", [id]);
    if (!design) throw new HttpError(404, "Design not found.");
    const images = await db.query("SELECT url FROM design_images WHERE design_id = ?", [id]);
    await db.transaction(async (tx) => {
      await tx.run("DELETE FROM design_images WHERE design_id = ?", [id]);
      await tx.run("DELETE FROM design_colours WHERE design_id = ?", [id]);
      await tx.run("UPDATE enquiries SET design_id = NULL WHERE design_id = ?", [id]);
      await tx.run("DELETE FROM designs WHERE id = ?", [id]);
    });
    const urls = new Set([...images.map((image) => image.url), design.image_url].filter(Boolean));
    await Promise.all([...urls].map((url) => storage.remove(url)));
    response.status(204).end();
  }));

  // ---------- Enquiries ----------
  app.post("/api/enquiries", enquiryLimiter, asyncRoute(async (request, response) => {
    const body = request.body || {};
    if (typeof body.website === "string" && body.website) {
      // Honeypot field filled in: likely a bot. Pretend success.
      response.status(201).json({ ok: true });
      return;
    }
    const name = text(body.name, { max: 120, required: true, label: "Name" });
    const email = text(body.email, { max: 160, label: "Email" });
    const phone = text(body.phone, { max: 40, label: "Phone" });
    const organisation = text(body.organisation, { max: 160, label: "Team or organisation" });
    const message = text(body.message, { max: 2000, required: true, label: "Message" });
    if (!email && !phone) throw new HttpError(400, "Add an email address or phone number so we can reply.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
    if (phone && !/^[+\d][\d\s()-]{5,}$/.test(phone)) throw new HttpError(400, "Enter a valid phone number.");
    let quantity = null;
    if (body.quantity !== undefined && body.quantity !== "" && body.quantity !== null) {
      quantity = Number(body.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) throw new HttpError(400, "Quantity must be a whole number.");
    }
    let designId = null;
    let designLabel = "";
    if (body.designId) {
      const design = await db.get("SELECT id, name, code FROM designs WHERE id = ? AND is_published = 1", [positiveId(body.designId, "design")]);
      if (design) {
        designId = Number(design.id);
        designLabel = `${design.name} (${design.code})`;
      }
    }
    const result = await db.run(
      `INSERT INTO enquiries (design_id, design_label, name, email, phone, organisation, quantity, message)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [designId, designLabel, name, email, phone, organisation, quantity, message],
    );
    response.status(201).json({ ok: true, id: result.insertId });
  }));

  app.get("/api/admin/enquiries", requireAdmin, asyncRoute(async (_request, response) => {
    const rows = await db.query(
      `SELECT id, design_id, design_label, name, email, phone, organisation, quantity, message, status, created_at
       FROM enquiries ORDER BY created_at DESC, id DESC`,
    );
    response.json(rows.map((row) => ({
      id: Number(row.id),
      designId: row.design_id === null ? null : Number(row.design_id),
      design: row.design_label,
      name: row.name,
      email: row.email,
      phone: row.phone,
      organisation: row.organisation,
      quantity: row.quantity === null ? null : Number(row.quantity),
      message: row.message,
      status: row.status,
      createdAt: toIsoTimestamp(row.created_at),
    })));
  }));

  app.patch("/api/admin/enquiries/:id", requireAdmin, asyncRoute(async (request, response) => {
    const id = positiveId(request.params.id, "enquiry id");
    const status = request.body?.status;
    if (!ENQUIRY_STATUSES.includes(status)) throw new HttpError(400, "Invalid enquiry status.");
    const result = await db.run("UPDATE enquiries SET status = ? WHERE id = ?", [status, id]);
    if (!result.affectedRows) throw new HttpError(404, "Enquiry not found.");
    response.json({ id, status });
  }));

  app.delete("/api/admin/enquiries/:id", requireAdmin, asyncRoute(async (request, response) => {
    const id = positiveId(request.params.id, "enquiry id");
    const result = await db.run("DELETE FROM enquiries WHERE id = ?", [id]);
    if (!result.affectedRows) throw new HttpError(404, "Enquiry not found.");
    response.status(204).end();
  }));

  app.use("/api", (_request, _response, next) => next(new HttpError(404, "API route not found.")));

  // ---------- Frontend (production build) ----------
  if (distDirectory && existsSync(path.join(distDirectory, "index.html"))) {
    app.use(express.static(distDirectory, { index: false, maxAge: "1h" }));
    app.get("/{*splat}", (_request, response) => response.sendFile(path.join(distDirectory, "index.html")));
  }

  // ---------- Errors ----------
  // eslint-disable-next-line no-unused-vars
  app.use((error, request, response, _next) => {
    if (error instanceof multer.MulterError) {
      const messages = {
        LIMIT_FILE_SIZE: `Each image must be ${MAX_IMAGE_BYTES / 1024 / 1024} MB or smaller.`,
        LIMIT_FILE_COUNT: `Upload up to ${MAX_IMAGES} images at a time.`,
        LIMIT_UNEXPECTED_FILE: "Unexpected file field.",
      };
      response.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: messages[error.code] || error.message });
      return;
    }
    if (error.status && error.status < 500 && !error.dbCode) {
      response.status(error.status).json({ error: error.expose === false ? "Bad request." : error.message });
      return;
    }
    if (error.dbCode === "DUPLICATE") {
      const what = request.path.includes("/designs") ? "That design code is already in use." : "That name is already in use.";
      response.status(409).json({ error: what });
      return;
    }
    if (error.dbCode === "FOREIGN_KEY") {
      response.status(400).json({ error: "Select an existing category and jersey type." });
      return;
    }
    if (error.code === "ENOENT" && request.path.startsWith("/uploads")) {
      response.status(404).end();
      return;
    }
    console.error(error);
    response.status(500).json({ error: "The server could not complete this request." });
  });

  return app;
}
