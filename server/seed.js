import { randomUUID } from "node:crypto";
import { jerseySvg, demoDesigns } from "./demo-art.js";

export const defaultJerseyTypes = [
  "Football",
  "Futsal",
  "Basketball",
  "Esports",
  "Running",
  "Cycling",
  "Volleyball",
  "Badminton",
  "Corporate",
  "Others",
];

export const defaultCategories = [
  "Club & Team",
  "School & University",
  "Corporate & Event",
  "Tournament",
  "Retro Classics",
  "Premium Signature",
];

function insertIgnore(db) {
  return db.dialect === "mysql" ? "INSERT IGNORE" : "INSERT OR IGNORE";
}

// Base reference data. Only fills empty tables, so renamed or deleted
// categories/types are not recreated on every restart.
export async function seedBase(db, { force = false } = {}) {
  const typeCount = Number((await db.get("SELECT COUNT(*) AS count FROM jersey_types")).count);
  if (force || typeCount === 0) {
    for (const [index, name] of defaultJerseyTypes.entries()) {
      await db.run(`${insertIgnore(db)} INTO jersey_types (name, sort_order) VALUES (?, ?)`, [name, index]);
    }
  }
  const categoryCount = Number((await db.get("SELECT COUNT(*) AS count FROM categories")).count);
  if (force || categoryCount === 0) {
    for (const name of defaultCategories) {
      await db.run(`${insertIgnore(db)} INTO categories (name) VALUES (?)`, [name]);
    }
  }
}

// Optional demo designs with generated mockups. Safe to run more than once:
// designs whose code already exists are skipped.
export async function seedDemo(db, storage) {
  await seedBase(db, { force: true });
  let created = 0;
  for (const [index, demo] of demoDesigns.entries()) {
    const existing = await db.get("SELECT id FROM designs WHERE code = ?", [demo.code]);
    if (existing) continue;
    const type = await db.get("SELECT id FROM jersey_types WHERE name = ?", [demo.type]);
    const category = await db.get("SELECT id FROM categories WHERE name = ?", [demo.category]);
    const files = [];
    for (const view of ["front", "back"]) {
      const fileName = `${randomUUID()}.svg`;
      const svg = jerseySvg({ view, pattern: demo.pattern, colours: demo.colours, number: String(7 + index * 3), seed: index + 11 });
      files.push({ view, url: await storage.saveBuffer(Buffer.from(svg), fileName, "image/svg+xml") });
    }
    await db.transaction(async (tx) => {
      const result = await tx.run(
        `INSERT INTO designs (name, code, category_id, type_id, description, fabric, image_url, is_featured, is_published)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [demo.name, demo.code, category.id, type?.id ?? null, demo.description, demo.fabric, files[0].url, index < 4, true],
      );
      for (const [order, file] of files.entries()) {
        await tx.run("INSERT INTO design_images (design_id, url, view, sort_order) VALUES (?, ?, ?, ?)", [result.insertId, file.url, file.view, order]);
      }
      for (const [order, [name, hex]] of demo.palette.entries()) {
        await tx.run("INSERT INTO design_colours (design_id, name, hex, sort_order) VALUES (?, ?, ?, ?)", [result.insertId, name, hex, order]);
      }
    });
    created += 1;
  }
  return created;
}
