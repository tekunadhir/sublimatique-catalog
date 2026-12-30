// Database access layer.
//
// Two drivers share one small interface so the rest of the server never has to
// care which database is in use:
//   - "mysql"  : production database (mysql2 connection pool)
//   - "sqlite" : zero-install local database stored in a single file, using
//                Node's built-in node:sqlite module (Node 22.13+)
//   - "turso"  : hosted SQLite (free tier, no card) over HTTP — same SQL as sqlite
//   - "postgres": PostgreSQL, e.g. Supabase's free database (DATABASE_URL)
//
// Interface:
//   db.dialect                  "mysql" | "sqlite"
//   db.query(sql, params)       -> rows[]
//   db.get(sql, params)         -> first row | undefined
//   db.run(sql, params)         -> { insertId, affectedRows }
//   db.transaction(async tx => ...)  tx has query/get/run
//   db.hasTable(name), db.hasColumn(table, column)
//   db.close()
//
// Errors raised by either driver are tagged with `error.dbCode`:
//   "DUPLICATE"   unique constraint violated
//   "FOREIGN_KEY" foreign key constraint violated
import path from "node:path";
import { mkdirSync } from "node:fs";

function normaliseParams(params = []) {
  return params.map((value) => {
    if (value === undefined) return null;
    if (typeof value === "boolean") return value ? 1 : 0;
    if (value instanceof Date) return value.toISOString().slice(0, 19).replace("T", " ");
    return value;
  });
}

function tagError(error) {
  const message = String(error?.message || "");
  if (error?.code === "ER_DUP_ENTRY" || message.includes("UNIQUE constraint failed")) {
    error.dbCode = "DUPLICATE";
  } else if (
    ["ER_NO_REFERENCED_ROW_2", "ER_ROW_IS_REFERENCED_2", "ER_NO_REFERENCED_ROW", "ER_ROW_IS_REFERENCED"].includes(error?.code) ||
    message.includes("FOREIGN KEY constraint failed")
  ) {
    error.dbCode = "FOREIGN_KEY";
  }
  return error;
}

async function createMysql(config) {
  const { default: mysql } = await import("mysql2/promise");
  const pool = mysql.createPool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    waitForConnections: true,
    connectionLimit: 10,
    charset: "utf8mb4",
    timezone: "Z",
    dateStrings: false,
  });
  pool.on("connection", (connection) => {
    connection.query("SET time_zone = '+00:00'");
  });

  function wrap(executor) {
    return {
      async query(sql, params) {
        try {
          const [rows] = await executor.query(sql, normaliseParams(params));
          return rows;
        } catch (error) {
          throw tagError(error);
        }
      },
      async get(sql, params) {
        const rows = await this.query(sql, params);
        return rows[0];
      },
      async run(sql, params) {
        try {
          const [result] = await executor.query(sql, normaliseParams(params));
          return { insertId: result.insertId, affectedRows: result.affectedRows };
        } catch (error) {
          throw tagError(error);
        }
      },
    };
  }

  const base = wrap(pool);
  return {
    dialect: "mysql",
    ...base,
    async transaction(work) {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const result = await work(wrap(connection));
        await connection.commit();
        return result;
      } catch (error) {
        await connection.rollback().catch(() => {});
        throw tagError(error);
      } finally {
        connection.release();
      }
    },
    async hasTable(name) {
      const row = await base.get(
        "SELECT COUNT(*) AS count FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
        [name],
      );
      return Number(row.count) > 0;
    },
    async hasColumn(table, column) {
      const row = await base.get(
        `SELECT COUNT(*) AS count FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [table, column],
      );
      return Number(row.count) > 0;
    },
    async close() {
      await pool.end();
    },
  };
}

async function createSqlite(config) {
  // node:sqlite prints an "experimental" warning on load; it is stable enough
  // for this use and the warning only adds noise to the server log.
  const originalEmitWarning = process.emitWarning;
  process.emitWarning = function emitWarning(warning, ...rest) {
    if (String(warning?.message || warning).includes("SQLite")) return;
    return originalEmitWarning.call(process, warning, ...rest);
  };
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import("node:sqlite"));
  } catch {
    throw new Error(
      `DB_CLIENT=sqlite needs Node.js 22.13 or newer (found ${process.version}). ` +
      "Upgrade Node.js or set DB_CLIENT=mysql.",
    );
  }

  mkdirSync(path.dirname(config.file), { recursive: true });
  const database = new DatabaseSync(config.file);
  database.exec("PRAGMA journal_mode = WAL;");
  database.exec("PRAGMA foreign_keys = ON;");
  database.exec("PRAGMA busy_timeout = 5000;");

  const executor = {
    async query(sql, params) {
      try {
        return database.prepare(sql).all(...normaliseParams(params));
      } catch (error) {
        throw tagError(error);
      }
    },
    async get(sql, params) {
      try {
        return database.prepare(sql).get(...normaliseParams(params));
      } catch (error) {
        throw tagError(error);
      }
    },
    async run(sql, params) {
      try {
        const result = database.prepare(sql).run(...normaliseParams(params));
        return { insertId: Number(result.lastInsertRowid), affectedRows: Number(result.changes) };
      } catch (error) {
        throw tagError(error);
      }
    },
  };

  // SQLite has a single connection, so transactions are serialised.
  let queue = Promise.resolve();
  return {
    dialect: "sqlite",
    ...executor,
    transaction(work) {
      const next = queue.then(async () => {
        database.exec("BEGIN IMMEDIATE");
        try {
          const result = await work(executor);
          database.exec("COMMIT");
          return result;
        } catch (error) {
          try { database.exec("ROLLBACK"); } catch { /* already rolled back */ }
          throw tagError(error);
        }
      });
      queue = next.catch(() => {});
      return next;
    },
    async hasTable(name) {
      const row = await executor.get("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = ?", [name]);
      return Number(row.count) > 0;
    },
    async hasColumn(table, column) {
      if (!/^[a-z_]+$/.test(table)) throw new Error("Invalid table name.");
      const rows = await executor.query(`PRAGMA table_info(${table})`);
      return rows.some((row) => row.name === column);
    },
    async close() {
      await queue;
      database.close();
    },
  };
}

// Turso (hosted libSQL/SQLite) over its HTTP API, using fetch only.
async function createTurso(config) {
  const base = config.url.replace(/^libsql:\/\//, "https://").replace(/\/$/, "");
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${config.token}` };

  const encode = (value) => {
    if (value === null) return { type: "null" };
    if (typeof value === "number") return Number.isInteger(value) ? { type: "integer", value: String(value) } : { type: "float", value };
    if (typeof value === "bigint") return { type: "integer", value: value.toString() };
    if (Buffer.isBuffer(value)) return { type: "blob", base64: value.toString("base64") };
    return { type: "text", value: String(value) };
  };
  const decode = (cell) => {
    if (!cell || cell.type === "null") return null;
    if (cell.type === "integer") return Number(cell.value);
    if (cell.type === "float") return Number(cell.value);
    if (cell.type === "blob") return Buffer.from(cell.base64 || "", "base64");
    return cell.value;
  };

  async function pipeline(requests, baton) {
    let response;
    try {
      response = await fetch(`${base}/v2/pipeline`, {
        method: "POST",
        headers,
        body: JSON.stringify(baton ? { baton, requests } : { requests }),
      });
    } catch (error) {
      throw new Error(`Cannot reach Turso database: ${error.message}`);
    }
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`Turso request failed (${response.status}): ${text.slice(0, 200)}`);
    }
    const body = await response.json();
    for (const result of body.results || []) {
      if (result.type === "error") {
        const error = new Error(result.error?.message || "Turso query failed.");
        error.code = result.error?.code;
        throw tagError(error);
      }
    }
    return body;
  }

  const statement = (sql, params) => ({ type: "execute", stmt: { sql, args: normaliseParams(params).map(encode) } });
  const pragma = { type: "execute", stmt: { sql: "PRAGMA foreign_keys = ON" } };

  function toResult(result) {
    const r = result.response.result;
    const names = r.cols.map((col) => col.name);
    return {
      rows: r.rows.map((row) => Object.fromEntries(row.map((cell, i) => [names[i], decode(cell)]))),
      affectedRows: Number(r.affected_row_count || 0),
      insertId: r.last_insert_rowid === null || r.last_insert_rowid === undefined ? 0 : Number(r.last_insert_rowid),
    };
  }

  function executor(getBaton, setBaton) {
    async function exec(sql, params) {
      const baton = getBaton?.();
      const requests = baton ? [statement(sql, params)] : [pragma, statement(sql, params), { type: "close" }];
      const body = await pipeline(requests, baton);
      setBaton?.(body.baton);
      return toResult(body.results[baton ? 0 : 1]);
    }
    return {
      async query(sql, params) { return (await exec(sql, params)).rows; },
      async get(sql, params) { return (await exec(sql, params)).rows[0]; },
      async run(sql, params) {
        const { insertId, affectedRows } = await exec(sql, params);
        return { insertId, affectedRows };
      },
    };
  }

  const base_executor = executor();
  let queue = Promise.resolve();
  return {
    dialect: "sqlite",
    driver: "turso",
    ...base_executor,
    transaction(work) {
      const next = queue.then(async () => {
        const begin = await pipeline([pragma, { type: "execute", stmt: { sql: "BEGIN IMMEDIATE" } }]);
        let baton = begin.baton;
        const tx = executor(() => baton, (value) => { baton = value; });
        try {
          const result = await work(tx);
          await pipeline([{ type: "execute", stmt: { sql: "COMMIT" } }, { type: "close" }], baton);
          return result;
        } catch (error) {
          await pipeline([{ type: "execute", stmt: { sql: "ROLLBACK" } }, { type: "close" }], baton).catch(() => {});
          throw tagError(error);
        }
      });
      queue = next.catch(() => {});
      return next;
    },
    async hasTable(name) {
      const row = await base_executor.get("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = ?", [name]);
      return Number(row.count) > 0;
    },
    async hasColumn(table, column) {
      if (!/^[a-z_]+$/.test(table)) throw new Error("Invalid table name.");
      const rows = await base_executor.query(`PRAGMA table_info(${table})`);
      return rows.some((row) => row.name === column);
    },
    async close() {
      await queue;
    },
  };
}

// PostgreSQL (e.g. Supabase free database) via the built-in client in pg-client.js.
function toPostgresSql(sql) {
  let text = sql.trim();
  let ignore = false;
  if (/^INSERT OR IGNORE INTO/i.test(text)) {
    text = text.replace(/^INSERT OR IGNORE INTO/i, "INSERT INTO");
    ignore = true;
  }
  // ? -> $1, $2 … (outside single-quoted strings)
  let index = 0;
  let out = "";
  let quoted = false;
  for (const char of text) {
    if (char === "'") quoted = !quoted;
    if (char === "?" && !quoted) {
      index += 1;
      out += `$${index}`;
    } else {
      out += char;
    }
  }
  if (ignore) out += " ON CONFLICT DO NOTHING";
  // Every app table has an "id" primary key except schema_migrations.
  if (/^INSERT/i.test(out) && !/schema_migrations/i.test(out) && !/RETURNING/i.test(out)) out += " RETURNING id";
  return out;
}

async function createPostgres(config) {
  const { createPool } = await import("./pg-client.js");
  const pool = createPool(config.url, { max: 4 });

  function wrap(run) {
    const exec = async (sql, params) => {
      try {
        return await run(toPostgresSql(sql), normaliseParams(params));
      } catch (error) {
        if (error.code === "23505") error.dbCode = "DUPLICATE";
        else if (error.code === "23503") error.dbCode = "FOREIGN_KEY";
        throw error;
      }
    };
    return {
      async query(sql, params) { return (await exec(sql, params)).rows; },
      async get(sql, params) { return (await exec(sql, params)).rows[0]; },
      async run(sql, params) {
        const result = await exec(sql, params);
        return { insertId: result.rows[0]?.id ?? 0, affectedRows: result.affectedRows };
      },
    };
  }

  const base = wrap((sql, params) => pool.query(sql, params));
  return {
    dialect: "postgres",
    driver: "postgres",
    ...base,
    transaction(work) {
      return pool.withConnection(async (connection) => {
        await connection.query("BEGIN");
        try {
          const result = await work(wrap((sql, params) => connection.query(sql, params)));
          await connection.query("COMMIT");
          return result;
        } catch (error) {
          await connection.query("ROLLBACK").catch(() => {});
          throw error;
        }
      });
    },
    async hasTable(name) {
      const row = await base.get("SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ?", [name]);
      return Number(row.count) > 0;
    },
    async hasColumn(table, column) {
      const row = await base.get(
        "SELECT COUNT(*) AS count FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? AND column_name = ?",
        [table, column],
      );
      return Number(row.count) > 0;
    },
    async close() {
      await pool.end();
    },
  };
}

export async function createDatabase(env = process.env, root = process.cwd()) {
  const client = (env.DB_CLIENT || "sqlite").toLowerCase();
  if (client === "mysql") {
    for (const name of ["DB_HOST", "DB_USER", "DB_PASSWORD"]) {
      if (env[name] === undefined || env[name] === "") {
        throw new Error(`Missing required environment variable for MySQL: ${name}`);
      }
    }
    return createMysql({
      host: env.DB_HOST,
      port: Number(env.DB_PORT || 3306),
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      database: env.DB_NAME || "sublimatique",
    });
  }
  if (client === "sqlite") {
    const file = path.resolve(root, env.SQLITE_FILE || "data/sublimatique.db");
    return createSqlite({ file });
  }
  if (client === "turso") {
    if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) {
      throw new Error("DB_CLIENT=turso needs TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.");
    }
    return createTurso({ url: env.TURSO_DATABASE_URL, token: env.TURSO_AUTH_TOKEN });
  }
  if (client === "postgres" || client === "supabase") {
    if (!env.DATABASE_URL) throw new Error("DB_CLIENT=postgres needs DATABASE_URL (postgresql://user:password@host:5432/postgres).");
    return createPostgres({ url: env.DATABASE_URL });
  }
  throw new Error(`Unsupported DB_CLIENT "${client}". Use "sqlite", "postgres", "turso" or "mysql".`);
}

// Convert database timestamps (MySQL Date objects or SQLite "YYYY-MM-DD HH:MM:SS"
// UTC strings) into ISO 8601 strings for the API.
export function toIsoTimestamp(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(text)) return `${text.replace(" ", "T")}Z`;
  return text;
}
