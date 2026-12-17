/**
 * Sprint 2 — peito local no telemóvel (COCO-SSD lite).
 * Caixas no mesmo frame do preview; bib/lock continuam a vir do worker.
 */

export type LocalPeito = {
  id: number;
  /** Normalizado 0–1 no frame do vídeo. */
  box: [number, number, number, number];
  score: number;
  at_ms: number;
};

type DetectSource = HTMLVideoElement | HTMLCanvasElement;

type CocoModel = {
  detect: (
    img: DetectSource,
    maxNumBoxes?: number,
    minScore?: number,
  ) => Promise<Array<{ bbox: [number, number, number, number]; class: string; score: number }>>;
};

function sourceSize(src: DetectSource): { w: number; h: number; ready: boolean } {
  if (src instanceof HTMLVideoElement) {
    return {
      w: src.videoWidth,
      h: src.videoHeight,
      ready: src.readyState >= 2 && src.videoWidth > 0,
    };
  }
  return {
    w: src.width,
    h: src.height,
    ready: src.width > 16 && src.height > 16,
  };
}

let modelPromise: Promise<CocoModel | null> | null = null;

async function loadModel(): Promise<CocoModel | null> {
  if (!modelPromise) {
    modelPromise = (async () => {
      try {
        await import("@tensorflow/tfjs");
        const cocoSsd = await import("@tensorflow-models/coco-ssd");
        // lite = mais rápido em telemóvel
        return (await cocoSsd.load({ base: "lite_mobilenet_v2" })) as CocoModel;
      } catch (e) {
        console.warn("[field-local-peito] modelo indisponível", e);
        return null;
      }
    })();
  }
  return modelPromise;
}

/** Pessoa COCO → região peito (mesma ideia do torso_crop do worker). */
export function personBBoxToPeito(
  x: number,
  y: number,
  w: number,
  h: number,
  frameW: number,
  frameH: number,
): [number, number, number, number] | null {
  if (!(w > 8 && h > 8 && frameW > 0 && frameH > 0)) return null;
  const top = 0.15;
  const bottom = 0.55;
  const x0 = x + w * 0.18;
  const x1 = x + w * 0.82;
  const y0 = y + h * top;
  const y1 = y + h * bottom;
  const nx0 = Math.max(0, Math.min(1, x0 / frameW));
  const ny0 = Math.max(0, Math.min(1, y0 / frameH));
  const nx1 = Math.max(0, Math.min(1, x1 / frameW));
  const ny1 = Math.max(0, Math.min(1, y1 / frameH));
  if (!(nx1 > nx0 + 0.01 && ny1 > ny0 + 0.01)) return null;
  return [nx0, ny0, nx1, ny1];
}

export function iouNorm(
  a: [number, number, number, number],
  b: [number, number, number, number],
): number {
  const ix0 = Math.max(a[0], b[0]);
  const iy0 = Math.max(a[1], b[1]);
  const ix1 = Math.min(a[2], b[2]);
  const iy1 = Math.min(a[3], b[3]);
  const iw = Math.max(0, ix1 - ix0);
  const ih = Math.max(0, iy1 - iy0);
  const inter = iw * ih;
  if (inter <= 0) return 0;
  const areaA = Math.max(1e-6, (a[2] - a[0]) * (a[3] - a[1]));
  const areaB = Math.max(1e-6, (b[2] - b[0]) * (b[3] - b[1]));
  return inter / (areaA + areaB - inter);
}

/**
 * Loop de detecção local. Devolve stop().
 * intervalMs ~120 → ~8 fps (bom equilíbrio telemóvel).
 */
export function startLocalPeitoLoop(
  source: DetectSource,
  onPeitos: (peitos: LocalPeito[]) => void,
  opts?: { intervalMs?: number; minScore?: number; maxPeople?: number },
): () => void {
  const intervalMs = Math.max(80, opts?.intervalMs ?? 120);
  const minScore = opts?.minScore ?? 0.45;
  const maxPeople = opts?.maxPeople ?? 12;
  let stopped = false;
  let timer: number | null = null;
  let nextId = 1;
  let prev: LocalPeito[] = [];
  let busy = false;

  void (async () => {
    const model = await loadModel();
    if (stopped || !model) {
      onPeitos([]);
      return;
    }

    const tick = async () => {
      if (stopped) return;
      const { w: vw, h: vh, ready } = sourceSize(source);
      if (busy || !ready) {
        timer = window.setTimeout(() => void tick(), intervalMs);
        return;
      }
      busy = true;
      try {
        const preds = await model.detect(source, maxPeople, minScore);
        const now = Date.now();
        const candidates: LocalPeito[] = [];
        for (const p of preds) {
          if (p.class !== "person" || p.score < minScore) continue;
          const [x, y, bw, bh] = p.bbox;
          const peito = personBBoxToPeito(x, y, bw, bh, vw, vh);
          if (!peito) continue;
          candidates.push({ id: 0, box: peito, score: p.score, at_ms: now });
        }
        // NMS local apertado — evita dezenas de peitos sobrepostos.
        candidates.sort((a, b) => b.score - a.score);
        const fresh: LocalPeito[] = [];
        for (const c of candidates) {
          if (fresh.some((k) => iouNorm(c.box, k.box) >= 0.28)) continue;
          let id = 0;
          let best = 0.2;
          for (const old of prev) {
            const ov = iouNorm(c.box, old.box);
            if (ov > best) {
              best = ov;
              id = old.id;
            }
          }
          if (!id) id = nextId++;
          fresh.push({ ...c, id });
          if (fresh.length >= maxPeople) break;
        }
        prev = fresh;
        if (!stopped) onPeitos(fresh);
      } catch {
        /* frame perdido — ignorar */
      } finally {
        busy = false;
        if (!stopped) timer = window.setTimeout(() => void tick(), intervalMs);
      }
    };

    void tick();
  })();

  return () => {
    stopped = true;
    if (timer != null) window.clearTimeout(timer);
  };
}
