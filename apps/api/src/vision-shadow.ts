/**
 * Visão sombra — ingestão, revisão e promoção E2 (rascunho vision_draft).
 * Ingestão/revisão não escrevem observations. Promoção só com flag + aceite;
 * source=vision_draft é excluído do bridge Wiclax.
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type pg from "pg";
import { z } from "zod";
import type { AuthOptions, authService } from "./auth.js";
import { audit, HttpError, transaction } from "./db.js";
import { assertVisionModelApproved } from "./platform-vision-models.js";
import { digest, token } from "./security.js";
import {
  assertVisionRuntimeConfigured,
  getVisionJob,
  listVisionJobs,
  saveUploadStream,
  startVisionShadowJob,
} from "./vision-shadow-jobs.js";
import { putLiveTracks, type LiveTrack } from "./vision-live-tracks.js";
import {
  mergeVisionReliability,
  normalizeVisionReliability,
  visionReliabilityPatchSchema,
} from "./vision-reliability.js";

const uuid = z.string().uuid();
const bibSchema = z.string().regex(/^[0-9]{1,8}$/);

const candidateSchema = z
  .object({
    client_event_id: uuid,
    checkpoint_id: uuid,
    bib: bibSchema,
    t_ms: z.number().finite().nonnegative(),
    conf: z.number().finite().min(0).max(1),
    // 0–1 normalizado (preferido) ou pixels legado (>1.5).
    box: z
      .tuple([z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite()])
      .optional(),
    track_id: z.number().int().optional(),
    frame: z.number().int().optional(),
    det_score: z.number().finite().min(0).max(1).optional(),
    held: z.boolean().optional(),
    locked: z.boolean().optional(),
    model_version: z.string().min(1).max(120),
    artifact_sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    video_ref: z.string().max(500).optional(),
    /** F2: acesso vision_camera do checkpoint (obrigatório no worker live). */
    access_id: uuid.optional(),
  })
  .strict();

const batchSchema = z
  .object({
    candidates: z.array(candidateSchema).min(1).max(500),
  })
  .strict();

type WorkerPrincipal = {
  credential_id: string;
  organization_id: string;
};

function bearer(req: FastifyRequest): string {
  const h = String(req.headers.authorization ?? "");
  const m = /^Bearer\s+([a-f0-9]{64})$/i.exec(h);
  if (!m?.[1]) throw new HttpError(401, "UNAUTHENTICATED", "Token de worker em falta");
  return m[1];
}

export function registerVisionShadow(
  app: FastifyInstance,
  options: AuthOptions,
  auth: ReturnType<typeof authService>,
) {
  const { pool } = options;

  async function authenticateWorker(req: FastifyRequest): Promise<WorkerPrincipal> {
    const raw = bearer(req);
    // SECURITY DEFINER: RLS exige app.organization_id, mas o Bearer ainda não tem tenant.
    const row = (
      await pool.query<{ id: string; organization_id: string }>(
        `SELECT id, organization_id FROM app.vision_worker_by_token($1)`,
        [digest(raw)],
      )
    ).rows[0];
    if (!row) throw new HttpError(401, "UNAUTHENTICATED", "Credencial de worker inválida");
    return { credential_id: row.id, organization_id: row.organization_id };
  }

  /** Cria credencial de máquina (org admin). Devolve o token em claro uma vez. */
  app.post("/api/v1/vision/worker-credentials", async (req) => {
    const principal = await auth.authenticate(req);
    const body = z
      .object({ label: z.string().trim().min(2).max(80) })
      .strict()
      .parse(req.body ?? {});
    const raw = token();
    return transaction(
      pool,
      async (c) => {
        const row = (
          await c.query<{ id: string }>(
            `INSERT INTO app.vision_worker_credentials(organization_id,token_hash,label)
             VALUES($1,$2,$3) RETURNING id`,
            [principal.organization_id, digest(raw), body.label],
          )
        ).rows[0];
        if (!row) throw new HttpError(500, "INTERNAL", "Falha ao criar credencial");
        await audit(
          c,
          principal.organization_id,
          principal.user_id,
          "vision.worker_credential.created",
          row.id,
          { label: body.label },
          req.id,
        );
        return {
          id: row.id,
          label: body.label,
          token: raw,
          note: "Guarde o token; não será mostrado outra vez.",
        };
      },
      principal.organization_id,
    );
  });

  app.get("/api/v1/vision/worker-credentials", async (req) => {
    const principal = await auth.authenticate(req);
    return transaction(
      pool,
      async (c) => ({
        items: (
          await c.query(
            `SELECT id,label,created_at,revoked_at
             FROM app.vision_worker_credentials
             WHERE organization_id=$1 ORDER BY created_at DESC`,
            [principal.organization_id],
          )
        ).rows,
      }),
      principal.organization_id,
    );
  });

  app.post("/api/v1/vision/worker-credentials/:id/revoke", async (req) => {
    const principal = await auth.authenticate(req);
    const id = z.object({ id: uuid }).parse(req.params).id;
    return transaction(
      pool,
      async (c) => {
        const row = (
          await c.query(
            `UPDATE app.vision_worker_credentials SET revoked_at=now()
             WHERE organization_id=$1 AND id=$2 AND revoked_at IS NULL RETURNING id`,
            [principal.organization_id, id],
          )
        ).rows[0];
        if (!row) throw new HttpError(404, "NOT_FOUND", "Credencial não encontrada");
        await audit(
          c,
          principal.organization_id,
          principal.user_id,
          "vision.worker_credential.revoked",
          id,
          {},
          req.id,
        );
        return { ok: true };
      },
      principal.organization_id,
    );
  });

  /** Liga/desliga sombra no evento (flag Sprint 1). */
  app.post("/api/v1/events/:id/vision-shadow", async (req) => {
    const principal = await auth.authenticate(req);
    const eventId = z.object({ id: uuid }).parse(req.params).id;
    const body = z.object({ enabled: z.boolean() }).strict().parse(req.body ?? {});
    return transaction(
      pool,
      async (c) => {
        const row = (
          await c.query(
            `UPDATE app.events SET vision_shadow_enabled=$3, version=version+1
             WHERE organization_id=$1 AND id=$2
             RETURNING id, vision_shadow_enabled, vision_promote_draft_enabled, version`,
            [principal.organization_id, eventId, body.enabled],
          )
        ).rows[0];
        if (!row) throw new HttpError(404, "NOT_FOUND", "Evento não encontrado");
        await audit(
          c,
          principal.organization_id,
          principal.user_id,
          body.enabled ? "vision.shadow.enabled" : "vision.shadow.disabled",
          eventId,
          { enabled: body.enabled },
          req.id,
        );
        return {
          event_id: row.id,
          vision_shadow_enabled: row.vision_shadow_enabled,
          vision_promote_draft_enabled: row.vision_promote_draft_enabled,
          version: row.version,
        };
      },
      principal.organization_id,
    );
  });

  /** Actualiza limiares de confiabilidade da visão (worker live). */
  app.post("/api/v1/events/:id/vision-reliability", async (req) => {
    const principal = await auth.authenticate(req);
    const eventId = z.object({ id: uuid }).parse(req.params).id;
    const body = visionReliabilityPatchSchema.parse(req.body ?? {});
    return transaction(
      pool,
      async (c) => {
        const current = (
          await c.query<{ vision_reliability: unknown }>(
            `SELECT vision_reliability FROM app.events
             WHERE organization_id=$1 AND id=$2 FOR UPDATE`,
            [principal.organization_id, eventId],
          )
        ).rows[0];
        if (!current) throw new HttpError(404, "NOT_FOUND", "Evento não encontrado");
        const next = mergeVisionReliability(current.vision_reliability, body);
        const row = (
          await c.query<{ vision_reliability: unknown; version: number }>(
            `UPDATE app.events
             SET vision_reliability=$3::jsonb, version=version+1
             WHERE organization_id=$1 AND id=$2
             RETURNING vision_reliability, version`,
            [principal.organization_id, eventId, JSON.stringify(next)],
          )
        ).rows[0]!;
        await audit(
          c,
          principal.organization_id,
          principal.user_id,
          "vision.reliability.updated",
          eventId,
          { reliability: next },
          req.id,
        );
        return {
          event_id: eventId,
          vision_reliability: normalizeVisionReliability(row.vision_reliability),
          version: row.version,
        };
      },
      principal.organization_id,
    );
  });

  /** Liga/desliga promoção a rascunho (E2) — default off. */
  app.post("/api/v1/events/:id/vision-promote-draft", async (req) => {
    const principal = await auth.authenticate(req);
    const eventId = z.object({ id: uuid }).parse(req.params).id;
    const body = z.object({ enabled: z.boolean() }).strict().parse(req.body ?? {});
    return transaction(
      pool,
      async (c) => {
        const row = (
          await c.query(
            `UPDATE app.events SET vision_promote_draft_enabled=$3, version=version+1
             WHERE organization_id=$1 AND id=$2
             RETURNING id, vision_shadow_enabled, vision_promote_draft_enabled, version`,
            [principal.organization_id, eventId, body.enabled],
          )
        ).rows[0];
        if (!row) throw new HttpError(404, "NOT_FOUND", "Evento não encontrado");
        await audit(
          c,
          principal.organization_id,
          principal.user_id,
          body.enabled
            ? "vision.shadow.promote_draft.enabled"
            : "vision.shadow.promote_draft.disabled",
          eventId,
          { enabled: body.enabled },
          req.id,
        );
        return {
          event_id: row.id,
          vision_shadow_enabled: row.vision_shadow_enabled,
          vision_promote_draft_enabled: row.vision_promote_draft_enabled,
          version: row.version,
        };
      },
      principal.organization_id,
    );
  });

  /**
   * F2 — estado para kill switch do worker live + acessos câmara do evento.
   * Autenticado por Bearer worker ou sessão admin.
   */
  app.get(
    "/api/v1/vision/shadow/events/:eventId/live-status",
    { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } },
    async (req) => {
      const eventId = z.object({ eventId: uuid }).parse(req.params).eventId;
      let organizationId: string;
      try {
        const worker = await authenticateWorker(req);
        organizationId = worker.organization_id;
      } catch {
        const principal = await auth.authenticate(req);
        organizationId = principal.organization_id;
      }
      return transaction(
        pool,
        async (c) => {
          const event = (
            await c.query<{
              vision_shadow_enabled: boolean;
              vision_promote_draft_enabled: boolean;
              vision_reliability: unknown;
            }>(
              `SELECT vision_shadow_enabled, vision_promote_draft_enabled, vision_reliability
               FROM app.events WHERE organization_id=$1 AND id=$2`,
              [organizationId, eventId],
            )
          ).rows[0];
          if (!event) throw new HttpError(404, "NOT_FOUND", "Evento não encontrado");
          const cameras = (
            await c.query<{
              id: string;
              checkpoint_id: string;
              label: string;
              checkpoint_name: string;
            }>(
              `SELECT cr.id, cr.checkpoint_id, cr.label, p.name AS checkpoint_name
                 FROM app.checkpoint_credentials cr
                 JOIN app.checkpoints p
                   ON p.organization_id=cr.organization_id AND p.id=cr.checkpoint_id
                WHERE cr.organization_id=$1 AND cr.event_id=$2
                  AND cr.access_kind='vision_camera'
                  AND cr.revoked_at IS NULL
                  AND (cr.expires_at IS NULL OR cr.expires_at>clock_timestamp())
                  AND p.active
                ORDER BY p.sequence, cr.created_at`,
              [organizationId, eventId],
            )
          ).rows;
          return {
            event_id: eventId,
            vision_shadow_enabled: event.vision_shadow_enabled,
            vision_promote_draft_enabled: event.vision_promote_draft_enabled,
            kill_switch: !event.vision_shadow_enabled,
            vision_reliability: normalizeVisionReliability(event.vision_reliability),
            camera_accesses: cameras,
          };
        },
        organizationId,
      );
    },
  );

  /** Overlay ao vivo: tracks do frame actual (peito ± bib), sem gravar na BD. */
  app.post(
    "/api/v1/vision/shadow/events/:eventId/live-tracks",
    {
      config: { rateLimit: { max: 900, timeWindow: "1 minute" } },
      bodyLimit: 256 * 1024,
    },
    async (req) => {
      const worker = await authenticateWorker(req);
      const eventId = z.object({ eventId: uuid }).parse(req.params).eventId;
      const body = z
        .object({
          access_id: uuid,
          checkpoint_id: uuid,
          frame_w: z.number().int().positive().max(8192),
          frame_h: z.number().int().positive().max(8192),
          tracks: z
            .array(
              z
                .object({
                  track_id: z.number().int(),
                  box: z.tuple([
                    z.number().finite(),
                    z.number().finite(),
                    z.number().finite(),
                    z.number().finite(),
                  ]),
                  bib: z
                    .string()
                    .regex(/^[0-9]{1,8}$/)
                    .nullable()
                    .optional(),
                  conf: z.number().finite().min(0).max(1).default(0),
                  det_score: z.number().finite().min(0).max(1).default(0),
                  locked: z.boolean().default(false),
                  status: z
                    .enum([
                      "peito",
                      "reading",
                      "hint",
                      "provisional",
                      "confirming",
                      "locked",
                    ])
                    .optional(),
                  hint: z.string().regex(/^[0-9]{1,8}$/).nullable().optional(),
                  hint_conf: z.number().finite().min(0).max(1).optional(),
                  reading: z.boolean().optional(),
                  published: z.boolean().optional(),
                })
                .strict(),
            )
            .max(32),
        })
        .strict()
        .parse(req.body ?? {});

      await transaction(
        pool,
        async (c) => {
          const event = (
            await c.query<{ vision_shadow_enabled: boolean }>(
              `SELECT vision_shadow_enabled FROM app.events
               WHERE organization_id=$1 AND id=$2`,
              [worker.organization_id, eventId],
            )
          ).rows[0];
          if (!event) throw new HttpError(404, "NOT_FOUND", "Evento não encontrado");
          if (!event.vision_shadow_enabled)
            throw new HttpError(409, "VISION_SHADOW_DISABLED", "Sombra desligada");
          const access = (
            await c.query(
              `SELECT id FROM app.checkpoint_credentials
               WHERE organization_id=$1 AND event_id=$2 AND id=$3
                 AND access_kind='vision_camera' AND revoked_at IS NULL`,
              [worker.organization_id, eventId, body.access_id],
            )
          ).rows[0];
          if (!access)
            throw new HttpError(409, "VISION_CAMERA_ACCESS_INVALID", "Acesso câmara inválido");
        },
        worker.organization_id,
      );

      const tracks: LiveTrack[] = body.tracks.map((t) => ({
        track_id: t.track_id,
        box: t.box,
        bib: t.bib ?? null,
        conf: t.conf,
        det_score: t.det_score,
        locked: t.locked,
        status: t.status,
        hint: t.hint ?? null,
        hint_conf: t.hint_conf ?? 0,
        reading: t.reading ?? false,
        published: t.published ?? false,
      }));
      putLiveTracks({
        access_id: body.access_id,
        event_id: eventId,
        checkpoint_id: body.checkpoint_id,
        at_ms: Date.now(),
        frame_w: body.frame_w,
        frame_h: body.frame_h,
        tracks,
      });
      return { ok: true, n: tracks.length };
    },
  );

  app.post(
    "/api/v1/vision/shadow/events/:eventId/candidates",
    {
      config: { rateLimit: { max: 300, timeWindow: "1 minute" } },
      bodyLimit: 512 * 1024,
    },
    async (req, reply) => {
      const worker = await authenticateWorker(req);
      const eventId = z.object({ eventId: uuid }).parse(req.params).eventId;
      const body = batchSchema.parse(req.body);

      const result = await transaction(
        pool,
        async (c) => {
          const event = (
            await c.query<{ vision_shadow_enabled: boolean }>(
              `SELECT vision_shadow_enabled FROM app.events
               WHERE organization_id=$1 AND id=$2 FOR SHARE`,
              [worker.organization_id, eventId],
            )
          ).rows[0];
          if (!event) throw new HttpError(404, "NOT_FOUND", "Evento não encontrado");
          if (!event.vision_shadow_enabled)
            throw new HttpError(
              409,
              "VISION_SHADOW_DISABLED",
              "Sombra de visão desligada neste evento",
            );

          const inserted: string[] = [];
          const replayed: string[] = [];
          const approvedChecked = new Set<string>();

          for (const item of body.candidates) {
            if (!approvedChecked.has(item.model_version)) {
              await assertVisionModelApproved(c, item.model_version);
              approvedChecked.add(item.model_version);
            }
            const cp = (
              await c.query(
                `SELECT id FROM app.checkpoints
                 WHERE organization_id=$1 AND event_id=$2 AND id=$3 AND active`,
                [worker.organization_id, eventId, item.checkpoint_id],
              )
            ).rows[0];
            if (!cp)
              throw new HttpError(
                422,
                "VALIDATION_ERROR",
                `checkpoint_id inválido: ${item.checkpoint_id}`,
              );

            if (item.access_id) {
              const access = (
                await c.query<{
                  id: string;
                  checkpoint_id: string;
                  access_kind: string;
                }>(
                  `SELECT id, checkpoint_id, access_kind
                     FROM app.checkpoint_credentials
                    WHERE organization_id=$1 AND event_id=$2 AND id=$3
                      AND revoked_at IS NULL
                      AND (expires_at IS NULL OR expires_at > clock_timestamp())`,
                  [worker.organization_id, eventId, item.access_id],
                )
              ).rows[0];
              if (!access)
                throw new HttpError(
                  409,
                  "VISION_CAMERA_ACCESS_INVALID",
                  "Acesso câmara inválido, revogado ou expirado",
                );
              if (access.access_kind !== "vision_camera")
                throw new HttpError(
                  409,
                  "VISION_CAMERA_ACCESS_REQUIRED",
                  "access_id tem de ser access_kind=vision_camera",
                );
              if (access.checkpoint_id !== item.checkpoint_id)
                throw new HttpError(
                  422,
                  "VALIDATION_ERROR",
                  "access_id não pertence a este checkpoint_id",
                );
            }

            const payload = {
              schema_version: 1,
              event_type: "bib_candidate",
              mode: item.access_id ? "shadow_live" : "shadow",
              ...item,
            };
            const old = (
              await c.query(
                `SELECT id, canonical_payload FROM app.vision_candidates
                 WHERE organization_id=$1 AND event_id=$2 AND client_event_id=$3`,
                [worker.organization_id, eventId, item.client_event_id],
              )
            ).rows[0];
            if (old) {
              const identical = (
                await c.query("SELECT $1::jsonb = $2::jsonb AS equal", [
                  old.canonical_payload,
                  JSON.stringify(payload),
                ])
              ).rows[0].equal;
              if (!identical)
                throw new HttpError(
                  409,
                  "IDEMPOTENCY_CONFLICT",
                  "client_event_id já usado com outro conteúdo",
                );
              replayed.push(old.id);
              continue;
            }

            const box = item.box;
            const row = (
              await c.query<{ id: string }>(
                `INSERT INTO app.vision_candidates(
                   organization_id,event_id,checkpoint_id,client_event_id,bib,t_ms,conf,
                   box_x0,box_y0,box_x1,box_y1,track_id,frame,det_score,held,locked,
                   model_version,artifact_sha256,video_ref,canonical_payload
                 ) VALUES (
                   $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20
                 ) RETURNING id`,
                [
                  worker.organization_id,
                  eventId,
                  item.checkpoint_id,
                  item.client_event_id,
                  item.bib,
                  item.t_ms,
                  item.conf,
                  box?.[0] ?? null,
                  box?.[1] ?? null,
                  box?.[2] ?? null,
                  box?.[3] ?? null,
                  item.track_id ?? null,
                  item.frame ?? null,
                  item.det_score ?? null,
                  item.held ?? false,
                  item.locked ?? false,
                  item.model_version,
                  item.artifact_sha256 ?? null,
                  item.video_ref ?? null,
                  JSON.stringify(payload),
                ],
              )
            ).rows[0];
            if (!row) throw new HttpError(500, "INTERNAL", "Falha ao gravar candidato");
            inserted.push(row.id);
          }

          await audit(
            c,
            worker.organization_id,
            null,
            "vision.shadow.candidates.ingested",
            eventId,
            {
              credential_id: worker.credential_id,
              inserted: inserted.length,
              replayed: replayed.length,
            },
            req.id,
          );

          return {
            mode: "shadow",
            event_id: eventId,
            inserted: inserted.length,
            replayed: replayed.length,
            inserted_ids: inserted,
            replayed_ids: replayed,
          };
        },
        worker.organization_id,
      );

      reply.code(result.inserted > 0 ? 201 : 200);
      return result;
    },
  );

  app.get("/api/v1/vision/shadow/events/:eventId/candidates", async (req) => {
    const principal = await auth.authenticate(req);
    const eventId = z.object({ eventId: uuid }).parse(req.params).eventId;
    const q = z
      .object({
        status: z.enum(["suggested", "accepted", "rejected", "all"]).default("all"),
      })
      .parse(req.query ?? {});
    return transaction(
      pool,
      async (c) => {
        const flags = (
          await c.query<{
            vision_shadow_enabled: boolean;
            vision_promote_draft_enabled: boolean;
          }>(
            `SELECT vision_shadow_enabled, vision_promote_draft_enabled
             FROM app.events WHERE organization_id=$1 AND id=$2`,
            [principal.organization_id, eventId],
          )
        ).rows[0];
        if (!flags) throw new HttpError(404, "NOT_FOUND", "Evento não encontrado");
        const rows = (
          await c.query(
            `SELECT id,checkpoint_id,client_event_id,bib,t_ms,conf,track_id,frame,
                    held,locked,model_version,status,received_at,video_ref,
                    reviewed_at,reviewed_by,review_note,reviewed_bib,
                    promoted_observation_id,
                    COALESCE(reviewed_bib, bib) AS effective_bib
             FROM app.vision_candidates
             WHERE organization_id=$1 AND event_id=$2
               AND ($3::text = 'all' OR status=$3)
             ORDER BY
               CASE status WHEN 'suggested' THEN 0 WHEN 'accepted' THEN 1 ELSE 2 END,
               received_at DESC, id DESC
             LIMIT 500`,
            [principal.organization_id, eventId, q.status],
          )
        ).rows;
        const counts = (
          await c.query<{ status: string; n: number }>(
            `SELECT status, count(*)::int AS n FROM app.vision_candidates
             WHERE organization_id=$1 AND event_id=$2 GROUP BY status`,
            [principal.organization_id, eventId],
          )
        ).rows;
        const inbox = (
          await c.query<{
            total: number;
            last_received_at: string | null;
            last_video_ref: string | null;
            last_model_version: string | null;
          }>(
            `SELECT
               count(*)::int AS total,
               max(received_at) AS last_received_at,
               (SELECT video_ref FROM app.vision_candidates
                 WHERE organization_id=$1 AND event_id=$2
                 ORDER BY received_at DESC, id DESC LIMIT 1) AS last_video_ref,
               (SELECT model_version FROM app.vision_candidates
                 WHERE organization_id=$1 AND event_id=$2
                 ORDER BY received_at DESC, id DESC LIMIT 1) AS last_model_version
             FROM app.vision_candidates
             WHERE organization_id=$1 AND event_id=$2`,
            [principal.organization_id, eventId],
          )
        ).rows[0];
        const review = (
          await c.query<{
            suggested: number;
            accepted: number;
            corrected: number;
            rejected: number;
            last_reviewed_at: string | null;
          }>(
            `SELECT
               count(*) FILTER (WHERE status='suggested')::int AS suggested,
               count(*) FILTER (WHERE status='accepted' AND reviewed_bib IS NULL)::int AS accepted,
               count(*) FILTER (WHERE status='accepted' AND reviewed_bib IS NOT NULL)::int AS corrected,
               count(*) FILTER (WHERE status='rejected')::int AS rejected,
               max(reviewed_at) AS last_reviewed_at
             FROM app.vision_candidates
             WHERE organization_id=$1 AND event_id=$2`,
            [principal.organization_id, eventId],
          )
        ).rows[0];
        return {
          items: rows,
          counts: Object.fromEntries(counts.map((r) => [r.status, r.n])),
          vision_shadow_enabled: flags.vision_shadow_enabled,
          vision_promote_draft_enabled: flags.vision_promote_draft_enabled,
          inbox: {
            total: inbox?.total ?? 0,
            last_received_at: inbox?.last_received_at ?? null,
            last_video_ref: inbox?.last_video_ref ?? null,
            last_model_version: inbox?.last_model_version ?? null,
          },
          review: {
            suggested: review?.suggested ?? 0,
            accepted: review?.accepted ?? 0,
            corrected: review?.corrected ?? 0,
            rejected: review?.rejected ?? 0,
            last_reviewed_at: review?.last_reviewed_at ?? null,
          },
        };
      },
      principal.organization_id,
    );
  });

  /** Export de auditoria (CSV ou JSONL) — só candidatos; não cria observations. */
  app.get("/api/v1/vision/shadow/events/:eventId/candidates/export", async (req, reply) => {
    const principal = await auth.authenticate(req);
    const eventId = z.object({ eventId: uuid }).parse(req.params).eventId;
    const q = z
      .object({
        format: z.enum(["csv", "jsonl"]).default("csv"),
        scope: z.enum(["all", "reviewed"]).default("reviewed"),
      })
      .parse(req.query ?? {});
    const rows = await transaction(
      pool,
      async (c) =>
        (
          await c.query(
            `SELECT id,checkpoint_id,client_event_id,bib,t_ms,conf,track_id,frame,
                    held,locked,model_version,status,received_at,video_ref,
                    reviewed_at,reviewed_by,review_note,reviewed_bib,
                    COALESCE(reviewed_bib, bib) AS effective_bib
             FROM app.vision_candidates
             WHERE organization_id=$1 AND event_id=$2
               AND ($3::text = 'all' OR status IN ('accepted','rejected'))
             ORDER BY reviewed_at NULLS LAST, received_at, id`,
            [principal.organization_id, eventId, q.scope],
          )
        ).rows as Array<Record<string, unknown>>,
      principal.organization_id,
    );
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    if (q.format === "jsonl") {
      const body = rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : "");
      return reply
        .header("Content-Type", "application/x-ndjson; charset=utf-8")
        .header(
          "Content-Disposition",
          `attachment; filename="vision-shadow-${eventId.slice(0, 8)}-${stamp}.jsonl"`,
        )
        .send(body);
    }
    const headers = [
      "id",
      "effective_bib",
      "bib",
      "reviewed_bib",
      "status",
      "t_ms",
      "conf",
      "track_id",
      "frame",
      "checkpoint_id",
      "model_version",
      "video_ref",
      "locked",
      "held",
      "received_at",
      "reviewed_at",
      "review_note",
    ];
    const esc = (v: unknown) => {
      const s = v == null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    };
    const lines = [
      headers.join(","),
      ...rows.map((r) => headers.map((h) => esc(r[h])).join(",")),
    ];
    return reply
      .header("Content-Type", "text/csv; charset=utf-8")
      .header(
        "Content-Disposition",
        `attachment; filename="vision-shadow-${eventId.slice(0, 8)}-${stamp}.csv"`,
      )
      .send(lines.join("\n") + "\n");
  });

  /**
   * E2 — promove candidato aceite a observation source=vision_draft.
   * Exige flag no evento; Wiclax filtra vision_draft.
   */
  app.post("/api/v1/vision/shadow/candidates/:id/promote-draft", async (req) => {
    const principal = await auth.authenticate(req);
    const id = z.object({ id: uuid }).parse(req.params).id;
    const body = z
      .object({ note: z.string().trim().max(500).optional() })
      .strict()
      .parse(req.body ?? {});

    return transaction(
      pool,
      async (c) => {
        const cand = (
          await c.query<{
            id: string;
            event_id: string;
            checkpoint_id: string;
            bib: string;
            reviewed_bib: string | null;
            status: string;
            t_ms: number;
            conf: number;
            track_id: number | null;
            video_ref: string | null;
            model_version: string;
            received_at: Date;
            promoted_observation_id: string | null;
            client_event_id: string;
          }>(
            `SELECT id, event_id, checkpoint_id, bib, reviewed_bib, status, t_ms, conf,
                    track_id, video_ref, model_version, received_at, promoted_observation_id,
                    client_event_id
             FROM app.vision_candidates
             WHERE organization_id=$1 AND id=$2 FOR UPDATE`,
            [principal.organization_id, id],
          )
        ).rows[0];
        if (!cand) throw new HttpError(404, "NOT_FOUND", "Candidato não encontrado");

        const event = (
          await c.query<{
            vision_promote_draft_enabled: boolean;
            vision_shadow_enabled: boolean;
          }>(
            `SELECT vision_promote_draft_enabled, vision_shadow_enabled
             FROM app.events WHERE organization_id=$1 AND id=$2 FOR UPDATE`,
            [principal.organization_id, cand.event_id],
          )
        ).rows[0];
        if (!event) throw new HttpError(404, "NOT_FOUND", "Evento não encontrado");
        if (!event.vision_promote_draft_enabled)
          throw new HttpError(
            409,
            "VISION_PROMOTE_DRAFT_DISABLED",
            "Promoção a rascunho desligada neste evento",
          );

        if (cand.status !== "accepted")
          throw new HttpError(
            409,
            "CANDIDATE_NOT_ACCEPTED",
            "Só candidatos aceites podem ser promovidos",
          );
        if (cand.promoted_observation_id)
          throw new HttpError(
            409,
            "ALREADY_PROMOTED",
            "Candidato já foi promovido a rascunho",
          );

        const cp = (
          await c.query<{ id: string; active: boolean }>(
            `SELECT id, active FROM app.checkpoints
             WHERE organization_id=$1 AND event_id=$2 AND id=$3`,
            [principal.organization_id, cand.event_id, cand.checkpoint_id],
          )
        ).rows[0];
        if (!cp?.active)
          throw new HttpError(422, "VALIDATION_ERROR", "Checkpoint inactivo ou inválido");

        const effectiveBib = cand.reviewed_bib ?? cand.bib;

        await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          `${principal.organization_id}:${cand.event_id}:vision-promote:${cand.checkpoint_id}:${effectiveBib}`,
        ]);

        const prior = (
          await c.query<{ id: string }>(
            `SELECT o.id FROM app.observations o
             WHERE o.organization_id=$1 AND o.event_id=$2 AND o.checkpoint_id=$3
               AND o.bib=$4 AND o.source='vision_draft'
             LIMIT 1`,
            [principal.organization_id, cand.event_id, cand.checkpoint_id, effectiveBib],
          )
        ).rows[0];
        if (prior)
          throw new HttpError(
            409,
            "PROMOTE_DUPLICATE",
            "Já existe rascunho vision_draft para este bib neste checkpoint",
          );

        const obsClientId = randomUUID();
        const rawCapturedAt = new Date(cand.received_at).toISOString();
        const canonical = {
          source: "vision_draft",
          vision_candidate_id: cand.id,
          vision_client_event_id: cand.client_event_id,
          checkpoint_id: cand.checkpoint_id,
          bib: effectiveBib,
          t_ms: Number(cand.t_ms),
          conf: Number(cand.conf),
          track_id: cand.track_id,
          video_ref: cand.video_ref,
          model_version: cand.model_version,
          raw_captured_at: rawCapturedAt,
          note: body.note ?? null,
          promoted_by: principal.user_id,
        };

        const obs = (
          await c.query<{ id: string }>(
            `INSERT INTO app.observations(
               organization_id, event_id, checkpoint_id, session_id, device_id,
               client_event_id, bib, raw_captured_at, source, canonical_payload
             ) VALUES ($1,$2,$3,NULL,NULL,$4,$5,$6,'vision_draft',$7)
             RETURNING id`,
            [
              principal.organization_id,
              cand.event_id,
              cand.checkpoint_id,
              obsClientId,
              effectiveBib,
              rawCapturedAt,
              JSON.stringify(canonical),
            ],
          )
        ).rows[0];
        if (!obs) throw new HttpError(500, "INTERNAL", "Falha ao criar rascunho");

        await c.query(
          `UPDATE app.vision_candidates
             SET promoted_observation_id=$3
             WHERE organization_id=$1 AND id=$2`,
          [principal.organization_id, cand.id, obs.id],
        );

        await audit(
          c,
          principal.organization_id,
          principal.user_id,
          "vision.shadow.candidate.promoted",
          cand.id,
          {
            observation_id: obs.id,
            event_id: cand.event_id,
            checkpoint_id: cand.checkpoint_id,
            bib: effectiveBib,
            note: body.note ?? null,
          },
          req.id,
        );

        return {
          candidate_id: cand.id,
          observation_id: obs.id,
          bib: effectiveBib,
          source: "vision_draft",
          wiclax: false,
        };
      },
      principal.organization_id,
    );
  });

  /** Revisão humana — não cria observation; worker não sobrescreve (só INSERT). */
  app.post("/api/v1/vision/shadow/candidates/:id/review", async (req) => {
    const principal = await auth.authenticate(req);
    const id = z.object({ id: uuid }).parse(req.params).id;
    const body = z
      .object({
        action: z.enum(["accept", "reject", "correct"]),
        bib: bibSchema.optional(),
        note: z.string().trim().max(500).optional(),
      })
      .strict()
      .superRefine((v, ctx) => {
        if (v.action === "correct" && !v.bib) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Informe bib ao corrigir",
            path: ["bib"],
          });
        }
      })
      .parse(req.body ?? {});

    return transaction(
      pool,
      async (c) => {
        const current = (
          await c.query<{ id: string; status: string; bib: string }>(
            `SELECT id, status, bib FROM app.vision_candidates
             WHERE organization_id=$1 AND id=$2 FOR UPDATE`,
            [principal.organization_id, id],
          )
        ).rows[0];
        if (!current) throw new HttpError(404, "NOT_FOUND", "Candidato não encontrado");

        const status =
          body.action === "reject" ? "rejected" : ("accepted" as "accepted" | "rejected");
        const reviewedBib = body.action === "correct" ? body.bib! : null;

        const row = (
          await c.query(
            `UPDATE app.vision_candidates SET
               status=$3,
               reviewed_at=now(),
               reviewed_by=$4,
               review_note=$5,
               reviewed_bib=$6
             WHERE organization_id=$1 AND id=$2
             RETURNING id,status,bib,reviewed_bib,reviewed_at,COALESCE(reviewed_bib,bib) AS effective_bib`,
            [
              principal.organization_id,
              id,
              status,
              principal.user_id,
              body.note ?? null,
              reviewedBib,
            ],
          )
        ).rows[0];

        await audit(
          c,
          principal.organization_id,
          principal.user_id,
          "vision.shadow.candidate.reviewed",
          id,
          {
            action: body.action,
            status,
            bib: current.bib,
            reviewed_bib: reviewedBib,
            note: body.note ?? null,
          },
          req.id,
        );
        return row;
      },
      principal.organization_id,
    );
  });

  /** C1 — lista jobs de upload/path deste evento. */
  app.get("/api/v1/vision/shadow/events/:eventId/jobs", async (req) => {
    const principal = await auth.authenticate(req);
    const eventId = z.object({ eventId: uuid }).parse(req.params).eventId;
    return {
      items: listVisionJobs(eventId, principal.organization_id).map((j) => ({
        id: j.id,
        status: j.status,
        video_name: j.video_name,
        max_frames: j.max_frames,
        checkpoint_id: j.checkpoint_id,
        created_at: j.created_at,
        started_at: j.started_at,
        finished_at: j.finished_at,
        error: j.error,
        log_tail: j.log_tail.slice(-1500),
        exit_code: j.exit_code,
      })),
      runtime: assertVisionRuntimeConfigured(),
    };
  });

  app.get("/api/v1/vision/shadow/jobs/:id", async (req) => {
    const principal = await auth.authenticate(req);
    const id = z.object({ id: uuid }).parse(req.params).id;
    const job = getVisionJob(id);
    if (!job || job.organization_id !== principal.organization_id)
      throw new HttpError(404, "NOT_FOUND", "Job não encontrado");
    return {
      id: job.id,
      event_id: job.event_id,
      checkpoint_id: job.checkpoint_id,
      status: job.status,
      video_name: job.video_name,
      max_frames: job.max_frames,
      created_at: job.created_at,
      started_at: job.started_at,
      finished_at: job.finished_at,
      error: job.error,
      log_tail: job.log_tail.slice(-4000),
      exit_code: job.exit_code,
    };
  });

  /** C1 — inicia job a partir de caminho local (ensaio na mesma máquina). */
  app.post(
    "/api/v1/vision/shadow/events/:eventId/jobs",
    { bodyLimit: 64 * 1024, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const principal = await auth.authenticate(req);
      const eventId = z.object({ eventId: uuid }).parse(req.params).eventId;
      const body = z
        .object({
          checkpoint_id: uuid,
          video_path: z.string().trim().min(3).max(500),
          max_frames: z.number().int().min(1).max(500).default(40),
        })
        .strict()
        .parse(req.body ?? {});

      const videoPath = path.resolve(body.video_path);
      if (!existsSync(videoPath))
        throw new HttpError(422, "VALIDATION_ERROR", "Ficheiro de vídeo não encontrado no servidor");
      const ext = path.extname(videoPath).toLowerCase();
      if (![".mp4", ".mov", ".avi", ".mkv", ".webm"].includes(ext))
        throw new HttpError(422, "VALIDATION_ERROR", "Formato de vídeo não suportado");

      await transaction(
        pool,
        async (c) => {
          const event = (
            await c.query<{ vision_shadow_enabled: boolean }>(
              `SELECT vision_shadow_enabled FROM app.events
               WHERE organization_id=$1 AND id=$2`,
              [principal.organization_id, eventId],
            )
          ).rows[0];
          if (!event) throw new HttpError(404, "NOT_FOUND", "Evento não encontrado");
          if (!event.vision_shadow_enabled)
            throw new HttpError(
              409,
              "VISION_SHADOW_DISABLED",
              "Ligue a sombra neste evento antes de enviar vídeo",
            );
          const cp = (
            await c.query(
              `SELECT id FROM app.checkpoints
               WHERE organization_id=$1 AND event_id=$2 AND id=$3`,
              [principal.organization_id, eventId, body.checkpoint_id],
            )
          ).rows[0];
          if (!cp) throw new HttpError(422, "VALIDATION_ERROR", "checkpoint_id inválido");
        },
        principal.organization_id,
      );

      assertVisionRuntimeConfigured();
      const job = await startVisionShadowJob({
        pool,
        organizationId: principal.organization_id,
        userId: principal.user_id,
        eventId,
        checkpointId: body.checkpoint_id,
        videoPath,
        videoName: path.basename(videoPath),
        maxFrames: body.max_frames,
      });
      reply.code(202);
      return {
        id: job.id,
        status: job.status,
        video_name: job.video_name,
        message: "Job enfileirado — o worker Python corre em fundo.",
      };
    },
  );

  /** C1 — upload multipart do vídeo + arranque do job. */
  app.post(
    "/api/v1/vision/shadow/events/:eventId/jobs/upload",
    {
      bodyLimit: 512 * 1024 * 1024,
      config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
    },
    async (req, reply) => {
      const principal = await auth.authenticate(req);
      const eventId = z.object({ eventId: uuid }).parse(req.params).eventId;
      const data = await req.file();
      if (!data) throw new HttpError(422, "VALIDATION_ERROR", "Envie o ficheiro de vídeo");
      const fieldValue = (name: string) => {
        const f = data.fields[name];
        if (!f) return "";
        if (Array.isArray(f)) {
          const first = f[0];
          return first && "value" in first ? String(first.value) : "";
        }
        return "value" in f ? String(f.value) : "";
      };
      const checkpointId = z.string().uuid().parse(fieldValue("checkpoint_id"));
      const maxFrames = z.coerce
        .number()
        .int()
        .min(1)
        .max(500)
        .default(40)
        .parse(fieldValue("max_frames") || 40);

      await transaction(
        pool,
        async (c) => {
          const event = (
            await c.query<{ vision_shadow_enabled: boolean }>(
              `SELECT vision_shadow_enabled FROM app.events
               WHERE organization_id=$1 AND id=$2`,
              [principal.organization_id, eventId],
            )
          ).rows[0];
          if (!event) throw new HttpError(404, "NOT_FOUND", "Evento não encontrado");
          if (!event.vision_shadow_enabled)
            throw new HttpError(
              409,
              "VISION_SHADOW_DISABLED",
              "Ligue a sombra neste evento antes de enviar vídeo",
            );
          const cp = (
            await c.query(
              `SELECT id FROM app.checkpoints
               WHERE organization_id=$1 AND event_id=$2 AND id=$3`,
              [principal.organization_id, eventId, checkpointId],
            )
          ).rows[0];
          if (!cp) throw new HttpError(422, "VALIDATION_ERROR", "checkpoint_id inválido");
        },
        principal.organization_id,
      );

      const saved = await saveUploadStream(data.filename || "video.mp4", data.file);
      assertVisionRuntimeConfigured();
      const job = await startVisionShadowJob({
        pool,
        organizationId: principal.organization_id,
        userId: principal.user_id,
        eventId,
        checkpointId,
        videoPath: saved.absPath,
        videoName: saved.videoName,
        maxFrames,
        deleteAfter: false,
      });
      reply.code(202);
      return {
        id: job.id,
        status: job.status,
        video_name: job.video_name,
        message: "Upload recebido — job enfileirado.",
      };
    },
  );
}
