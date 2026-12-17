/**
 * Limiares de confiabilidade da visão (por evento).
 * O worker live lê via /vision/shadow/events/:id/live-status.
 */

import { z } from "zod";

export type VisionReliability = {
  min_confidence: number;
  lock_conf: number;
  instant_lock_conf: number;
  confirm_lock: number;
  score_thresh: number;
  ocr_top_k: number;
  /** Atraso só do preview no telemóvel (ms). WHIP/worker ao vivo. */
  preview_delay_ms: number;
};

export const VISION_RELIABILITY_DEFAULTS: VisionReliability = {
  /** Confiança mínima do OCR para aceitar bib oficial. */
  min_confidence: 0.3,
  /** Confiança para contar confirmação de lock (Sprint 3). */
  lock_conf: 0.72,
  /** 1 leitura >= isto → lock imediato (Sprint 3). */
  instant_lock_conf: 0.80,
  /** Leituras iguais >= lock_conf para travar (1 = 1ª boa). */
  confirm_lock: 1,
  /** Score mínimo do detector de peito (FRCNN). */
  score_thresh: 0.5,
  /** Máx. peitos com OCR por frame. */
  ocr_top_k: 8,
  /** Preview atrasado no ecrã (0 = vídeo ao vivo). */
  preview_delay_ms: 250,
};

const conf = z.number().finite().min(0).max(1);
const confLoose = z.number().finite().min(0).max(1);

export const visionReliabilityPatchSchema = z
  .object({
    min_confidence: confLoose.optional(),
    lock_conf: conf.optional(),
    instant_lock_conf: conf.optional(),
    confirm_lock: z.number().int().min(1).max(5).optional(),
    score_thresh: conf.optional(),
    ocr_top_k: z.number().int().min(1).max(16).optional(),
    preview_delay_ms: z.number().int().min(0).max(8000).optional(),
  })
  .strict();

export type VisionReliabilityPatch = z.infer<typeof visionReliabilityPatchSchema>;

export function normalizeVisionReliability(raw: unknown): VisionReliability {
  const base: VisionReliability = { ...VISION_RELIABILITY_DEFAULTS };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const o = raw as Record<string, unknown>;
  const clamp01 = (v: unknown, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;
  base.min_confidence = clamp01(o.min_confidence, base.min_confidence);
  base.lock_conf = clamp01(o.lock_conf, base.lock_conf);
  base.instant_lock_conf = clamp01(o.instant_lock_conf, base.instant_lock_conf);
  base.score_thresh = clamp01(o.score_thresh, base.score_thresh);
  if (typeof o.confirm_lock === "number" && Number.isFinite(o.confirm_lock)) {
    base.confirm_lock = Math.min(5, Math.max(1, Math.round(o.confirm_lock)));
  }
  if (typeof o.ocr_top_k === "number" && Number.isFinite(o.ocr_top_k)) {
    base.ocr_top_k = Math.min(16, Math.max(1, Math.round(o.ocr_top_k)));
  }
  if (typeof o.preview_delay_ms === "number" && Number.isFinite(o.preview_delay_ms)) {
    base.preview_delay_ms = Math.min(8000, Math.max(0, Math.round(o.preview_delay_ms)));
  }
  // instant não pode ser abaixo de lock_conf (senão confirm nunca conta).
  if (base.instant_lock_conf < base.lock_conf) {
    base.instant_lock_conf = base.lock_conf;
  }
  return base;
}

export function mergeVisionReliability(
  current: unknown,
  patch: VisionReliabilityPatch,
): VisionReliability {
  return normalizeVisionReliability({
    ...normalizeVisionReliability(current),
    ...patch,
  });
}
