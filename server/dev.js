// Runs the API server and the Vite dev server together: `npm run dev:all`
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { root } from "./config.js";

if (!existsSync(path.join(root, ".env"))) {
  console.error("No .env file found. Run `npm run setup` first to create your admin login.");
  process.exit(1);
}

const children = [
  ["api", process.execPath, ["--watch-path=server", "server/index.js"]],
  ["web", process.execPath, [path.join(root, "node_modules", "vite", "bin", "vite.js")]],
].map(([name, command, args]) => {
  const child = spawn(command, args, { cwd: root, stdio: ["inherit", "pipe", "pipe"], env: process.env });
  const prefix = name === "api" ? "\x1b[33m[api]\x1b[0m " : "\x1b[36m[web]\x1b[0m ";
  const forward = (stream, target) => stream.on("data", (chunk) => {
    for (const line of chunk.toString().split(/\r?\n/)) if (line.trim()) target.write(`${prefix}${line}\n`);
  });
  forward(child.stdout, process.stdout);
  forward(child.stderr, process.stderr);
  child.on("exit", (code) => {
    if (code && code !== 0) console.error(`${prefix}exited with code ${code}`);
  });
  return child;
});

const stop = () => {
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => process.exit(0), 300);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
