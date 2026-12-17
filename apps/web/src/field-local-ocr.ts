/**
 * Sprint 3 — OCR local (Tesseract) em crops de peito.
 * Só UI provisória; o lock oficial continua a ser do worker.
 */

import type { LocalPeito } from "./field-local-peito";

export type LocalBibHint = {
  peitoId: number;
  bib: string;
  conf: number;
  at_ms: number;
};

type TessWorker = {
  recognize: (image: HTMLCanvasElement | string) => Promise<{
    data: { text: string; confidence: number };
  }>;
  terminate: () => Promise<void>;
};

let workerPromise: Promise<TessWorker | null> | null = null;

async function getWorker(): Promise<TessWorker | null> {
  if (!workerPromise) {
    workerPromise = (async () => {
      try {
        const Tesseract = await import("tesseract.js");
        const w = await Tesseract.createWorker("eng", 1, {
          logger: () => undefined,
        });
        // SINGLE_LINE — bibs horizontais.
        await w.setParameters({
          tessedit_char_whitelist: "0123456789",
          tessedit_pageseg_mode: Tesseract.PSM.SINGLE_LINE,
        });
        return w as unknown as TessWorker;
      } catch (e) {
        console.warn("[field-local-ocr] Tesseract indisponível", e);
        return null;
      }
    })();
  }
  return workerPromise;
}

function extractBib(text: string, preferDigits = 4): string | null {
  const digits = (text || "").replace(/\D+/g, "");
  if (!digits) return null;
  // Preferir bloco com tamanho típico de bib; senão o maior grupo 3–5.
  if (preferDigits > 0) {
    const re = new RegExp(`\\d{${preferDigits}}`, "g");
    const hits = digits.match(re);
    if (hits?.length) return hits.sort((a, b) => b.length - a.length)[0]!;
  }
  const groups = digits.match(/\d{3,5}/g);
  if (groups?.length) return groups.sort((a, b) => b.length - a.length)[0]!;
  if (digits.length >= 3 && digits.length <= 5) return digits;
  return null;
}

function cropPeitoToCanvas(
  video: HTMLVideoElement,
  box: [number, number, number, number],
): HTMLCanvasElement | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  const x0 = Math.floor(box[0] * vw);
  const y0 = Math.floor(box[1] * vh);
  const x1 = Math.ceil(box[2] * vw);
  const y1 = Math.ceil(box[3] * vh);
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 24 || h < 16) return null;
  // Upscale leve ajuda Tesseract em telemóvel.
  const scale = Math.min(3, Math.max(2, 120 / Math.max(w, 1)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(video, x0, y0, w, h, 0, 0, canvas.width, canvas.height);
  // Contraste simples (peitos claros / escuros).
  try {
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const g = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
      const v = g < 140 ? Math.max(0, g * 0.7) : Math.min(255, g * 1.25);
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
  } catch {
    /* ignore */
  }
  return canvas;
}

/**
 * Agenda OCR local nos peitos maiores sem hint recente.
 * Devolve stop().
 */
export function startLocalOcrLoop(
  video: HTMLVideoElement,
  getPeitos: () => LocalPeito[],
  onHint: (hint: LocalBibHint) => void,
  opts?: {
    intervalMs?: number;
    maxPerTick?: number;
    minAreaFrac?: number;
    preferDigits?: number;
    cooldownMs?: number;
  },
): () => void {
  const intervalMs = Math.max(250, opts?.intervalMs ?? 450);
  const maxPerTick = Math.max(1, opts?.maxPerTick ?? 2);
  const minAreaFrac = opts?.minAreaFrac ?? 0.004;
  const preferDigits = opts?.preferDigits ?? 4;
  const cooldownMs = opts?.cooldownMs ?? 2500;
  let stopped = false;
  let timer: number | null = null;
  let busy = false;
  const lastTry = new Map<number, number>();
  const lastOk = new Map<number, LocalBibHint>();

  const tick = async () => {
    if (stopped) return;
    if (busy || video.readyState < 2) {
      timer = window.setTimeout(() => void tick(), intervalMs);
      return;
    }
    busy = true;
    try {
      const worker = await getWorker();
      if (!worker || stopped) return;
      const now = Date.now();
      const peitos = [...getPeitos()]
        .filter((p) => {
          const area = (p.box[2] - p.box[0]) * (p.box[3] - p.box[1]);
          if (area < minAreaFrac) return false;
          const ok = lastOk.get(p.id);
          if (ok && now - ok.at_ms < cooldownMs * 2) return false;
          const tried = lastTry.get(p.id) ?? 0;
          return now - tried >= cooldownMs;
        })
        .sort((a, b) => {
          const aa = (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
          const bb = (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]);
          return bb - aa || b.score - a.score;
        })
        .slice(0, maxPerTick);

      for (const p of peitos) {
        if (stopped) break;
        lastTry.set(p.id, Date.now());
        const canvas = cropPeitoToCanvas(video, p.box);
        if (!canvas) continue;
        try {
          const { data } = await worker.recognize(canvas);
          const bib = extractBib(data.text, preferDigits);
          const conf = Math.max(0, Math.min(1, (data.confidence || 0) / 100));
          if (bib && conf >= 0.35) {
            const hint: LocalBibHint = {
              peitoId: p.id,
              bib,
              conf,
              at_ms: Date.now(),
            };
            lastOk.set(p.id, hint);
            if (!stopped) onHint(hint);
          }
        } catch {
          /* crop/OCR falhou */
        }
      }
    } finally {
      busy = false;
      if (!stopped) timer = window.setTimeout(() => void tick(), intervalMs);
    }
  };

  void tick();
  return () => {
    stopped = true;
    if (timer != null) window.clearTimeout(timer);
  };
}
