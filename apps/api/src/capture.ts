import { createHmac, randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type pg from "pg";
import { z } from "zod";
import type { AuthOptions, authService } from "./auth.js";
import { captureOpenApi, manualBody, manualReply } from "./capture-contract.js";
import { audit, HttpError, transaction } from "./db.js";
import { eventLock, registerManagement } from "./management.js";
import { observationView, registerOffline } from "./offline.js";
import { csrfFor, digest, equal, hashPassword, token, verifyPassword } from "./security.js";
import {
  assertVisionRuntimeConfigured,
  getVisionJob,
  saveUploadStream,
  startVisionShadowJob,
} from "./vision-shadow-jobs.js";
import { visionLiveModule } from "./platform-settings.js";
import { getLiveTracks } from "./vision-live-tracks.js";
import { normalizeVisionReliability } from "./vision-reliability.js";

const uuid = z.string().uuid();
const cookieName = "cc_checkpoint";
function accessToken(credential: { id: string; password_hash: string }) {
  return (
    credential.id +
    "." +
    createHmac("sha256", credential.password_hash)
      .update("tempogo:field-login:v1:" + credential.id)
      .digest("hex")
  );
}
type Field = {
  id: string;
  organization_id: string;
  event_id: string;
  checkpoint_id: string;
  credential_id: string;
  device_id: string;
  label: string;
  access_kind: "human" | "vision_camera";
  expires_at: Date | null;
  event_name: string;
  checkpoint_name: string;
  state: string;
};
const observationSelect = observationView;
export function registerCapture(
  app: FastifyInstance,
  options: AuthOptions,
  auth: ReturnType<typeof authService>,
) {
  const { pool } = options;
  function withLink(credential: Record<string, any>) {
    const { password_hash, ...publicFields } = credential;
    return {
      ...publicFields,
      access_url:
        credential.revoked_at ||
        credential.event_closed ||
        (credential.expires_at && Date.parse(credential.expires_at) <= Date.now())
          ? null
          : options.origin +
            "/evento/" +
            (String(credential.label)
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-|-$/g, "") || "aparelho") +
            "/" +
            credential.code,
    };
  }
  app.addHook("onRequest", async (req, reply) => {
    if (req.url.startsWith("/api/v1/field") || req.url.includes("/access"))
      reply.header("Cache-Control", "no-store");
  });
  async function context<T>(
    req: FastifyRequest,
    fn: (c: pg.PoolClient, s: Field) => Promise<T>,
  ): Promise<T> {
    const raw = req.cookies[cookieName];
    if (!raw || !/^[a-f0-9]{64}$/.test(raw))
      throw new HttpError(401, "FIELD_SESSION_EXPIRED", "Entre com o código do checkpoint");
    if (
      !["GET", "HEAD"].includes(req.method) &&
      !equal(String(req.headers["x-csrf-token"] ?? ""), csrfFor(raw))
    )
      throw new HttpError(403, "CSRF_INVALID", "Atualize a página");
    const locator = (
      await pool.query(
        "SELECT organization_id,revoked_reason FROM app.checkpoint_sessions WHERE token_hash=$1",
        [digest(raw)],
      )
    ).rows[0];
    if (!locator) throw new HttpError(401, "FIELD_SESSION_EXPIRED", "Acesso expirado ou revogado");
    if (locator.revoked_reason === "replaced")
      throw new HttpError(
        401,
        "FIELD_SESSION_REPLACED",
        "Este aparelho foi acessado em outra sessão. Entre novamente para assumir o acesso.",
      );
    return transaction(
      pool,
      async (c) => {
        // Shared locks keep revocation and event transitions ordered against a commit.
        const s = (
          await c.query<Field>(
            `SELECT s.*,cr.device_id,cr.label,COALESCE(cr.access_kind,'human') AS access_kind,
    e.name AS event_name,e.state,p.name AS checkpoint_name
    FROM app.checkpoint_sessions s JOIN app.checkpoint_credentials cr ON cr.id=s.credential_id
    JOIN app.events e ON e.id=s.event_id AND e.organization_id=s.organization_id
    JOIN app.checkpoints p ON p.id=s.checkpoint_id AND p.organization_id=s.organization_id
    JOIN app.organizations org ON org.id=s.organization_id
    WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at>clock_timestamp())
    AND cr.revoked_at IS NULL AND (cr.expires_at IS NULL OR cr.expires_at>clock_timestamp()) AND p.active AND org.active
    AND (e.state IN ('draft','ready','running') OR (e.state='closed' AND e.paused_for_edit))
    FOR SHARE OF s,cr,e,p`,
            [digest(raw)],
          )
        ).rows[0];
        if (!s)
          throw new HttpError(
            401,
            "FIELD_SESSION_EXPIRED",
            "Acesso expirado, desativado ou revogado",
          );
        return fn(c, s);
      },
      locator.organization_id,
    );
  }
  registerOffline(app, options, auth, context);
  registerManagement(app, options, auth, context);
  app.get("/api/v1/capture/openapi.json", async () => captureOpenApi);
  app.post("/api/v1/checkpoints/:id/access", async (req, reply) => {
    const a = await auth.authenticate(req),
      id = uuid.parse((req.params as { id: string }).id);
    const input = z
      .object({
        label: z.string().trim().min(2).max(80),
        replace_access_id: uuid.optional(),
        operator_name: z.string().trim().max(120).default(""),
        expires_at: z.string().datetime({ offset: true }).optional(),
        access_kind: z.enum(["human", "vision_camera"]).default("human"),
      })
      .strict()
      .parse(req.body);
    const expiry = null;
    const password = randomBytes(18).toString("base64url"),
      hash = await hashPassword(password),
      code = randomBytes(4).toString("hex").toUpperCase();
    const result = await transaction(
      pool,
      async (c) => {
        const p = (
          await c.query(
            "SELECT * FROM app.checkpoints WHERE organization_id=$1 AND id=$2 AND active FOR SHARE",
            [a.organization_id, id],
          )
        ).rows[0];
        if (!p) throw new HttpError(404, "NOT_FOUND", "Checkpoint não encontrado ou inativo");
        const event = await eventLock(c, a.organization_id, p.event_id);
        if (
          ["finalized", "archived"].includes(event.state) ||
          (event.state === "closed" && !event.paused_for_edit)
        )
          throw new HttpError(409, "EVENT_FINALIZED", "Reabra o evento antes de emitir acesso");
        if (input.replace_access_id) {
          const previous = (
            await c.query(
              "UPDATE app.checkpoint_credentials SET revoked_at=now() WHERE organization_id=$1 AND checkpoint_id=$2 AND id=$3 AND revoked_at IS NULL RETURNING id",
              [a.organization_id, id, input.replace_access_id],
            )
          ).rows[0];
          if (!previous)
            throw new HttpError(
              409,
              "ACCESS_CHANGED",
              "Este acesso já foi revogado ou não pertence ao checkpoint. Atualize a lista.",
            );
          await audit(
            c,
            a.organization_id,
            a.user_id,
            "checkpoint.access_revoked",
            previous.id,
            { event_id: p.event_id, checkpoint_id: id, replacement: true },
            req.id,
          );
        }
        const r = (
          await c.query(
            `INSERT INTO app.checkpoint_credentials(organization_id,event_id,checkpoint_id,code,password_hash,label,expires_at,operator_name,access_kind)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,code,label,operator_name,device_id,expires_at,revoked_at,password_hash,access_kind`,
            [
              a.organization_id,
              p.event_id,
              id,
              code,
              hash,
              input.label,
              expiry,
              input.operator_name,
              input.access_kind,
            ],
          )
        ).rows[0];
        await audit(
          c,
          a.organization_id,
          a.user_id,
          "checkpoint.access_created",
          r.id,
          {
            event_id: p.event_id,
            checkpoint_id: id,
            label: input.label,
            operator_name: input.operator_name,
            access_kind: input.access_kind,
          },
          req.id,
        );
        return r;
      },
      a.organization_id,
    );
    reply.code(201);
    return { ...withLink(result), password };
  });
  app.get("/api/v1/checkpoints/:id/access", async (req) => {
    const a = await auth.authenticate(req),
      id = uuid.parse((req.params as { id: string }).id);
    return transaction(
      pool,
      async (c) => ({
        items: (
          await c.query(
            `SELECT cr.password_hash,cr.id,cr.code,cr.label,cr.operator_name,cr.device_id,cr.expires_at,cr.revoked_at,
        cr.access_kind,
        d.last_seen_at,d.pending,d.sending,d.synced,d.blocked,
        (e.state IN ('finalized','archived') OR (e.state='closed' AND NOT e.paused_for_edit)) event_closed,
        ((e.state IN ('draft','ready','running') OR (e.state='closed' AND e.paused_for_edit)) AND cr.revoked_at IS NULL AND (cr.expires_at IS NULL OR cr.expires_at>clock_timestamp()) AND d.last_seen_at>clock_timestamp()-interval '2 minutes'
        AND EXISTS(SELECT 1 FROM app.checkpoint_sessions s JOIN app.checkpoints p ON p.organization_id=s.organization_id AND p.id=s.checkpoint_id WHERE s.organization_id=cr.organization_id AND s.id=d.session_id AND s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at>clock_timestamp()) AND p.active)) AS online,
        d.last_seen_at IS NULL OR d.last_seen_at<clock_timestamp()-interval '2 minutes' AS stale,
        (SELECT count(*)::int FROM app.checkpoint_sessions cs WHERE cs.credential_id=cr.id AND cs.organization_id=cr.organization_id AND cs.revoked_at IS NULL AND (cs.expires_at IS NULL OR cs.expires_at>now())) active_sessions
        FROM app.checkpoint_credentials cr
        JOIN app.events e ON e.organization_id=cr.organization_id AND e.id=cr.event_id
        LEFT JOIN app.device_status d ON d.organization_id=cr.organization_id AND d.credential_id=cr.id
        WHERE cr.organization_id=$1 AND cr.checkpoint_id=$2 ORDER BY cr.created_at DESC`,
            [a.organization_id, id],
          )
        ).rows.map(withLink),
      }),
      a.organization_id,
    );
  });

  app.post("/api/v1/access/:id/revoke", async (req) => {
    const a = await auth.authenticate(req),
      id = uuid.parse((req.params as { id: string }).id);
    return transaction(
      pool,
      async (c) => {
        const r = (
          await c.query(
            "UPDATE app.checkpoint_credentials SET revoked_at=COALESCE(revoked_at,now()) WHERE organization_id=$1 AND id=$2 RETURNING event_id,checkpoint_id",
            [a.organization_id, id],
          )
        ).rows[0];
        if (!r) throw new HttpError(404, "NOT_FOUND", "Acesso não encontrado");
        await audit(c, a.organization_id, a.user_id, "checkpoint.access_revoked", id, r, req.id);
        return { revoked: true };
      },
      a.organization_id,
    );
  });
  app.post(
    "/api/v1/field/login",
    { config: { rateLimit: { max: 20, timeWindow: "15 minutes" } } },
    async (req, reply) => {
      const input = z
        .union([
          z
            .object({
              code: z
                .string()
                .trim()
                .toUpperCase()
                .regex(/^[A-F0-9]{8}$/),
              operator_name: z.string().trim().min(2).max(120),
            })
            .strict(),
          z
            .object({
              code: z
                .string()
                .trim()
                .toUpperCase()
                .regex(/^[A-F0-9]{8}$/),
              password: z.string().min(1).max(128),
            })
            .strict(),
          z
            .object({
              access_token: z.string().regex(/^[a-f0-9-]{36}\.[a-f0-9]{64}$/),
              operator_name: z.string().trim().min(2).max(120).optional(),
            })
            .strict(),
        ])
        .parse(req.body);
      const linkId = "access_token" in input ? uuid.parse(input.access_token.split(".")[0]) : null;
      const loginKey = "code" in input ? input.code : linkId;
      const limited = (
        await pool.query(
          `INSERT INTO app.auth_limits(key,attempts,window_start) VALUES($1,1,now())
   ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN app.auth_limits.window_start<now()-interval '15 minutes' THEN 1 ELSE app.auth_limits.attempts+1 END,
   window_start=CASE WHEN app.auth_limits.window_start<now()-interval '15 minutes' THEN now() ELSE app.auth_limits.window_start END RETURNING attempts`,
          [digest("field:" + loginKey)],
        )
      ).rows[0];
      if (limited.attempts > 10)
        throw new HttpError(429, "RATE_LIMITED", "Muitas tentativas. Aguarde 15 minutos");
      const credential = (
        await pool.query(
          "SELECT * FROM app.checkpoint_credentials WHERE " + (linkId ? "id" : "code") + "=$1",
          [loginKey],
        )
      ).rows[0];
      if (
        !("access_token" in input
          ? credential && equal(input.access_token, accessToken(credential))
          : "password" in input
            ? await verifyPassword(input.password, credential?.password_hash ?? null)
            : !!credential)
      )
        throw new HttpError(401, "INVALID_CREDENTIAL", "Acesso inválido, expirado ou revogado");
      const raw = token();
      await transaction(
        pool,
        async (c) => {
          const cr = (
            await c.query(
              `SELECT cr.* FROM app.checkpoint_credentials cr
    JOIN app.checkpoints p ON p.id=cr.checkpoint_id AND p.organization_id=cr.organization_id
    JOIN app.organizations o ON o.id=cr.organization_id
    JOIN app.events e ON e.organization_id=cr.organization_id AND e.id=cr.event_id
    WHERE cr.id=$1 AND cr.revoked_at IS NULL AND (cr.expires_at IS NULL OR cr.expires_at>clock_timestamp()) AND p.active AND o.active AND (e.state IN ('draft','ready','running') OR (e.state='closed' AND e.paused_for_edit)) FOR UPDATE OF cr FOR SHARE OF p,e`,
              [credential.id],
            )
          ).rows[0];
          if (!cr)
            throw new HttpError(401, "INVALID_CREDENTIAL", "Acesso inválido, expirado ou revogado");
          const operatorName =
            "operator_name" in input && input.operator_name
              ? input.operator_name
              : cr.operator_name;
          await c.query(
            "UPDATE app.checkpoint_credentials SET operator_name=$1 WHERE organization_id=$2 AND id=$3",
            [operatorName, cr.organization_id, cr.id],
          );
          const replaced = await c.query(
            "UPDATE app.checkpoint_sessions SET revoked_at=clock_timestamp(),revoked_reason='replaced' WHERE organization_id=$1 AND credential_id=$2 AND revoked_at IS NULL RETURNING id",
            [cr.organization_id, cr.id],
          );
          const s = (
            await c.query(
              `INSERT INTO app.checkpoint_sessions(token_hash,organization_id,event_id,checkpoint_id,credential_id,expires_at,operator_name)
    VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
              [
                digest(raw),
                cr.organization_id,
                cr.event_id,
                cr.checkpoint_id,
                cr.id,
                cr.expires_at,
                operatorName,
              ],
            )
          ).rows[0];
          await audit(
            c,
            cr.organization_id,
            null,
            "checkpoint.login",
            s.id,
            {
              event_id: cr.event_id,
              checkpoint_id: cr.checkpoint_id,
              device_id: cr.device_id,
              access_kind: cr.access_kind ?? "human",
              replaced_sessions: replaced.rows.map((row) => row.id),
            },
            req.id,
          );
          await c.query("DELETE FROM app.auth_limits WHERE key=$1", [digest("field:" + loginKey)]);
        },
        credential.organization_id,
      );
      reply.setCookie(cookieName, raw, {
        path: "/api/v1/field",
        httpOnly: true,
        sameSite: "strict",
        secure: options.secure,
        maxAge: 400 * 86400,
      });
      return { csrf_token: csrfFor(raw) };
    },
  );
  app.get("/api/v1/field/me", async (req) =>
    context(req, async (c, s) => ({
      previous_session_ids: (
        await c.query(
          "SELECT id FROM app.checkpoint_sessions WHERE organization_id=$1 AND credential_id=$2",
          [s.organization_id, s.credential_id],
        )
      ).rows.map((row) => row.id as string),
      session_id: s.id,
      credential_id: s.credential_id,
      organization_id: s.organization_id,
      event_id: s.event_id,
      checkpoint_id: s.checkpoint_id,
      device_id: s.device_id,
      event_name: s.event_name,
      checkpoint_name: s.checkpoint_name,
      label: s.label,
      access_kind: s.access_kind ?? "human",
      state: s.state,
      expires_at: s.expires_at,
      csrf_token: csrfFor(req.cookies[cookieName] ?? ""),
    })),
  );
  app.post("/api/v1/field/logout", async (req, reply) => {
    // authenticate in a completed read transaction, then revoke; avoids upgrading concurrent shared session locks.
    const id = await context(req, async (_c, s) => s.id);
    await pool.query("UPDATE app.checkpoint_sessions SET revoked_at=now() WHERE id=$1", [id]);
    reply.clearCookie(cookieName, {
      path: "/api/v1/field",
      secure: options.secure,
      sameSite: "strict",
    });
    return { ok: true };
  });
  app.post(
    "/api/v1/field/observations",
    {
      config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
      schema: { body: manualBody, response: { 200: manualReply, 201: manualReply } },
    },
    async (req, reply) => {
      const input = z
        .object({
          client_event_id: uuid,
          bib: z.string().regex(/^[0-9]{1,8}$/),
          raw_captured_at: z.string().datetime({ offset: true }),
        })
        .strict()
        .parse(req.body);
      const result = await context(req, async (c, s) => {
        if (s.access_kind === "vision_camera")
          throw new HttpError(
            409,
            "VISION_CAMERA_MODE",
            "Acesso câmara não envia passagem manual — use a leitura por vídeo",
          );
        // One event lock serializes UUID and human-duplicate decisions across devices.
        await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          s.organization_id + ":" + s.event_id,
        ]);
        const canonical = {
          ...input,
          raw_captured_at: new Date(input.raw_captured_at).toISOString(),
          checkpoint_id: s.checkpoint_id,
          device_id: s.device_id,
          session_id: s.id,
          source: "manual",
        };
        const old = (
          await c.query(
            "SELECT * FROM app.observations WHERE organization_id=$1 AND event_id=$2 AND client_event_id=$3",
            [s.organization_id, s.event_id, input.client_event_id],
          )
        ).rows[0];
        if (old) {
          const identical = (
            await c.query("SELECT $1::jsonb=$2::jsonb AS equal", [
              old.canonical_payload,
              JSON.stringify(canonical),
            ])
          ).rows[0].equal;
          if (!identical)
            throw new HttpError(
              409,
              "IDEMPOTENCY_CONFLICT",
              "UUID já utilizado com outro conteúdo",
            );
          return {
            ...(await c.query(observationSelect + " WHERE o.id=$1", [old.id])).rows[0],
            replayed: true,
          };
        }
        if (s.state !== "running")
          throw new HttpError(409, "EVENT_NOT_RUNNING", "A corrida não está em andamento");
        const window = (
          await c.query(
            "SELECT opened_at FROM app.capture_windows WHERE organization_id=$1 AND event_id=$2 AND closed_at IS NULL",
            [s.organization_id, s.event_id],
          )
        ).rows[0];
        if (!window)
          throw new HttpError(409, "NO_CAPTURE_WINDOW", "Janela de captura indisponível");
        // Raw device time is evidence, never an official/estimated race time.
        const row = (
          await c.query(
            `INSERT INTO app.observations(organization_id,event_id,checkpoint_id,session_id,device_id,client_event_id,bib,raw_captured_at,canonical_payload)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
            [
              s.organization_id,
              s.event_id,
              s.checkpoint_id,
              s.id,
              s.device_id,
              input.client_event_id,
              input.bib,
              canonical.raw_captured_at,
              JSON.stringify(canonical),
            ],
          )
        ).rows[0];
        const duplicates = await c.query(
          `SELECT id FROM app.observations WHERE organization_id=$1 AND event_id=$2 AND checkpoint_id=$3 AND bib=$4
    AND raw_captured_at BETWEEN $5::timestamptz-interval '10 seconds' AND $5::timestamptz+interval '10 seconds' AND id<>$6`,
          [
            s.organization_id,
            s.event_id,
            s.checkpoint_id,
            input.bib,
            canonical.raw_captured_at,
            row.id,
          ],
        );
        if (duplicates.rowCount) {
          for (const item of [row, ...duplicates.rows])
            await c.query(
              "INSERT INTO app.observation_flags(organization_id,observation_id,reason) VALUES($1,$2,'possible_duplicate') ON CONFLICT DO NOTHING",
              [s.organization_id, item.id],
            );
        }
        await audit(
          c,
          s.organization_id,
          null,
          "observation.created",
          row.id,
          {
            event_id: s.event_id,
            checkpoint_id: s.checkpoint_id,
            session_id: s.id,
            device_id: s.device_id,
            possible_duplicate: Boolean(duplicates.rowCount),
          },
          req.id,
        );
        return {
          ...(await c.query(observationSelect + " WHERE o.id=$1", [row.id])).rows[0],
          replayed: false,
        };
      });
      reply.code(result.replayed ? 200 : 201);
      return result;
    },
  );
  app.get("/api/v1/field/observations", async (req) =>
    context(req, async (c, s) => ({
      items: (
        await c.query(
          observationSelect +
            " WHERE o.organization_id=$1 AND o.session_id=$2 ORDER BY o.received_at DESC,o.id LIMIT 100",
          [s.organization_id, s.id],
        )
      ).rows,
    })),
  );

  function packLiveOverlay(accessId: string, eventId: string, checkpointId: string) {
    const snap = getLiveTracks(accessId, {
      event_id: eventId,
      checkpoint_id: checkpointId,
      max_age_ms: 3500,
    });
    if (!snap) return null;
    return {
      at_ms: snap.at_ms,
      age_ms: Date.now() - snap.at_ms,
      frame_w: snap.frame_w,
      frame_h: snap.frame_h,
      tracks: snap.tracks,
    };
  }

  /** Sessão câmara: estado sombra + candidatos do posto + modo live (L3). */
  app.get(
    "/api/v1/field/vision/status",
    { config: { rateLimit: { max: 300, timeWindow: "1 minute" } } },
    async (req) =>
      context(req, async (c, s) => {
        if (s.access_kind !== "vision_camera")
          throw new HttpError(409, "HUMAN_ACCESS_MODE", "Este endpoint é só para acesso câmara");
        const event = (
          await c.query<{ vision_shadow_enabled: boolean; vision_reliability: unknown }>(
            `SELECT vision_shadow_enabled, vision_reliability FROM app.events
             WHERE organization_id=$1 AND id=$2`,
            [s.organization_id, s.event_id],
          )
        ).rows[0];
        const mod = await visionLiveModule(c);
        const envWhip = process.env.VISION_LIVE_WHIP_BASE?.trim().replace(/\/$/, "") || "";
        const envRtsp = process.env.VISION_LIVE_RTSP_BASE?.trim().replace(/\/$/, "") || "";
        const envPrefix = (process.env.VISION_LIVE_PATH_PREFIX?.trim() || "").replace(
          /[^a-zA-Z0-9_-]/g,
          "",
        );
        const forced = process.env.VISION_FIELD_CAPTURE_MODE?.trim().toLowerCase();
        const whipBase = mod.enabled ? mod.whip_base || envWhip : "";
        const rtspBase = mod.enabled ? mod.rtsp_base || envRtsp : "";
        const pathPrefix = (mod.path_prefix || envPrefix || "tg").replace(/[^a-zA-Z0-9_-]/g, "");
        const path = `${pathPrefix || "tg"}_${s.credential_id}`;
        const live_stream =
          mod.enabled && whipBase
            ? {
                path,
                whip_url: `${whipBase}/${path}/whip`,
                rtsp_url: rtspBase ? `${rtspBase}/${path}` : null,
              }
            : null;
        const capture_mode =
          forced === "chunks" || forced === "stream"
            ? forced
            : live_stream
              ? "stream"
              : "chunks";
        const reliability = normalizeVisionReliability(event?.vision_reliability);
        return {
          access_kind: s.access_kind,
          vision_shadow_enabled: event?.vision_shadow_enabled ?? false,
          event_id: s.event_id,
          checkpoint_id: s.checkpoint_id,
          credential_id: s.credential_id,
          capture_mode,
          live_stream,
          live_overlay: packLiveOverlay(s.credential_id, s.event_id, s.checkpoint_id),
          preview_delay_ms: reliability.preview_delay_ms,
          vision_reliability: reliability,
          modules: {
            vision_live: {
              enabled: mod.enabled,
              configured: Boolean(mod.enabled && whipBase),
            },
          },
        };
      }),
  );

  /** Overlay ao vivo só (memória) — poll rápido no telemóvel sem query de módulos. */
  app.get(
    "/api/v1/field/vision/overlay",
    { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } },
    async (req) =>
      context(req, async (_c, s) => {
        if (s.access_kind !== "vision_camera")
          throw new HttpError(409, "HUMAN_ACCESS_MODE", "Este endpoint é só para acesso câmara");
        return {
          live_overlay: packLiveOverlay(s.credential_id, s.event_id, s.checkpoint_id),
        };
      }),
  );

  app.get(
    "/api/v1/field/vision/candidates",
    { config: { rateLimit: { max: 180, timeWindow: "1 minute" } } },
    async (req) =>
      context(req, async (c, s) => {
        if (s.access_kind !== "vision_camera")
          throw new HttpError(409, "HUMAN_ACCESS_MODE", "Este endpoint é só para acesso câmara");
        const rows = (
          await c.query(
            `SELECT id, bib, t_ms, conf, track_id, frame, status, received_at, video_ref,
                    reviewed_bib, COALESCE(reviewed_bib, bib) AS effective_bib,
                    promoted_observation_id,
                    box_x0, box_y0, box_x1, box_y1
               FROM app.vision_candidates
              WHERE organization_id=$1 AND event_id=$2 AND checkpoint_id=$3
              ORDER BY received_at DESC, id DESC
              LIMIT 200`,
            [s.organization_id, s.event_id, s.checkpoint_id],
          )
        ).rows;
        return {
          items: rows.map((row) => {
            const r = row as Record<string, unknown>;
            const x0 = r.box_x0;
            const y0 = r.box_y0;
            const x1 = r.box_x1;
            const y1 = r.box_y1;
            const hasBox =
              typeof x0 === "number" &&
              typeof y0 === "number" &&
              typeof x1 === "number" &&
              typeof y1 === "number";
            return {
              ...row,
              box: hasBox ? ([x0, y0, x1, y1] as [number, number, number, number]) : null,
            };
          }),
        };
      }),
  );

  /** H2 — estado do job sombra do próprio acesso câmara. */
  app.get("/api/v1/field/vision/jobs/:id", async (req) =>
    context(req, async (_c, s) => {
      if (s.access_kind !== "vision_camera")
        throw new HttpError(409, "HUMAN_ACCESS_MODE", "Este endpoint é só para acesso câmara");
      const id = z.object({ id: uuid }).parse(req.params).id;
      const job = getVisionJob(id);
      if (
        !job ||
        job.organization_id !== s.organization_id ||
        job.event_id !== s.event_id ||
        job.checkpoint_id !== s.checkpoint_id ||
        job.access_id !== s.credential_id
      ) {
        throw new HttpError(404, "NOT_FOUND", "Job não encontrado");
      }
      return {
        id: job.id,
        status: job.status,
        error: job.error,
        created_at: job.created_at,
        started_at: job.started_at,
        finished_at: job.finished_at,
        video_name: job.video_name,
        max_frames: job.max_frames,
      };
    }),
  );

  /**
   * Sessão câmara: recebe chunk de vídeo (MediaRecorder) e dispara job sombra.
   * Mesmo pipeline C1; access_id do aparelho vai no publish.
   */
  app.post(
    "/api/v1/field/vision/chunk",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      bodyLimit: 80 * 1024 * 1024,
    },
    async (req) => {
      assertVisionRuntimeConfigured();
      const session = await context(req, async (_c, s) => s);
      if (session.access_kind !== "vision_camera")
        throw new HttpError(409, "HUMAN_ACCESS_MODE", "Este endpoint é só para acesso câmara");

      const enabled = await transaction(
        pool,
        async (c) => {
          const row = (
            await c.query<{ vision_shadow_enabled: boolean }>(
              `SELECT vision_shadow_enabled FROM app.events
               WHERE organization_id=$1 AND id=$2`,
              [session.organization_id, session.event_id],
            )
          ).rows[0];
          return row?.vision_shadow_enabled ?? false;
        },
        session.organization_id,
      );
      if (!enabled)
        throw new HttpError(
          409,
          "VISION_SHADOW_DISABLED",
          "Sombra de visão desligada neste evento",
        );

      const file = await req.file();
      if (!file) throw new HttpError(422, "VALIDATION_ERROR", "Envie um ficheiro de vídeo");
      let maxFrames = 40;
      const fields = file.fields as Record<string, { value?: string } | undefined>;
      const rawMax = fields?.max_frames?.value;
      if (rawMax != null && Number.isFinite(Number(rawMax))) {
        maxFrames = Math.min(120, Math.max(4, Math.floor(Number(rawMax))));
      }
      const saved = await saveUploadStream(
        file.filename || `field-chunk-${Date.now()}.webm`,
        file.file,
      );
      const job = await startVisionShadowJob({
        pool,
        organizationId: session.organization_id,
        userId: session.credential_id,
        eventId: session.event_id,
        checkpointId: session.checkpoint_id,
        videoPath: saved.absPath,
        videoName: saved.videoName,
        maxFrames,
        deleteAfter: true,
        accessId: session.credential_id,
      });
      await transaction(
        pool,
        async (c) => {
          await audit(
            c,
            session.organization_id,
            null,
            "vision.field.chunk_uploaded",
            job.id,
            {
              event_id: session.event_id,
              checkpoint_id: session.checkpoint_id,
              access_id: session.credential_id,
              video_name: saved.videoName,
            },
            req.id,
          );
        },
        session.organization_id,
      );
      return {
        job_id: job.id,
        status: job.status,
        video_name: job.video_name,
        max_frames: job.max_frames,
      };
    },
  );
}
