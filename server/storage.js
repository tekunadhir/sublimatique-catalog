// Image storage. Two backends with one interface:
//   - "local"    (default): files in UPLOAD_DIR, served at /uploads/<file>
//   - "supabase": Supabase Storage public bucket (free tier, no card), for
//                 hosts whose disk is wiped on restart (e.g. Render free)
//
//   storage.kind
//   storage.tempDirectory              where multer writes incoming files
//   await storage.saveUpload(file)     -> public URL (file = multer file object)
//   await storage.saveBuffer(buffer, fileName, contentType) -> public URL
//   await storage.remove(url)          deletes a stored file (ignores unknown URLs)
//   await storage.init()               creates the bucket if needed
//   await storage.keepAlive()          light request so free projects don't pause
import path from "node:path";
import os from "node:os";
import { mkdir, readFile, rename, unlink, writeFile, copyFile } from "node:fs/promises";

async function removeLocal(filePath) {
  try {
    await unlink(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") console.error(`Could not remove ${filePath}:`, error.message);
  }
}

function createLocalStorage(uploadDirectory) {
  function managedPath(url) {
    if (!url) return null;
    const pathname = new URL(url, "http://local").pathname;
    if (!pathname.startsWith("/uploads/")) return null;
    const basename = path.basename(decodeURIComponent(pathname));
    if (!basename || basename === "." || basename === "..") return null;
    return path.join(uploadDirectory, basename);
  }
  return {
    kind: "local",
    tempDirectory: uploadDirectory,
    publicOrigin: null,
    async init() {
      await mkdir(uploadDirectory, { recursive: true });
    },
    async saveUpload(file) {
      // multer already wrote the file into the upload directory
      if (path.dirname(file.path) !== uploadDirectory) {
        await rename(file.path, path.join(uploadDirectory, file.filename)).catch(async () => {
          await copyFile(file.path, path.join(uploadDirectory, file.filename));
          await removeLocal(file.path);
        });
      }
      return `/uploads/${file.filename}`;
    },
    async saveBuffer(buffer, fileName) {
      await mkdir(uploadDirectory, { recursive: true });
      await writeFile(path.join(uploadDirectory, fileName), buffer);
      return `/uploads/${fileName}`;
    },
    async remove(url) {
      const filePath = managedPath(url);
      if (filePath) await removeLocal(filePath);
    },
    async keepAlive() {},
  };
}

function createSupabaseStorage({ url, key, bucket }) {
  const base = url.replace(/\/$/, "");
  const publicPrefix = `${base}/storage/v1/object/public/${bucket}/`;
  const auth = { Authorization: `Bearer ${key}`, apikey: key };
  const tempDirectory = path.join(os.tmpdir(), "sublimatique-uploads");

  async function call(method, endpoint, { body, headers = {}, okStatuses = [] } = {}) {
    let response;
    try {
      response = await fetch(`${base}/storage/v1/${endpoint}`, { method, headers: { ...auth, ...headers }, body });
    } catch (error) {
      throw new Error(`Cannot reach Supabase Storage: ${error.message}`);
    }
    if (!response.ok && !okStatuses.includes(response.status)) {
      const text = await response.text().catch(() => "");
      throw new Error(`Supabase Storage ${method} ${endpoint} failed (${response.status}): ${text.slice(0, 200)}`);
    }
    return response;
  }

  async function upload(buffer, fileName, contentType) {
    await call("POST", `object/${bucket}/${encodeURIComponent(fileName)}`, {
      body: buffer,
      headers: { "Content-Type": contentType, "x-upsert": "false", "cache-control": "max-age=604800" },
    });
    return publicPrefix + encodeURIComponent(fileName);
  }

  return {
    kind: "supabase",
    tempDirectory,
    publicOrigin: new URL(base).origin,
    async init() {
      await mkdir(tempDirectory, { recursive: true });
      const existing = await call("GET", `bucket/${bucket}`, { okStatuses: [400, 404] });
      if (existing.ok) return;
      await call("POST", "bucket", {
        body: JSON.stringify({ id: bucket, name: bucket, public: true }),
        headers: { "Content-Type": "application/json" },
        okStatuses: [409],
      });
    },
    async saveUpload(file) {
      try {
        return await upload(await readFile(file.path), file.filename, file.mimetype);
      } finally {
        await removeLocal(file.path);
      }
    },
    async saveBuffer(buffer, fileName, contentType) {
      return upload(buffer, fileName, contentType);
    },
    async remove(url) {
      if (!url || !url.startsWith(publicPrefix)) return;
      const name = decodeURIComponent(url.slice(publicPrefix.length));
      await call("DELETE", `object/${bucket}`, {
        body: JSON.stringify({ prefixes: [name] }),
        headers: { "Content-Type": "application/json" },
      }).catch((error) => console.error(error.message));
    },
    async keepAlive() {
      await call("POST", `object/list/${bucket}`, {
        body: JSON.stringify({ prefix: "", limit: 1 }),
        headers: { "Content-Type": "application/json" },
      });
    },
  };
}

export function createStorage(env, uploadDirectory) {
  const kind = (env.STORAGE || "local").toLowerCase();
  if (kind === "supabase") {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) {
      throw new Error("STORAGE=supabase needs SUPABASE_URL and SUPABASE_SERVICE_KEY.");
    }
    return createSupabaseStorage({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY, bucket: env.SUPABASE_BUCKET || "jerseys" });
  }
  if (kind !== "local") throw new Error(`Unsupported STORAGE "${kind}". Use "local" or "supabase".`);
  return createLocalStorage(uploadDirectory);
}
