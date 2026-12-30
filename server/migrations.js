// Versioned schema migrations. Each migration runs once and is recorded in the
// schema_migrations table. Migrations are written to be safe to re-run against
// databases created by the original server/schema.sql (MySQL), so existing
// data is preserved.

function types(db) {
  const mysql = db.dialect === "mysql";
  const pg = db.dialect === "postgres";
  return {
    pk: mysql ? "INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY" : pg ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT",
    fk: mysql ? "INT UNSIGNED" : "INTEGER",
    timestamp: mysql ? "TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP" : pg ? "TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP" : "TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP",
    updatedTimestamp: mysql
      ? "TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"
      : pg ? "TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP" : "TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP",
    bool: mysql ? "BOOLEAN" : "INTEGER",
    text: "TEXT",
    tableOptions: mysql ? " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci" : "",
  };
}

async function addColumnIfMissing(db, table, column, definition) {
  if (!(await db.hasColumn(table, column))) {
    await db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export const migrations = [
  {
    id: "001_initial_catalog",
    async up(db) {
      const t = types(db);
      await db.run(`CREATE TABLE IF NOT EXISTS categories (
        id ${t.pk},
        name VARCHAR(80) NOT NULL UNIQUE,
        created_at ${t.timestamp}
      )${t.tableOptions}`);

      await db.run(`CREATE TABLE IF NOT EXISTS designs (
        id ${t.pk},
        name VARCHAR(120) NOT NULL,
        code VARCHAR(40) NOT NULL UNIQUE,
        category_id ${t.fk} NOT NULL,
        description VARCHAR(500) NOT NULL DEFAULT '',
        image_url VARCHAR(255) NOT NULL DEFAULT '',
        is_featured ${t.bool} NOT NULL DEFAULT 0,
        is_published ${t.bool} NOT NULL DEFAULT 1,
        created_at ${t.timestamp},
        updated_at ${t.updatedTimestamp},
        CONSTRAINT fk_designs_category FOREIGN KEY (category_id) REFERENCES categories(id)
          ON UPDATE CASCADE ON DELETE RESTRICT
      )${t.tableOptions}`);

      // Databases created by older versions may lack these flags.
      await addColumnIfMissing(db, "designs", "is_featured", `${t.bool} NOT NULL DEFAULT 0`);
      await addColumnIfMissing(db, "designs", "is_published", `${t.bool} NOT NULL DEFAULT 1`);
    },
  },
  {
    id: "002_jersey_types_gallery_colours",
    async up(db) {
      const t = types(db);
      await db.run(`CREATE TABLE IF NOT EXISTS jersey_types (
        id ${t.pk},
        name VARCHAR(60) NOT NULL UNIQUE,
        sort_order INT NOT NULL DEFAULT 0,
        created_at ${t.timestamp}
      )${t.tableOptions}`);

      if (!(await db.hasColumn("designs", "type_id"))) {
        if (db.dialect === "mysql") {
          await db.run("ALTER TABLE designs ADD COLUMN type_id INT UNSIGNED NULL");
          await db.run(`ALTER TABLE designs ADD CONSTRAINT fk_designs_type FOREIGN KEY (type_id)
            REFERENCES jersey_types(id) ON UPDATE CASCADE ON DELETE SET NULL`);
        } else {
          await db.run("ALTER TABLE designs ADD COLUMN type_id INTEGER NULL REFERENCES jersey_types(id) ON DELETE SET NULL");
        }
      }
      await addColumnIfMissing(db, "designs", "fabric", "VARCHAR(120) NOT NULL DEFAULT ''");
      if (db.dialect === "mysql") {
        // Allow longer product descriptions.
        await db.run("ALTER TABLE designs MODIFY description TEXT NOT NULL");
      } else if (db.dialect === "postgres") {
        await db.run("ALTER TABLE designs ALTER COLUMN description TYPE TEXT");
      }

      await db.run(`CREATE TABLE IF NOT EXISTS design_images (
        id ${t.pk},
        design_id ${t.fk} NOT NULL,
        url VARCHAR(255) NOT NULL,
        view VARCHAR(20) NOT NULL DEFAULT 'front',
        sort_order INT NOT NULL DEFAULT 0,
        created_at ${t.timestamp},
        CONSTRAINT fk_design_images_design FOREIGN KEY (design_id) REFERENCES designs(id) ON DELETE CASCADE
      )${t.tableOptions}`);

      await db.run(`CREATE TABLE IF NOT EXISTS design_colours (
        id ${t.pk},
        design_id ${t.fk} NOT NULL,
        name VARCHAR(60) NOT NULL,
        hex CHAR(7) NOT NULL,
        sort_order INT NOT NULL DEFAULT 0,
        CONSTRAINT fk_design_colours_design FOREIGN KEY (design_id) REFERENCES designs(id) ON DELETE CASCADE
      )${t.tableOptions}`);

      await db.run(`CREATE TABLE IF NOT EXISTS enquiries (
        id ${t.pk},
        design_id ${t.fk} NULL,
        design_label VARCHAR(200) NOT NULL DEFAULT '',
        name VARCHAR(120) NOT NULL,
        email VARCHAR(160) NOT NULL DEFAULT '',
        phone VARCHAR(40) NOT NULL DEFAULT '',
        organisation VARCHAR(160) NOT NULL DEFAULT '',
        quantity INT NULL,
        message ${t.text} NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'new',
        created_at ${t.timestamp},
        CONSTRAINT fk_enquiries_design FOREIGN KEY (design_id) REFERENCES designs(id) ON DELETE SET NULL
      )${t.tableOptions}`);

      if (db.dialect !== "mysql") {
        await db.run("CREATE INDEX IF NOT EXISTS idx_designs_created_at ON designs(created_at)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_designs_category ON designs(category_id)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_designs_type ON designs(type_id)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_design_images_design ON design_images(design_id, sort_order)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_design_colours_design ON design_colours(design_id, sort_order)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_enquiries_created ON enquiries(created_at)");
      }

      // Move existing single images into the gallery table.
      const legacy = await db.query(
        `SELECT d.id, d.image_url FROM designs d
         WHERE d.image_url <> '' AND NOT EXISTS (SELECT 1 FROM design_images i WHERE i.design_id = d.id)`,
      );
      for (const row of legacy) {
        await db.run("INSERT INTO design_images (design_id, url, view, sort_order) VALUES (?, ?, 'front', 0)", [row.id, row.image_url]);
      }
    },
  },
  {
    id: "003_colour_cmyk_source",
    async up(db) {
      await addColumnIfMissing(db, "design_colours", "cmyk", "VARCHAR(30) NOT NULL DEFAULT ''");
      await addColumnIfMissing(db, "design_colours", "source", "VARCHAR(10) NOT NULL DEFAULT 'manual'");
    },
  },
];

export async function runMigrations(db, { log = () => {} } = {}) {
  await db.run(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id VARCHAR(100) NOT NULL PRIMARY KEY,
    applied_at ${types(db).timestamp}
  )${types(db).tableOptions}`);
  const appliedRows = await db.query("SELECT id FROM schema_migrations");
  const applied = new Set(appliedRows.map((row) => row.id));
  const ran = [];
  for (const migration of migrations) {
    if (applied.has(migration.id)) continue;
    log(`Applying migration ${migration.id}`);
    if (db.dialect === "sqlite") {
      await db.transaction(async (tx) => {
        // Schema checks must run inside the same transaction to see uncommitted changes.
        const hasColumn = async (table, column) => {
          if (!/^[a-z_]+$/.test(table)) throw new Error("Invalid table name.");
          return (await tx.query(`PRAGMA table_info(${table})`)).some((row) => row.name === column);
        };
        const hasTable = async (name) =>
          Number((await tx.get("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = ?", [name])).count) > 0;
        await migration.up({ ...tx, dialect: db.dialect, hasColumn, hasTable });
        await tx.run("INSERT INTO schema_migrations (id) VALUES (?)", [migration.id]);
      });
    } else {
      // MySQL DDL commits implicitly, so each step is written to be re-runnable.
      await migration.up(db);
      await db.run("INSERT INTO schema_migrations (id) VALUES (?)", [migration.id]);
    }
    ran.push(migration.id);
  }
  return ran;
}
