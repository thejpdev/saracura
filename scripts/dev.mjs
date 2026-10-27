#!/usr/bin/env node
/**
 * `npm run dev`: sobe o site (Next) e o worker de coleta juntos, no Windows, Mac ou Linux.
 * Ctrl+C encerra os dois. Se o worker não puder rodar (sem venv ou sem DATABASE_URL), o site sobe sozinho
 * e o motivo aparece no terminal. Para subir só o site: `npm run dev:web`.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const isWin = process.platform === "win32";

// .env da raiz (o worker não lê o arquivo sozinho; o Next lê pelo next.config)
const env = { ...process.env };
try {
  for (const line of readFileSync(path.join(root, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
} catch {
  // sem .env: usa só o ambiente
}

const children = [];
let stopping = false;

function run(name, color, cmd, args, opts = {}) {
  const tag = `\x1b[${color}m[${name}]\x1b[0m `;
  const child = spawn(cmd, args, { cwd: root, env, shell: isWin && cmd === "npm", ...opts });
  const pipe = (stream, out) => {
    let buf = "";
    stream.on("data", (chunk) => {
      buf += chunk.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const l of lines) out.write(tag + l + "\n");
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on("exit", (code) => {
    if (stopping) return;
    console.log(`${tag}encerrou (código ${code ?? "?"})`);
    if (name === "web") stop(code ?? 0); // sem o site não faz sentido continuar
  });
  children.push(child);
  return child;
}

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    if (c.exitCode !== null) continue;
    if (isWin) spawn("taskkill", ["/pid", String(c.pid), "/t", "/f"], { stdio: "ignore" });
    else c.kill("SIGTERM");
  }
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

run("web", "36", "npm", ["run", "dev", "-w", "web"]);

const python = [
  path.join(root, "apps/worker/.venv/Scripts/python.exe"),
  path.join(root, "apps/worker/.venv/bin/python"),
].find((p) => existsSync(p));

if (process.env.SARACURA_SEM_WORKER) {
  console.log("\x1b[33m[worker]\x1b[0m desligado (SARACURA_SEM_WORKER definido)");
} else if (!python) {
  console.log(
    "\x1b[33m[worker]\x1b[0m não iniciado: falta o ambiente Python em apps/worker/.venv " +
      "(crie com: cd apps/worker && python -m venv .venv && .venv/Scripts/pip install -e .)",
  );
} else if (!env.DATABASE_URL) {
  console.log("\x1b[33m[worker]\x1b[0m não iniciado: falta DATABASE_URL no .env da raiz");
} else {
  run("worker", "35", python, ["-u", "-m", "saracura_worker", "loop"], { cwd: path.join(root, "apps/worker") });
}
