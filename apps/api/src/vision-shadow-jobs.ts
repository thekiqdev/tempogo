/**
 * Sprint C1 — jobs locais de sombra (upload/path → shadow_publish).
 * Processo Python separado; candidatos entram pela API Bearer existente.
 */
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import type pg from "pg";
import { transaction } from "./db.js";
import { digest, token } from "./security.js";

export type VisionJobStatus = "queued" | "running" | "succeeded" | "failed";

export type VisionJob = {
  id: string;
  organization_id: string;
  event_id: string;
  checkpoint_id: string;
  status: VisionJobStatus;
  video_name: string;
  video_path: string;
  max_frames: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
  log_tail: string;
  credential_id: string | null;
  /** Acesso vision_camera do telemóvel (opcional). */
  access_id: string | null;
  exit_code: number | null;
};

const jobs = new Map<string, VisionJob>();

function visionConfig() {
  const python =
    process.env.VISION_PYTHON_EXE?.trim() ||
    "D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe";
  const pythonpath =
    process.env.VISION_SPIKE_PYTHONPATH?.trim() ||
    "C:\\CURSOR\\cronocheckpoint\\experiments\\vision-spike\\src";
  const uploadDir =
    process.env.VISION_UPLOAD_DIR?.trim() ||
    path.join("D:", "tempogo-mlops", "evidence", "uploads");
  const apiBase =
    process.env.VISION_API_BASE?.trim() ||
    `http://127.0.0.1:${process.env.API_PORT ?? "3001"}`;
  return { python, pythonpath, uploadDir, apiBase };
}

export function getVisionJob(id: string) {
  return jobs.get(id) ?? null;
}

export function listVisionJobs(eventId: string, organizationId: string) {
  return [...jobs.values()]
    .filter((j) => j.event_id === eventId && j.organization_id === organizationId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 20);
}

export async function saveUploadStream(
  filename: string,
  stream: Readable,
): Promise<{ absPath: string; videoName: string }> {
  const { uploadDir } = visionConfig();
  await mkdir(uploadDir, { recursive: true });
  const safe = filename.replace(/[^\w.\- ()\u00C0-\u024F]/g, "_").slice(0, 120) || "video.mp4";
  const videoName = `${new Date().toISOString().replace(/[:.]/g, "-")}_${safe}`;
  const absPath = path.join(uploadDir, videoName);
  await pipeline(stream, createWriteStream(absPath));
  return { absPath, videoName };
}

export async function startVisionShadowJob(opts: {
  pool: pg.Pool;
  organizationId: string;
  userId: string;
  eventId: string;
  checkpointId: string;
  videoPath: string;
  videoName: string;
  maxFrames: number;
  deleteAfter?: boolean;
  accessId?: string;
}): Promise<VisionJob> {
  const id = randomUUID();
  const rawToken = token();
  const label = `upload-job-${id.slice(0, 8)}`;
  const credentialId = await transaction(
    opts.pool,
    async (c) => {
      const row = (
        await c.query<{ id: string }>(
          `INSERT INTO app.vision_worker_credentials(organization_id,token_hash,label)
           VALUES($1,$2,$3) RETURNING id`,
          [opts.organizationId, digest(rawToken), label],
        )
      ).rows[0];
      if (!row) throw new Error("Falha ao criar token de job");
      return row.id;
    },
    opts.organizationId,
  );

  const job: VisionJob = {
    id,
    organization_id: opts.organizationId,
    event_id: opts.eventId,
    checkpoint_id: opts.checkpointId,
    status: "queued",
    video_name: opts.videoName,
    video_path: opts.videoPath,
    max_frames: opts.maxFrames,
    created_at: new Date().toISOString(),
    started_at: null,
    finished_at: null,
    error: null,
    log_tail: "",
    credential_id: credentialId,
    access_id: opts.accessId ?? null,
    exit_code: null,
  };
  jobs.set(id, job);

  queueMicrotask(() => {
    void runJob(job, rawToken, opts.deleteAfter === true, opts.pool);
  });

  return job;
}

async function revokeCredential(pool: pg.Pool, organizationId: string, credentialId: string) {
  await transaction(
    pool,
    async (c) => {
      await c.query(
        `UPDATE app.vision_worker_credentials SET revoked_at=now()
         WHERE organization_id=$1 AND id=$2 AND revoked_at IS NULL`,
        [organizationId, credentialId],
      );
    },
    organizationId,
  );
}

async function runJob(job: VisionJob, rawToken: string, deleteAfter: boolean, pool: pg.Pool) {
  const cfg = visionConfig();
  job.status = "running";
  job.started_at = new Date().toISOString();
  const chunks: string[] = [];
  const pushLog = (s: string) => {
    chunks.push(s);
    const joined = chunks.join("");
    job.log_tail = joined.slice(-4000);
  };

  try {
    const args = [
      "-m",
      "vision_spike.shadow_publish",
      "--video",
      job.video_path,
      "--max-frames",
      String(job.max_frames),
      "--api-base",
      cfg.apiBase,
      "--token",
      rawToken,
      "--event-id",
      job.event_id,
      "--checkpoint-id",
      job.checkpoint_id,
    ];
    if (job.access_id) {
      args.push("--access-id", job.access_id);
    }
    const exitCode = await new Promise<number>((resolve, reject) => {
      const child = spawn(cfg.python, args, {
        env: {
          ...process.env,
          PYTHONPATH: cfg.pythonpath,
          PYTHONUNBUFFERED: "1",
          TEMPOGO_API_BASE: cfg.apiBase,
          TEMPOGO_VISION_TOKEN: rawToken,
          TEMPOGO_EVENT_ID: job.event_id,
          TEMPOGO_CHECKPOINT_ID: job.checkpoint_id,
          ...(job.access_id ? { TEMPOGO_VISION_ACCESS_ID: job.access_id } : {}),
        },
        windowsHide: true,
      });
      child.stdout?.on("data", (b: Buffer) => pushLog(b.toString("utf8")));
      child.stderr?.on("data", (b: Buffer) => pushLog(b.toString("utf8")));
      child.on("error", reject);
      child.on("close", (code) => resolve(code ?? 1));
    });
    job.exit_code = exitCode;
    if (exitCode !== 0) {
      job.status = "failed";
      job.error =
        `Worker saiu com código ${exitCode}. ` +
        (job.log_tail.trim().slice(-500) || "Sem log.");
    } else {
      job.status = "succeeded";
      job.error = null;
    }
  } catch (e) {
    job.status = "failed";
    job.error = e instanceof Error ? e.message : String(e);
    pushLog(`\n${job.error}\n`);
  } finally {
    job.finished_at = new Date().toISOString();
    if (job.credential_id) {
      await revokeCredential(pool, job.organization_id, job.credential_id).catch(() => undefined);
    }
    if (deleteAfter) {
      await unlink(job.video_path).catch(() => undefined);
    }
  }
}

export function assertVisionRuntimeConfigured() {
  const cfg = visionConfig();
  return cfg;
}

export function tempUploadFallbackDir() {
  return path.join(tmpdir(), "tempogo-vision-uploads");
}
