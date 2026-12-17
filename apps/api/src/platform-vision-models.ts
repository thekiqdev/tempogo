/**
 * Sprint 4 / P5 — catálogo de modelos de visão (Super Admin).
 * Sem upload de artefacto binário; só manifesto/metadados + aprovação.
 */
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { transaction } from "./db.js";
import type { PlatformOptions } from "./platform.js";
import { failure, managementAudit, type PlatformGuard, uuid } from "./platform-management.js";

const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const nameSchema = z.string().trim().min(1).max(120);
const registerBody = z
  .object({
    name: nameSchema,
    label: z.string().trim().min(2).max(160),
    artifact_sha256: sha256,
    artifact_path: z.string().trim().max(500).optional(),
    license_note: z.string().trim().max(500).optional(),
    framework: z.string().trim().max(120).optional(),
    metrics: z.record(z.string(), z.unknown()).optional(),
    links: z
      .object({
        cvat: z.string().url().optional(),
        clearml: z.string().url().optional(),
        docs: z.string().url().optional(),
      })
      .strict()
      .optional(),
    manifest: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const select = `SELECT id,name,label,artifact_sha256,artifact_path,license_note,framework,
  metrics,links,manifest,status,created_at,updated_at,approved_at,approved_by,
  rejected_at,rejected_by,retired_at,retired_by,reason FROM app.vision_models`;

export function registerPlatformVisionModels(
  app: FastifyInstance,
  o: PlatformOptions,
  guard: PlatformGuard,
) {
  app.get("/api/v1/platform/vision/models", async (req) =>
    transaction(o.pool, async (c) => {
      await guard(req, c);
      return {
        items: (await c.query(select + " ORDER BY updated_at DESC")).rows,
        approved: (
          await c.query(select + " WHERE status='approved' LIMIT 1")
        ).rows[0] ?? null,
      };
    }),
  );

  app.post("/api/v1/platform/vision/models", async (req) => {
    const body = registerBody.parse(req.body ?? {});
    return transaction(o.pool, async (c) => {
      const s = await guard(req, c, true);
      const exists = (
        await c.query("SELECT id FROM app.vision_models WHERE name=$1", [body.name])
      ).rows[0];
      if (exists) throw failure("CONFLICT", "Já existe um modelo com este name/version.");
      const row = (
        await c.query(
          `INSERT INTO app.vision_models(
             name,label,artifact_sha256,artifact_path,license_note,framework,metrics,links,manifest
           ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb)
           RETURNING *`,
          [
            body.name,
            body.label,
            body.artifact_sha256,
            body.artifact_path ?? null,
            body.license_note ?? null,
            body.framework ?? null,
            JSON.stringify(body.metrics ?? {}),
            JSON.stringify(body.links ?? {}),
            JSON.stringify(body.manifest ?? { name: body.name }),
          ],
        )
      ).rows[0];
      await managementAudit(
        c,
        s.u.user_id,
        null,
        "vision.model.registered",
        row.id,
        req.id,
        { name: body.name, artifact_sha256: body.artifact_sha256 },
      );
      return row;
    });
  });

  app.post("/api/v1/platform/vision/models/:id/approve", async (req) => {
    const id = z.object({ id: uuid }).parse(req.params).id;
    const body = z
      .object({ reason: z.string().trim().min(5).max(1000).optional() })
      .strict()
      .parse(req.body ?? {});
    return transaction(o.pool, async (c) => {
      const s = await guard(req, c, true);
      await c.query("SELECT pg_advisory_xact_lock(730301)");
      const current = (
        await c.query(select + " WHERE id=$1 FOR UPDATE", [id])
      ).rows[0];
      if (!current) throw failure("NOT_FOUND", "Modelo não encontrado.", 404);
      if (current.status === "approved") return current;

      await c.query(
        `UPDATE app.vision_models SET status='retired', retired_at=now(), retired_by=$1,
           updated_at=now(), reason=COALESCE($2, reason)
         WHERE status='approved'`,
        [s.u.user_id, body.reason ?? "Substituído por nova aprovação"],
      );

      const row = (
        await c.query(
          `UPDATE app.vision_models SET status='approved', approved_at=now(), approved_by=$2,
             rejected_at=NULL, rejected_by=NULL, retired_at=NULL, retired_by=NULL,
             updated_at=now(), reason=$3
           WHERE id=$1 RETURNING *`,
          [id, s.u.user_id, body.reason ?? null],
        )
      ).rows[0];

      await managementAudit(
        c,
        s.u.user_id,
        null,
        "vision.model.approved",
        id,
        req.id,
        { name: row.name, artifact_sha256: row.artifact_sha256 },
        body.reason,
      );
      return row;
    });
  });

  app.post("/api/v1/platform/vision/models/:id/reject", async (req) => {
    const id = z.object({ id: uuid }).parse(req.params).id;
    const body = z
      .object({ reason: z.string().trim().min(5).max(1000) })
      .strict()
      .parse(req.body ?? {});
    return transaction(o.pool, async (c) => {
      const s = await guard(req, c, true);
      const current = (
        await c.query(select + " WHERE id=$1 FOR UPDATE", [id])
      ).rows[0];
      if (!current) throw failure("NOT_FOUND", "Modelo não encontrado.", 404);
      if (current.status === "approved")
        throw failure("CONFLICT", "Desaprove via reverter/aprovar outro; não rejeite o activo.");

      const row = (
        await c.query(
          `UPDATE app.vision_models SET status='rejected', rejected_at=now(), rejected_by=$2,
             updated_at=now(), reason=$3
           WHERE id=$1 RETURNING *`,
          [id, s.u.user_id, body.reason],
        )
      ).rows[0];
      await managementAudit(
        c,
        s.u.user_id,
        null,
        "vision.model.rejected",
        id,
        req.id,
        { name: row.name },
        body.reason,
      );
      return row;
    });
  });

  /** Reverter = aprovar a versão anterior (id) e retirar a actual. */
  app.post("/api/v1/platform/vision/models/:id/revert", async (req) => {
    const id = z.object({ id: uuid }).parse(req.params).id;
    const body = z
      .object({ reason: z.string().trim().min(5).max(1000) })
      .strict()
      .parse(req.body ?? {});
    // Reutilizar approve
    req.params = { id };
    req.body = { reason: body.reason };
    return transaction(o.pool, async (c) => {
      const s = await guard(req, c, true);
      await c.query("SELECT pg_advisory_xact_lock(730301)");
      const target = (await c.query(select + " WHERE id=$1 FOR UPDATE", [id])).rows[0];
      if (!target) throw failure("NOT_FOUND", "Modelo não encontrado.", 404);

      await c.query(
        `UPDATE app.vision_models SET status='retired', retired_at=now(), retired_by=$1,
           updated_at=now(), reason=$2 WHERE status='approved'`,
        [s.u.user_id, body.reason],
      );
      const row = (
        await c.query(
          `UPDATE app.vision_models SET status='approved', approved_at=now(), approved_by=$2,
             rejected_at=NULL, rejected_by=NULL, retired_at=NULL, retired_by=NULL,
             updated_at=now(), reason=$3
           WHERE id=$1 RETURNING *`,
          [id, s.u.user_id, body.reason],
        )
      ).rows[0];
      await managementAudit(
        c,
        s.u.user_id,
        null,
        "vision.model.reverted",
        id,
        req.id,
        { name: row.name },
        body.reason,
      );
      return row;
    });
  });
}

/** Usado pelo worker (role app): modelo tem de estar aprovado. */
export async function assertVisionModelApproved(
  c: pg.PoolClient,
  modelVersion: string,
): Promise<void> {
  const row = (
    await c.query(
      `SELECT id FROM app.vision_models WHERE name=$1 AND status='approved'`,
      [modelVersion],
    )
  ).rows[0];
  if (!row) {
    const { HttpError } = await import("./db.js");
    throw new HttpError(
      409,
      "VISION_MODEL_NOT_APPROVED",
      `Modelo '${modelVersion}' não está aprovado no Super Admin`,
    );
  }
}
