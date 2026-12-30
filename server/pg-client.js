// Minimal PostgreSQL client (wire protocol v3) with no dependencies.
// Supports TLS (sslmode=require), SCRAM-SHA-256 / MD5 / cleartext auth,
// parameterised queries (extended protocol, text format) and a small pool.
// Enough for this app's needs; works with Supabase, Neon and plain Postgres.
import net from "node:net";
import tls from "node:tls";
import crypto from "node:crypto";

const TYPE_PARSERS = {
  16: (v) => v === "t", // bool
  20: Number, // int8
  21: Number, // int2
  23: Number, // int4
  26: Number, // oid
  700: Number, // float4
  701: Number, // float8
  1700: Number, // numeric
  1114: (v) => new Date(`${v.replace(" ", "T")}Z`), // timestamp (stored as UTC)
  1184: (v) => new Date(v.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")), // timestamptz
};

class PgError extends Error {
  constructor(fields) {
    super(fields.M || "PostgreSQL error");
    this.code = fields.C;
    this.detail = fields.D;
    this.severity = fields.S;
  }
}

function parseConnectionString(url) {
  const parsed = new URL(url);
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) throw new Error("DATABASE_URL must start with postgres:// or postgresql://");
  const sslmode = parsed.searchParams.get("sslmode") || (/(localhost|127\.0\.0\.1)/.test(parsed.hostname) ? "disable" : "require");
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 5432),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: decodeURIComponent(parsed.pathname.slice(1)) || "postgres",
    ssl: sslmode !== "disable",
  };
}

class Connection {
  constructor(config) {
    this.config = config;
    this.buffer = Buffer.alloc(0);
    this.waiting = null; // { resolve, reject, onMessage }
    this.closed = false;
  }

  async connect() {
    const { host, port, ssl } = this.config;
    let socket = await new Promise((resolve, reject) => {
      const s = net.connect({ host, port }, () => resolve(s));
      s.once("error", reject);
      s.setTimeout(15000, () => s.destroy(new Error(`Timed out connecting to ${host}:${port}`)));
    });
    socket.setTimeout(0);
    if (ssl) {
      // SSLRequest
      const request = Buffer.alloc(8);
      request.writeInt32BE(8, 0);
      request.writeInt32BE(80877103, 4);
      socket.write(request);
      const answer = await new Promise((resolve, reject) => {
        socket.once("data", (data) => resolve(data.toString("latin1", 0, 1)));
        socket.once("error", reject);
      });
      if (answer !== "S") throw new Error("Database server does not accept SSL connections.");
      socket = await new Promise((resolve, reject) => {
        const secure = tls.connect({ socket, ...(net.isIP(host) ? {} : { servername: host }), rejectUnauthorized: false }, () => resolve(secure));
        secure.once("error", reject);
      });
    }
    this.socket = socket;
    socket.on("data", (data) => this.onData(data));
    socket.on("error", (error) => this.fail(error));
    socket.on("close", () => this.fail(new Error("Database connection closed.")));
    await this.startup();
  }

  fail(error) {
    this.closed = true;
    if (this.waiting) {
      const { reject } = this.waiting;
      this.waiting = null;
      reject(error);
    }
  }

  onData(data) {
    this.buffer = Buffer.concat([this.buffer, data]);
    while (this.buffer.length >= 5) {
      const length = this.buffer.readInt32BE(1);
      if (this.buffer.length < length + 1) break;
      const type = String.fromCharCode(this.buffer[0]);
      const body = this.buffer.subarray(5, length + 1);
      this.buffer = this.buffer.subarray(length + 1);
      this.waiting?.onMessage(type, body);
    }
  }

  send(type, payload = Buffer.alloc(0)) {
    const header = Buffer.alloc(type ? 5 : 4);
    if (type) {
      header.write(type, 0, "latin1");
      header.writeInt32BE(payload.length + 4, 1);
    } else {
      header.writeInt32BE(payload.length + 4, 0);
    }
    this.socket.write(Buffer.concat([header, payload]));
  }

  // Waits for messages until handler returns a value (or ReadyForQuery for queries).
  exchange(onMessage) {
    return new Promise((resolve, reject) => {
      if (this.closed) {
        reject(new Error("Database connection closed."));
        return;
      }
      this.waiting = {
        resolve,
        reject,
        onMessage: (type, body) => {
          try {
            const result = onMessage(type, body);
            if (result !== undefined) {
              this.waiting = null;
              resolve(result);
            }
          } catch (error) {
            this.waiting = null;
            reject(error);
          }
        },
      };
    });
  }

  static fields(body) {
    const fields = {};
    let offset = 0;
    while (offset < body.length && body[offset] !== 0) {
      const key = String.fromCharCode(body[offset]);
      const end = body.indexOf(0, offset + 1);
      fields[key] = body.toString("utf8", offset + 1, end);
      offset = end + 1;
    }
    return fields;
  }

  async startup() {
    const { user, database, password } = this.config;
    const params = Buffer.from(`user\0${user}\0database\0${database}\0client_encoding\0UTF8\0application_name\0sublimatique\0\0`, "utf8");
    const version = Buffer.alloc(4);
    version.writeInt32BE(196608, 0);
    this.send(null, Buffer.concat([version, params]));

    let scram = null;
    await this.exchange((type, body) => {
      if (type === "E") throw new PgError(Connection.fields(body));
      if (type === "R") {
        const code = body.readInt32BE(0);
        if (code === 0) return undefined; // AuthenticationOk
        if (code === 3) {
          this.send("p", Buffer.from(`${password}\0`, "utf8"));
        } else if (code === 5) {
          const salt = body.subarray(4, 8);
          const inner = crypto.createHash("md5").update(password + user).digest("hex");
          const outer = crypto.createHash("md5").update(Buffer.concat([Buffer.from(inner), salt])).digest("hex");
          this.send("p", Buffer.from(`md5${outer}\0`, "utf8"));
        } else if (code === 10) {
          const mechanisms = body.toString("utf8", 4).split("\0");
          if (!mechanisms.includes("SCRAM-SHA-256")) throw new Error("Unsupported database authentication method.");
          const nonce = crypto.randomBytes(18).toString("base64");
          scram = { nonce, clientFirstBare: `n=*,r=${nonce}` };
          const first = Buffer.from(`n,,${scram.clientFirstBare}`, "utf8");
          const mechanism = Buffer.from("SCRAM-SHA-256\0", "utf8");
          const length = Buffer.alloc(4);
          length.writeInt32BE(first.length, 0);
          this.send("p", Buffer.concat([mechanism, length, first]));
        } else if (code === 11) {
          const serverFirst = body.toString("utf8", 4);
          const attrs = Object.fromEntries(serverFirst.split(",").map((part) => [part[0], part.slice(2)]));
          if (!attrs.r?.startsWith(scram.nonce)) throw new Error("Database authentication failed (bad server nonce).");
          const salted = crypto.pbkdf2Sync(password.normalize("NFKC"), Buffer.from(attrs.s, "base64"), Number(attrs.i), 32, "sha256");
          const clientKey = crypto.createHmac("sha256", salted).update("Client Key").digest();
          const storedKey = crypto.createHash("sha256").update(clientKey).digest();
          const clientFinalNoProof = `c=biws,r=${attrs.r}`;
          const authMessage = `${scram.clientFirstBare},${serverFirst},${clientFinalNoProof}`;
          const signature = crypto.createHmac("sha256", storedKey).update(authMessage).digest();
          const proof = Buffer.from(clientKey.map((byte, i) => byte ^ signature[i])).toString("base64");
          const serverKey = crypto.createHmac("sha256", salted).update("Server Key").digest();
          scram.expected = crypto.createHmac("sha256", serverKey).update(authMessage).digest("base64");
          this.send("p", Buffer.from(`${clientFinalNoProof},p=${proof}`, "utf8"));
        } else if (code === 12) {
          const final = body.toString("utf8", 4);
          if (final.slice(2) !== scram.expected) throw new Error("Database authentication failed (server signature mismatch).");
        } else {
          throw new Error(`Unsupported database authentication method (${code}).`);
        }
        return undefined;
      }
      if (type === "Z") return true; // ReadyForQuery
      return undefined; // ParameterStatus, BackendKeyData, notices
    });
  }

  query(sql, params = []) {
    const encode = (text) => Buffer.from(`${text}\0`, "utf8");
    const int16 = (n) => { const b = Buffer.alloc(2); b.writeInt16BE(n, 0); return b; };
    const int32 = (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n, 0); return b; };

    const parse = Buffer.concat([encode(""), encode(sql), int16(0)]);
    const values = params.map((value) => {
      if (value === null || value === undefined) return int32(-1);
      const data = Buffer.isBuffer(value) ? Buffer.from(`\\x${value.toString("hex")}`) : Buffer.from(String(value), "utf8");
      return Buffer.concat([int32(data.length), data]);
    });
    const bind = Buffer.concat([encode(""), encode(""), int16(0), int16(params.length), ...values, int16(0)]);
    const describe = Buffer.concat([Buffer.from("P"), encode("")]);
    const execute = Buffer.concat([encode(""), int32(0)]);

    let columns = [];
    const rows = [];
    let command = "";
    let error = null;
    const done = this.exchange((type, body) => {
      if (type === "T") {
        const count = body.readInt16BE(0);
        let offset = 2;
        columns = [];
        for (let i = 0; i < count; i += 1) {
          const end = body.indexOf(0, offset);
          const name = body.toString("utf8", offset, end);
          const oid = body.readInt32BE(end + 7);
          columns.push({ name, parse: TYPE_PARSERS[oid] || ((v) => v) });
          offset = end + 19;
        }
      } else if (type === "D") {
        const count = body.readInt16BE(0);
        let offset = 2;
        const row = {};
        for (let i = 0; i < count; i += 1) {
          const length = body.readInt32BE(offset);
          offset += 4;
          if (length === -1) {
            row[columns[i].name] = null;
          } else {
            row[columns[i].name] = columns[i].parse(body.toString("utf8", offset, offset + length));
            offset += length;
          }
        }
        rows.push(row);
      } else if (type === "C") {
        command = body.toString("utf8", 0, body.length - 1);
      } else if (type === "E") {
        error = new PgError(Connection.fields(body));
      } else if (type === "Z") {
        if (error) throw error;
        const affected = Number(command.split(" ").pop()) || 0;
        return { rows, affectedRows: affected, command };
      }
      return undefined;
    });
    this.send("P", parse);
    this.send("B", bind);
    this.send("D", describe);
    this.send("E", execute);
    this.send("S");
    return done;
  }

  end() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.send("X");
      this.socket.end();
    } catch { /* already closed */ }
  }
}

export function createPool(connectionString, { max = 4 } = {}) {
  const config = parseConnectionString(connectionString);
  const idle = [];
  const waiters = [];
  let open = 0;

  async function acquire() {
    while (idle.length) {
      const connection = idle.pop();
      if (!connection.closed) return connection;
      open -= 1;
    }
    if (open < max) {
      open += 1;
      const connection = new Connection(config);
      try {
        await connection.connect();
      } catch (error) {
        open -= 1;
        throw error;
      }
      return connection;
    }
    return new Promise((resolve, reject) => waiters.push({ resolve, reject }));
  }

  function release(connection) {
    if (connection.closed) {
      open -= 1;
      const waiter = waiters.shift();
      if (waiter) acquire().then(waiter.resolve, waiter.reject);
      return;
    }
    const waiter = waiters.shift();
    if (waiter) waiter.resolve(connection);
    else idle.push(connection);
  }

  return {
    async query(sql, params) {
      const connection = await acquire();
      try {
        return await connection.query(sql, params);
      } finally {
        release(connection);
      }
    },
    async withConnection(work) {
      const connection = await acquire();
      try {
        return await work(connection);
      } finally {
        release(connection);
      }
    },
    async end() {
      for (const connection of idle.splice(0)) connection.end();
    },
  };
}
