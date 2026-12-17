/**
 * Sprint H3 — ensaio e2e campo: login vision_camera → chunk → job → candidatos.
 * Corre a API em porta efémera para o worker Python publicar no mesmo processo.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import pg from "pg";
import { buildApp } from "../../apps/api/src/app.js";
import { migrate } from "../../apps/api/src/migrations.js";
import { csrfFor, digest, token } from "../../apps/api/src/security.js";

const VIDEO_CANDIDATES = [
  path.join("D:", "tempogo-mlops", "evidence", "s1-real", "demo", "smoke_treino_3m.mp4"),
  path.join(
    "D:",
    "tempogo-mlops",
    "evidence",
    "s1-real",
    "demo",
    "uploads",
    "3m corrida teste.mp4",
  ),
];

function pickVideo(): string {
  for (const p of VIDEO_CANDIDATES) {
    if (existsSync(p)) return p;
  }
  throw new Error("Nenhum vídeo de regressão encontrado para H3");
}

function multipartPayload(fileBuf: Buffer, filename: string, maxFrames: number) {
  const boundary = "----TempoGoH3Boundary";
  const head =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="max_frames"\r\n\r\n` +
    `${maxFrames}\r\n` +
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
    `Content-Type: video/mp4\r\n\r\n`;
  const tail = `\r\n--${boundary}--\r\n`;
  return {
    boundary,
    payload: Buffer.concat([Buffer.from(head, "utf8"), fileBuf, Buffer.from(tail, "utf8")]),
  };
}

test(
  "H3: campo chunk → job → candidatos (Visão + telemóvel)",
  { timeout: 5 * 60 * 1000 },
  async () => {
  const url = process.env.TEST_DATABASE_URL;
  assert.ok(url && new URL(url).pathname.endsWith("_test"));
  assert.notEqual(new URL(url).pathname, new URL(process.env.DATABASE_URL ?? url).pathname);

  const videoPath = pickVideo();
  const maxFrames = Number(process.env.VISION_H3_MAX_FRAMES ?? "8");

  const db = new pg.Pool({ connectionString: url });
  await migrate(db, new URL("../../apps/api/migrations/", import.meta.url));
  const pool = new pg.Pool({
    connectionString: url,
    options: "-c role=cronocheckpoint_app",
    max: 10,
  });
  const origin = "http://127.0.0.1:5173";
  const app = buildApp(async () => {}, false, {
    pool,
    origin,
    secure: false,
    sendReset: async () => {},
  });

  const org = (
    await db.query("INSERT INTO app.organizations(name) VALUES('H3 field') RETURNING id")
  ).rows[0].id as string;
  const user = (
    await db.query("INSERT INTO app.users(email) VALUES($1) RETURNING id", [
      randomUUID() + "@h3.test",
    ])
  ).rows[0].id as string;
  await db.query("INSERT INTO app.memberships(organization_id,user_id) VALUES($1,$2)", [org, user]);
  const adminRaw = token();
  await db.query(
    "INSERT INTO app.sessions(token_hash,user_id,organization_id,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
    [digest(adminRaw), user, org],
  );
  const event = (
    await db.query(
      "INSERT INTO app.events(organization_id,name,local_date,timezone,state,created_by,vision_shadow_enabled) VALUES($1,'H3Race',CURRENT_DATE,'UTC','running',$2,true) RETURNING id",
      [org, user],
    )
  ).rows[0].id as string;
  const cat = (
    await db.query(
      "INSERT INTO app.race_categories(organization_id,event_id,name,gun_start_at) VALUES($1,$2,'5k',now()) RETURNING id",
      [org, event],
    )
  ).rows[0].id as string;
  const cp = (
    await db.query(
      "INSERT INTO app.checkpoints(organization_id,event_id,race_category_id,name,kind,sequence) VALUES($1,$2,$3,'Finish','finish',1) RETURNING id",
      [org, event, cat],
    )
  ).rows[0].id as string;
  await db.query(
    `INSERT INTO app.vision_models(name,label,artifact_sha256,status,approved_at)
     VALUES($1,$2,$3,'approved',now())
     ON CONFLICT (name) DO UPDATE SET status='approved', approved_at=now()`,
    ["bib-detector-frcnn-mobilenet", "FRCNN H3", "a".repeat(64)],
  );

  const listenUrl = await app.listen({ host: "127.0.0.1", port: 0 });
  const base = typeof listenUrl === "string" ? listenUrl.replace(/\/$/, "") : `http://127.0.0.1`;
  process.env.VISION_API_BASE = base;
  process.env.VISION_PYTHON_EXE =
    process.env.VISION_PYTHON_EXE?.trim() ||
    "D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe";
  process.env.VISION_SPIKE_PYTHONPATH =
    process.env.VISION_SPIKE_PYTHONPATH?.trim() ||
    "C:\\CURSOR\\cronocheckpoint\\experiments\\vision-spike\\src";

  function admin(method: "GET" | "POST", pathName: string, payload?: unknown) {
    return app.inject({
      method,
      url: "/api/v1" + pathName,
      headers: { origin, cookie: "cc_session=" + adminRaw, "x-csrf-token": csrfFor(adminRaw) },
      payload: payload as Record<string, unknown>,
    });
  }

  const evidence: Record<string, unknown> = {
    sprint: "H3",
    video: videoPath,
    max_frames: maxFrames,
    api_base: base,
    event_id: event,
    checkpoint_id: cp,
    started_at: new Date().toISOString(),
  };

  try {
    const cam = await admin("POST", `/checkpoints/${cp}/access`, {
      label: "Cam H3 e2e",
      access_kind: "vision_camera",
      operator_name: "H3 Op",
    });
    assert.equal(cam.statusCode, 201, cam.body);
    const code = cam.json().code as string;
    evidence.access_id = cam.json().id;

    const login = await app.inject({
      method: "POST",
      url: "/api/v1/field/login",
      headers: { origin },
      payload: { code, operator_name: "H3 Op" },
    });
    assert.equal(login.statusCode, 200, login.body);
    const cookie = String(login.headers["set-cookie"] ?? "").split(";")[0]!;
    const csrf = login.json().csrf_token as string;
    assert.match(cookie, /cc_checkpoint=/);
    assert.ok(csrf);

    const status = await app.inject({
      method: "GET",
      url: "/api/v1/field/vision/status",
      headers: { origin, cookie },
    });
    assert.equal(status.statusCode, 200, status.body);
    assert.equal(status.json().vision_shadow_enabled, true);

    const before = await app.inject({
      method: "GET",
      url: "/api/v1/field/vision/candidates",
      headers: { origin, cookie },
    });
    assert.equal(before.statusCode, 200, before.body);
    const beforeCount = (before.json().items as unknown[]).length;

    const fileBuf = readFileSync(videoPath);
    const { boundary, payload } = multipartPayload(fileBuf, "h3-chunk.mp4", maxFrames);
    const chunk = await app.inject({
      method: "POST",
      url: "/api/v1/field/vision/chunk",
      headers: {
        origin,
        cookie,
        "x-csrf-token": csrf,
        "content-type": `multipart/form-data; boundary=${boundary}`,
      },
      payload,
    });
    assert.equal(chunk.statusCode, 200, chunk.body);
    const jobId = chunk.json().job_id as string;
    assert.ok(jobId);
    evidence.job_id = jobId;
    evidence.chunk_status = chunk.json().status;

    let finalJob: { status: string; error: string | null } | null = null;
    for (let i = 0; i < 150; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const job = await app.inject({
        method: "GET",
        url: `/api/v1/field/vision/jobs/${jobId}`,
        headers: { origin, cookie },
      });
      assert.equal(job.statusCode, 200, job.body);
      const body = job.json() as { status: string; error: string | null };
      if (body.status === "succeeded" || body.status === "failed") {
        finalJob = body;
        break;
      }
    }
    assert.ok(finalJob, "timeout à espera do job");
    evidence.job_final = finalJob;
    assert.equal(
      finalJob.status,
      "succeeded",
      `job falhou: ${finalJob.error ?? "(sem erro)"}`,
    );

    const fieldList = await app.inject({
      method: "GET",
      url: "/api/v1/field/vision/candidates",
      headers: { origin, cookie },
    });
    assert.equal(fieldList.statusCode, 200, fieldList.body);
    const fieldItems = fieldList.json().items as Array<{
      bib: string;
      effective_bib: string;
      id: string;
    }>;
    evidence.field_candidates = fieldItems.length;
    evidence.field_sample = fieldItems.slice(0, 5).map((i) => i.effective_bib || i.bib);

    const adminList = await admin("GET", `/vision/shadow/events/${event}/candidates`);
    assert.equal(adminList.statusCode, 200, adminList.body);
    const adminItems = adminList.json().items as Array<{
      bib: string;
      id: string;
      checkpoint_id: string;
    }>;
    evidence.admin_candidates = adminItems.length;

    assert.ok(
      fieldItems.length > beforeCount,
      `esperava novos candidatos no campo (antes=${beforeCount}, depois=${fieldItems.length})`,
    );
    const fieldBib = fieldItems[0]!.effective_bib || fieldItems[0]!.bib;
    assert.ok(
      adminItems.some((a) => a.bib === fieldBib || a.id === fieldItems[0]!.id),
      `bib ${fieldBib} do campo não aparece na Visão admin`,
    );
    evidence.last_bib = fieldBib;
    evidence.ok = true;
  } finally {
    evidence.finished_at = new Date().toISOString();
    const outDir = path.join("D:", "tempogo-mlops", "evidence", "s1-real", "pilot-h3");
    try {
      await mkdir(outDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      await writeFile(
        path.join(outDir, `pilot_h3_${stamp}.json`),
        JSON.stringify(evidence, null, 2),
        "utf8",
      );
    } catch {
      /* evidência local opcional */
    }
    await app.close();
    await pool.end();
    await db.end();
  }
  },
);
