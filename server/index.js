import path from "node:path";
import { mkdir } from "node:fs/promises";
import { root, uploadDirectory } from "./config.js";
import { createDatabase } from "./db.js";
import { runMigrations } from "./migrations.js";
import { seedBase } from "./seed.js";
import { createApp } from "./app.js";
import { createStorage } from "./storage.js";

const port = Number(process.env.PORT || 3000);

let db;
let storage;
try {
  db = await createDatabase(process.env, root);
  await runMigrations(db, { log: (message) => console.log(`[db] ${message}`) });
  await seedBase(db);
  await mkdir(uploadDirectory(), { recursive: true });
  storage = createStorage(process.env, uploadDirectory());
  await storage.init();
} catch (error) {
  console.error(`Could not start the database: ${error.message}`);
  if (error.code === "ECONNREFUSED") console.error("Is MySQL running and are DB_HOST/DB_PORT correct?");
  process.exit(1);
}

let app;
try {
  app = createApp({
    db,
    storage,
    uploadDirectory: uploadDirectory(),
    distDirectory: process.env.NODE_ENV === "production" ? path.join(root, "dist") : null,
  });
} catch (error) {
  console.error(error.message);
  await db.close();
  process.exit(1);
}

const server = app.listen(port, () => {
  console.log(`Sublimatique API listening on http://localhost:${port} (database: ${db.driver || db.dialect}, images: ${storage.kind})`);
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close();
  await db.close();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
