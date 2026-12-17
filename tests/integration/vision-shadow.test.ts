import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { buildApp } from "../../apps/api/src/app.js";
import { migrate } from "../../apps/api/src/migrations.js";
import { csrfFor, digest, token } from "../../apps/api/src/security.js";

test("Sprint 1: vision shadow candidates (sem observations)", async (t) => {
  const url = process.env.TEST_DATABASE_URL;
  assert.ok(url && new URL(url).pathname.endsWith("_test"));
  assert.notEqual(new URL(url).pathname, new URL(process.env.DATABASE_URL ?? url).pathname);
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
    await db.query("INSERT INTO app.organizations(name) VALUES('Vision shadow') RETURNING id")
  ).rows[0].id as string;
  const user = (
    await db.query("INSERT INTO app.users(email) VALUES($1) RETURNING id", [
      randomUUID() + "@vision.test",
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
      "INSERT INTO app.events(organization_id,name,local_date,timezone,state,created_by) VALUES($1,'VisionRace',CURRENT_DATE,'UTC','running',$2) RETURNING id",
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
    ["bib-detector-frcnn-mobilenet", "FRCNN test", "a".repeat(64)],
  );

  function admin(method: "GET" | "POST", path: string, payload?: unknown) {
    return app.inject({
      method,
      url: "/api/v1" + path,
      headers: { origin, cookie: "cc_session=" + adminRaw, "x-csrf-token": csrfFor(adminRaw) },
      payload: payload as Record<string, unknown>,
    });
  }

  const cand = {
    client_event_id: randomUUID(),
    checkpoint_id: cp,
    bib: "1506",
    t_ms: 4120,
    conf: 0.91,
    box: [10, 20, 30, 40] as [number, number, number, number],
    track_id: 7,
    model_version: "bib-detector-frcnn-mobilenet",
    artifact_sha256: "a".repeat(64),
  };

  await t.test("flag off rejeita ingestão (Bearer sem Origin, após RLS lookup)", async () => {
    const cred = await admin("POST", "/vision/worker-credentials", { label: "w1" });
    assert.equal(cred.statusCode, 200, cred.body);
    const workerToken = cred.json().token as string;
    assert.match(workerToken, /^[a-f0-9]{64}$/);
    const r = await app.inject({
      method: "POST",
      url: `/api/v1/vision/shadow/events/${event}/candidates`,
      // Worker máquina: só Bearer — não envia Origin de browser
      headers: { authorization: "Bearer " + workerToken },
      payload: { candidates: [cand] },
    });
    assert.notEqual(
      r.statusCode,
      401,
      "token activo não pode falhar por RLS: " + r.body,
    );
    assert.notEqual(r.statusCode, 403, r.body);
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().error.code, "VISION_SHADOW_DISABLED");
  });

  await t.test("flag on + idempotência + sem observations", async () => {
    const en = await admin("POST", `/events/${event}/vision-shadow`, { enabled: true });
    assert.equal(en.statusCode, 200, en.body);
    assert.equal(en.json().vision_shadow_enabled, true);

    const cred = await admin("POST", "/vision/worker-credentials", { label: "w2" });
    assert.equal(cred.statusCode, 200, cred.body);
    const workerToken = cred.json().token as string;

    const first = await app.inject({
      method: "POST",
      url: `/api/v1/vision/shadow/events/${event}/candidates`,
      headers: { authorization: "Bearer " + workerToken },
      payload: { candidates: [cand] },
    });
    assert.equal(first.statusCode, 201, first.body);
    assert.equal(first.json().inserted, 1);

    const replay = await app.inject({
      method: "POST",
      url: `/api/v1/vision/shadow/events/${event}/candidates`,
      headers: { authorization: "Bearer " + workerToken },
      payload: { candidates: [cand] },
    });
    assert.equal(replay.statusCode, 200, replay.body);
    assert.equal(replay.json().replayed, 1);

    const list = await admin("GET", `/vision/shadow/events/${event}/candidates`);
    assert.equal(list.statusCode, 200, list.body);
    assert.equal(list.json().items.length, 1);
    assert.equal(list.json().items[0].bib, "1506");
    assert.equal(list.json().items[0].status, "suggested");

    const obs = await db.query("SELECT count(*)::int AS n FROM app.observations WHERE event_id=$1", [
      event,
    ]);
    assert.equal(obs.rows[0].n, 0);
  });

  await t.test("token inválido = 401", async () => {
    const r = await app.inject({
      method: "POST",
      url: `/api/v1/vision/shadow/events/${event}/candidates`,
      headers: { authorization: "Bearer " + "b".repeat(64) },
      payload: { candidates: [{ ...cand, client_event_id: randomUUID() }] },
    });
    assert.equal(r.statusCode, 401);
  });

  await t.test("revisão humana accept/reject sem observations", async () => {
    const list = await admin("GET", `/vision/shadow/events/${event}/candidates?status=suggested`);
    assert.equal(list.statusCode, 200, list.body);
    const id = list.json().items[0]?.id as string;
    assert.ok(id);
    const ok = await admin("POST", `/vision/shadow/candidates/${id}/review`, {
      action: "accept",
    });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal(ok.json().status, "accepted");
    const obs = await db.query("SELECT count(*)::int AS n FROM app.observations WHERE event_id=$1", [
      event,
    ]);
    assert.equal(obs.rows[0].n, 0);
  });

  await t.test("E2: flag off bloqueia promote-draft", async () => {
    const list = await admin("GET", `/vision/shadow/events/${event}/candidates?status=accepted`);
    assert.equal(list.statusCode, 200, list.body);
    const id = list.json().items[0]?.id as string;
    assert.ok(id);
    const blocked = await admin("POST", `/vision/shadow/candidates/${id}/promote-draft`, {});
    assert.equal(blocked.statusCode, 409, blocked.body);
    assert.equal(blocked.json().error.code, "VISION_PROMOTE_DRAFT_DISABLED");
  });

  await t.test("campo: login vision_camera + /me access_kind", async () => {
    const cam = await admin("POST", `/checkpoints/${cp}/access`, {
      label: "Cam field UI",
      access_kind: "vision_camera",
      operator_name: "Cam Op",
    });
    assert.equal(cam.statusCode, 201, cam.body);
    const code = cam.json().code as string;
    const login = await app.inject({
      method: "POST",
      url: "/api/v1/field/login",
      headers: { origin },
      payload: { code, operator_name: "Cam Op" },
    });
    assert.equal(login.statusCode, 200, login.body);
    const cookie = String(login.headers["set-cookie"] ?? "");
    assert.match(cookie, /cc_checkpoint=/);
    const me = await app.inject({
      method: "GET",
      url: "/api/v1/field/me",
      headers: { origin, cookie: cookie.split(";")[0]! },
    });
    assert.equal(me.statusCode, 200, me.body);
    assert.equal(me.json().access_kind, "vision_camera");
    assert.equal(me.json().checkpoint_id, cp);
  });

  await t.test("F2: live-status + access_id vision_camera", async () => {
    const statusBefore = await admin("GET", `/vision/shadow/events/${event}/live-status`);
    assert.equal(statusBefore.statusCode, 200, statusBefore.body);
    assert.equal(statusBefore.json().vision_shadow_enabled, true);
    assert.equal(statusBefore.json().kill_switch, false);

    const cam = await admin("POST", `/checkpoints/${cp}/access`, {
      label: "Cam teste F2",
      access_kind: "vision_camera",
    });
    assert.equal(cam.statusCode, 201, cam.body);
    assert.equal(cam.json().access_kind, "vision_camera");
    const accessId = cam.json().id as string;

    const human = await admin("POST", `/checkpoints/${cp}/access`, {
      label: "Humano teste",
      access_kind: "human",
    });
    assert.equal(human.statusCode, 201, human.body);

    const status = await admin("GET", `/vision/shadow/events/${event}/live-status`);
    assert.equal(status.statusCode, 200, status.body);
    const cams = status.json().camera_accesses as Array<{ id: string }>;
    assert.ok(cams.some((c) => c.id === accessId));

    const list = await admin("GET", `/vision/shadow/events/${event}/candidates?status=accepted`);
    const acceptedId = list.json().items[0]?.id as string;
    // Re-ingest new candidate with bad access (human id)
    const cred = await admin("POST", "/vision/worker-credentials", { label: "w-f2" });
    const workerToken = cred.json().token as string;
    const bad = await app.inject({
      method: "POST",
      url: `/api/v1/vision/shadow/events/${event}/candidates`,
      headers: { authorization: "Bearer " + workerToken },
      payload: {
        candidates: [
          {
            client_event_id: randomUUID(),
            checkpoint_id: cp,
            bib: "9999",
            t_ms: 100,
            conf: 0.9,
            model_version: "bib-detector-frcnn-mobilenet",
            artifact_sha256: "a".repeat(64),
            access_id: human.json().id,
          },
        ],
      },
    });
    assert.equal(bad.statusCode, 409, bad.body);
    assert.equal(bad.json().error.code, "VISION_CAMERA_ACCESS_REQUIRED");

    const okLive = await app.inject({
      method: "POST",
      url: `/api/v1/vision/shadow/events/${event}/candidates`,
      headers: { authorization: "Bearer " + workerToken },
      payload: {
        candidates: [
          {
            client_event_id: randomUUID(),
            checkpoint_id: cp,
            bib: "8888",
            t_ms: 200,
            conf: 0.95,
            model_version: "bib-detector-frcnn-mobilenet",
            artifact_sha256: "a".repeat(64),
            access_id: accessId,
            video_ref: "live-test",
          },
        ],
      },
    });
    assert.equal(okLive.statusCode, 201, okLive.body);
    assert.equal(okLive.json().inserted, 1);

    const off = await admin("POST", `/events/${event}/vision-shadow`, { enabled: false });
    assert.equal(off.statusCode, 200, off.body);
    const killed = await admin("GET", `/vision/shadow/events/${event}/live-status`);
    assert.equal(killed.json().kill_switch, true);
    // re-enable for remaining E2 tests
    await admin("POST", `/events/${event}/vision-shadow`, { enabled: true });
    void acceptedId;
  });

  await t.test("E2: promote cria vision_draft; Wiclax query exclui", async () => {
    const en = await admin("POST", `/events/${event}/vision-promote-draft`, { enabled: true });
    assert.equal(en.statusCode, 200, en.body);
    assert.equal(en.json().vision_promote_draft_enabled, true);

    const list = await admin("GET", `/vision/shadow/events/${event}/candidates?status=accepted`);
    assert.equal(list.statusCode, 200, list.body);
    assert.equal(list.json().vision_promote_draft_enabled, true);
    const id = list.json().items[0]?.id as string;
    assert.ok(id);

    const promo = await admin("POST", `/vision/shadow/candidates/${id}/promote-draft`, {});
    assert.equal(promo.statusCode, 200, promo.body);
    assert.equal(promo.json().source, "vision_draft");
    assert.equal(promo.json().wiclax, false);
    const obsId = promo.json().observation_id as string;
    assert.ok(obsId);

    const obs = await db.query<{ source: string; session_id: string | null }>(
      "SELECT source, session_id FROM app.observations WHERE id=$1",
      [obsId],
    );
    assert.equal(obs.rows[0]?.source, "vision_draft");
    assert.equal(obs.rows[0]?.session_id, null);

    const again = await admin("POST", `/vision/shadow/candidates/${id}/promote-draft`, {});
    assert.equal(again.statusCode, 409, again.body);
    assert.equal(again.json().error.code, "ALREADY_PROMOTED");

    // Mesmo filtro que a bridge Wiclax (só manual)
    const wiclaxRows = await db.query(
      `SELECT count(*)::int AS n FROM app.observations
       WHERE event_id=$1 AND checkpoint_id=$2 AND source='manual'`,
      [event, cp],
    );
    assert.equal(wiclaxRows.rows[0].n, 0);

    const drafts = await db.query(
      `SELECT count(*)::int AS n FROM app.observations
       WHERE event_id=$1 AND source='vision_draft'`,
      [event],
    );
    assert.equal(drafts.rows[0].n, 1);
  });

  t.after(async () => {
    await app.close();
    await pool.end();
    await db.end();
  });
});
