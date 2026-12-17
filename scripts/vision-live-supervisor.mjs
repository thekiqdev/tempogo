/**
 * Supervisor local L3b: sobe um shadow_live por acesso vision_camera com sombra ligada.
 * Usado por start.ps1 / vision-live-up.ps1.
 */
import { createHash, randomBytes } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = path.join(root, ".data");
const tokenPath = path.join(dataDir, "vision-live-worker.json");
const logPath = path.join(dataDir, "vision-live-supervisor.log");
mkdirSync(dataDir, { recursive: true });

function logLine(text) {
  const line = String(text).replace(/\s+$/, "");
  if (!line) return;
  console.log(line);
  try {
    appendFileSync(logPath, line + "\n", "utf8");
  } catch {
    /* ignore */
  }
}

const apiBase = (process.env.VISION_API_BASE || process.env.TEMPOGO_API_BASE || "http://127.0.0.1:3001").replace(
  /\/$/,
  "",
);
const rtspBase = (process.env.VISION_LIVE_RTSP_BASE || "rtsp://127.0.0.1:8554").replace(/\/$/, "");
const pathPrefix = (process.env.VISION_LIVE_PATH_PREFIX || "tg").replace(/[^a-zA-Z0-9_-]/g, "") || "tg";
const pythonExe =
  process.env.VISION_PYTHON_EXE || "D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe";
const pythonPath =
  process.env.VISION_SPIKE_PYTHONPATH ||
  path.join(root, "experiments", "vision-spike", "src");
const pollMs = Math.max(3000, Number(process.env.VISION_LIVE_SUPERVISOR_POLL_MS || 5000));
/** Preferir migration/admin: FORCE RLS bloqueia listagem com o user runtime. */
const databaseUrl =
  process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL || "";

if (!databaseUrl) {
  console.error("[vision-live] MIGRATION_DATABASE_URL/DATABASE_URL em falta.");
  process.exit(1);
}

const digest = (value) => createHash("sha256").update(value).digest("hex");
const newToken = () => randomBytes(32).toString("hex");

/** @type {Map<string, import('node:child_process').ChildProcess>} */
const children = new Map();
let stopping = false;

/** PIDs que este supervisor criou (evita matar os próprios filhos). */
function ownedPids() {
  const ids = new Set();
  for (const child of children.values()) {
    if (child.pid) ids.add(child.pid);
  }
  return ids;
}

/**
 * Mata processos shadow_live órfãos (ex.: segundo arranque / Python errado).
 * No Windows o venv spawna um python.exe filho — NÃO matar filhos dos nossos PIDs.
 */
function killOrphanShadowLive({ accessId = null } = {}) {
  const keep = ownedPids();
  try {
    if (process.platform === "win32") {
      const raw = execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          [
            "Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |",
            "Where-Object { $_.CommandLine -and $_.CommandLine -like '*vision_spike.shadow_live*' } |",
            "Select-Object ProcessId, ParentProcessId, ExecutablePath, CommandLine | ConvertTo-Json -Compress",
          ].join(" "),
        ],
        { encoding: "utf8", windowsHide: true, timeout: 8000 },
      ).trim();
      if (!raw) return 0;
      const parsed = JSON.parse(raw);
      const rows = Array.isArray(parsed) ? parsed : [parsed];
      // Expandir keep com descendentes do launcher venv (ParentProcessId ∈ keep).
      let grew = true;
      while (grew) {
        grew = false;
        for (const row of rows) {
          const pid = Number(row?.ProcessId);
          const ppid = Number(row?.ParentProcessId);
          if (!Number.isFinite(pid) || keep.has(pid)) continue;
          if (keep.has(ppid)) {
            keep.add(pid);
            grew = true;
          }
        }
      }
      // Por access-id: se já temos um processo na árvore keep, o resto é duplicado.
      const ownedAccess = new Set();
      for (const row of rows) {
        const pid = Number(row?.ProcessId);
        const cmd = String(row?.CommandLine || "");
        const m = cmd.match(/--access-id\s+(\S+)/);
        if (m && keep.has(pid)) ownedAccess.add(m[1]);
      }
      let killed = 0;
      for (const row of rows) {
        const pid = Number(row?.ProcessId);
        const cmd = String(row?.CommandLine || "");
        if (!Number.isFinite(pid) || keep.has(pid)) continue;
        if (accessId && !cmd.includes(String(accessId))) continue;
        const m = cmd.match(/--access-id\s+(\S+)/);
        const aid = m ? m[1] : null;
        // Sem access filtro: só matar se for duplicado de um access que já temos,
        // OU se o supervisor ainda não tem filhos (limpeza inicial / pré-spawn).
        if (!accessId && keep.size > 0 && aid && !ownedAccess.has(aid)) {
          // Access ainda sem worker nosso — deixar para spawnWorker limpar.
          continue;
        }
        if (!accessId && keep.size > 0 && aid && ownedAccess.has(aid)) {
          // duplicado do access já gerido
        } else if (!accessId && keep.size > 0) {
          continue;
        }
        try {
          execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
            windowsHide: true,
            stdio: "ignore",
          });
          killed += 1;
          logLine(`[vision-live] órfão shadow_live morto pid=${pid}`);
        } catch {
          /* ignore */
        }
      }
      return killed;
    }
    // Não usar pkill cego em produção — só limpeza explícita por access.
    return 0;
  } catch {
    return 0;
  }
}

async function loadTokenStore() {
  try {
    return JSON.parse(await readFile(tokenPath, "utf8"));
  } catch {
    return { tokensByOrg: {} };
  }
}

async function saveTokenStore(store) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(tokenPath, JSON.stringify(store, null, 2), "utf8");
}

async function withOrg(pool, organizationId, fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.organization_id', $1, true)", [organizationId]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw e;
  } finally {
    client.release();
  }
}

async function ensureOrgToken(pool, organizationId, store) {
  const existing = process.env.TEMPOGO_VISION_TOKEN?.trim() || store.tokensByOrg?.[organizationId];
  if (existing) {
    const ok = await pool.query(`SELECT id FROM app.vision_worker_by_token($1)`, [digest(existing)]);
    if (ok.rows[0]) {
      store.tokensByOrg = store.tokensByOrg || {};
      store.tokensByOrg[organizationId] = existing;
      await saveTokenStore(store);
      return existing;
    }
  }
  const raw = newToken();
  await withOrg(pool, organizationId, (c) =>
    c.query(
      `INSERT INTO app.vision_worker_credentials(organization_id, token_hash, label)
       VALUES ($1, $2, $3)`,
      [organizationId, digest(raw), "local-start-supervisor"],
    ),
  );
  store.tokensByOrg = store.tokensByOrg || {};
  store.tokensByOrg[organizationId] = raw;
  await saveTokenStore(store);
  logLine(`[vision-live] token worker criado para org ${organizationId}`);
  return raw;
}

async function listLiveCameras(pool) {
  // Bypass RLS do tenant: o supervisor local precisa ver todos os acessos câmara.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('row_security', 'off', true)");
    const { rows } = await client.query(`
      SELECT c.id AS access_id,
             c.checkpoint_id,
             c.event_id,
             c.organization_id,
             c.label
        FROM app.checkpoint_credentials c
        JOIN app.events e
          ON e.organization_id = c.organization_id
         AND e.id = c.event_id
       WHERE c.access_kind = 'vision_camera'
         AND c.revoked_at IS NULL
         AND COALESCE(e.vision_shadow_enabled, false) = true
       ORDER BY c.created_at
    `);
    await client.query("COMMIT");
    return rows;
  } catch (e) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw e;
  } finally {
    client.release();
  }
}

function spawnWorker(cam, token) {
  const accessId = cam.access_id;
  // WHIP → tg_<access> (H264). O worker decodifica RTSP com FFmpeg, não OpenCV.
  const stream = `${rtspBase}/${pathPrefix}_${accessId}`;
  const env = {
    ...process.env,
    PYTHONPATH: pythonPath,
    PYTHONUNBUFFERED: "1",
    TEMPOGO_API_BASE: apiBase,
    TEMPOGO_VISION_TOKEN: token,
    TEMPOGO_EVENT_ID: cam.event_id,
    TEMPOGO_CHECKPOINT_ID: cam.checkpoint_id,
    TEMPOGO_VISION_ACCESS_ID: accessId,
    VISION_LIVE_WIDTH: process.env.VISION_LIVE_WIDTH || "640",
    VISION_LIVE_HEIGHT: process.env.VISION_LIVE_HEIGHT || "360",
    VISION_LIVE_FPS: process.env.VISION_LIVE_FPS || "8",
  };
  const ocrTopK = process.env.VISION_LIVE_OCR_TOP_K || "8";
  const ocrWorkers = process.env.VISION_LIVE_OCR_WORKERS || "4";
  const bibCooldown = process.env.VISION_LIVE_BIB_COOLDOWN_S || "12";
  const args = [
    "-m",
    "vision_spike.shadow_live",
    "--stream",
    stream,
    "--access-id",
    accessId,
    "--max-frames",
    "0",
    "--chunk-frames",
    "1",
    "--stride",
    "1",
    "--ocr-top-k",
    ocrTopK,
    "--ocr-workers",
    ocrWorkers,
    "--bib-cooldown-s",
    bibCooldown,
    "--reconnect",
  ];
  // Sprint 1: OCR GPU por omissão (opt-out: VISION_LIVE_OCR_GPU=0|false|no).
  const ocrGpuRaw = String(process.env.VISION_LIVE_OCR_GPU ?? "1").trim();
  if (!/^(0|false|no|off)$/i.test(ocrGpuRaw)) {
    args.push("--ocr-gpu");
  }
  // Garantir 1 worker por câmara: limpar duplicados deste access_id.
  killOrphanShadowLive({ accessId });
  logLine(`[vision-live] a iniciar worker ${accessId} → ${stream}`);
  const child = spawn(pythonExe, args, {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const prefix = `[worker ${String(accessId).slice(0, 8)}] `;
  child.stdout.on("data", (buf) => {
    for (const line of buf.toString().split(/\r?\n/)) if (line) logLine(prefix + line);
  });
  child.stderr.on("data", (buf) => {
    for (const line of buf.toString().split(/\r?\n/)) if (line) logLine(prefix + line);
  });
  child.on("exit", (code, signal) => {
    children.delete(accessId);
    logLine(`[vision-live] worker ${accessId} saiu (code=${code} signal=${signal})`);
  });
  children.set(accessId, child);
}

async function syncOnce(pool, store) {
  const cams = await listLiveCameras(pool);
  const wanted = new Set(cams.map((c) => c.access_id));
  for (const [accessId, child] of children) {
    if (!wanted.has(accessId)) {
      logLine(`[vision-live] a parar worker órfão ${accessId}`);
      child.kill("SIGTERM");
      children.delete(accessId);
    }
  }
  for (const cam of cams) {
    if (children.has(cam.access_id)) continue;
    const token = await ensureOrgToken(pool, cam.organization_id, store);
    spawnWorker(cam, token);
  }
  if (!cams.length) {
    logLine("[vision-live] nenhum acesso vision_camera com sombra ligada");
  }
}

async function waitApi(timeoutMs = 120_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${apiBase}/api/v1/health/live`);
      if (r.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  logLine("[vision-live] API ainda não respondeu; a continuar na mesma");
}

function shutdown() {
  if (stopping) return;
  stopping = true;
  logLine("[vision-live] a encerrar workers…");
  for (const child of children.values()) {
    try {
      child.kill("SIGTERM");
    } catch {
      /* ignore */
    }
  }
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

const pool = new pg.Pool({ connectionString: databaseUrl });
const store = await loadTokenStore();
await waitApi();
const orphans = killOrphanShadowLive();
if (orphans) logLine(`[vision-live] limpeza inicial: ${orphans} shadow_live órfão(s)`);
logLine(`[vision-live] supervisor activo (poll ${pollMs}ms, RTSP ${rtspBase})`);

for (;;) {
  if (stopping) break;
  try {
    await syncOnce(pool, store);
  } catch (e) {
    logLine(`[vision-live] sync erro: ${e instanceof Error ? e.message : e}`);
  }
  await new Promise((r) => setTimeout(r, pollMs));
}
