// npm run deploy [worker|site|cd]: roda infra/google/implantar.sh a partir do seu computador.
// Lê do .env da raiz o GOOGLE_CLOUD_PROJECT e os segredos. Um segredo só é criado no Google quando ainda não existe;
// os que já existem não mudam (para trocar um, apague no Secret Manager e rode de novo). Nada do .env é mostrado.
import { execSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SEGREDOS = [
  "DATABASE_URL", "RESEND_API_KEY", "CLOUDFLARE_AI_ACCOUNT_ID", "CLOUDFLARE_AI_TOKEN", "GEMINI_API_KEY",
  "CEMADEN_PED_TOKEN", "ANA_HIDROWEB_PASSWORD", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
  "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY",
];

function lerEnv() {
  const env = {};
  const arquivo = path.join(RAIZ, ".env");
  if (!existsSync(arquivo)) return env;
  for (const linha of readFileSync(arquivo, "utf8").split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return env;
}

function acharBash() {
  if (process.platform !== "win32") return "bash";
  const opcoes = [
    "C:\\Program Files\\Git\\bin\\bash.exe",
    "C:\\Program Files (x86)\\Git\\bin\\bash.exe",
    path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Git", "bin", "bash.exe"),
  ];
  const achado = opcoes.find((p) => existsSync(p));
  if (!achado) sair("não achei o Git Bash. Instale o Git para Windows (git-scm.com) e rode de novo.");
  return achado;
}

function sair(msg) {
  console.error(`deploy: ${msg}`);
  process.exit(1);
}

const alvo = process.argv[2] ?? "tudo";
if (!["tudo", "worker", "site", "cd"].includes(alvo)) sair("use npm run deploy, ou npm run deploy -- worker|site|cd");

const env = lerEnv();
const projeto = process.env.PROJECT_ID || env.GOOGLE_CLOUD_PROJECT;
if (!projeto) sair("defina GOOGLE_CLOUD_PROJECT no .env (o PROJECT_ID que aparece em gcloud projects list)");

try {
  execSync("gcloud --version", { stdio: "ignore" }); // via shell: no Windows o Node recusa .cmd em execFile (EINVAL)
} catch {
  sair("gcloud não encontrado. Instale o Google Cloud CLI (cloud.google.com/sdk) e rode gcloud auth login.");
}

const extra = { PROJECT_ID: projeto };
for (const nome of SEGREDOS) if (env[nome]) extra[`SEGREDO_${nome}`] = env[nome];
for (const nome of ["REGION", "SARACURA_SITE_URL", "SARACURA_EMAIL_FROM", "SARACURA_CONTATO"]) {
  // só valores de produção: o .env local costuma ter SARACURA_SITE_URL=http://localhost
  if (env[`DEPLOY_${nome}`]) extra[nome] = env[`DEPLOY_${nome}`];
}

console.log(`deploy: projeto ${projeto}, alvo ${alvo}`);
const r = spawnSync(acharBash(), ["infra/google/implantar.sh", alvo], {
  cwd: RAIZ, stdio: "inherit", env: { ...process.env, ...extra },
});
process.exit(r.status ?? 1);
