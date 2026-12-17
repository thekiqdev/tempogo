/**
 * Preview atrasado SÓ no ecrã.
 * O WHIP/MediaMTX/worker continuam a receber o MediaStream AO VIVO
 * (getUserMedia → WHIP). Este canvas nunca é enviado ao worker.
 */

export type PreviewDelayHandle = {
  stop: () => void;
  /** Atraso actual de visualização (ms). */
  getDelayMs: () => number;
  /** Ajusta o atraso do ecrã (não afecta o stream WHIP). */
  setDelayMs: (ms: number) => void;
};

/** Preview fluido no telemóvel (antes 15 → engasgava). */
const CAPTURE_FPS = 30;

/**
 * Esconde o <video> ao vivo no ecrã e desenha num <canvas> com atraso.
 * O elemento <video> mantém srcObject = stream vivo (fonte do WHIP).
 */
export function startDelayedPreview(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  delayMs: number,
): PreviewDelayHandle {
  let delay = Math.max(0, Math.min(8000, Math.round(delayMs)));
  // ~8.3 s de buffer a 30 fps (presets até 8000 ms).
  const slotCount = 250;
  const slots: { t: number; ready: boolean }[] = Array.from({ length: slotCount }, () => ({
    t: 0,
    ready: false,
  }));
  const buffers: HTMLCanvasElement[] = Array.from({ length: slotCount }, () => {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 360;
    return c;
  });

  let writeIdx = 0;
  let raf = 0;
  let lastCapture = 0;
  let stopped = false;

  // Fonte viva fica invisível; WHIP já agarrou as tracks do mesmo stream.
  video.classList.add("is-delayed-source");
  canvas.classList.add("is-delayed-preview");
  canvas.hidden = false;

  const captureInterval = 1000 / CAPTURE_FPS;

  const tick = (now: number) => {
    if (stopped) return;
    raf = requestAnimationFrame(tick);

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw < 16 || vh < 16) return;

    if (now - lastCapture >= captureInterval) {
      lastCapture = now;
      const buf = buffers[writeIdx]!;
      const slot = slots[writeIdx]!;
      if (buf.width !== vw || buf.height !== vh) {
        buf.width = vw;
        buf.height = vh;
      }
      const bctx = buf.getContext("2d", { alpha: false });
      if (bctx) {
        bctx.drawImage(video, 0, 0, vw, vh);
        slot.t = now;
        slot.ready = true;
        writeIdx = (writeIdx + 1) % slotCount;
      }
    }

    const target = now - delay;
    let best = -1;
    let bestDt = Number.POSITIVE_INFINITY;
    for (let i = 0; i < slotCount; i++) {
      const s = slots[i]!;
      if (!s.ready) continue;
      const dt = target - s.t;
      // Só frames no passado (≤ target).
      if (dt >= -40 && Math.abs(dt) < bestDt) {
        bestDt = Math.abs(dt);
        best = i;
      }
    }
    if (best < 0) {
      for (let i = 0; i < slotCount; i++) {
        if (slots[i]!.ready) {
          best = i;
          break;
        }
      }
    }
    if (best < 0) return;

    const src = buffers[best]!;
    if (canvas.width !== src.width || canvas.height !== src.height) {
      canvas.width = src.width;
      canvas.height = src.height;
    }
    const ctx = canvas.getContext("2d", { alpha: false });
    if (ctx) ctx.drawImage(src, 0, 0);
  };

  raf = requestAnimationFrame(tick);

  return {
    getDelayMs: () => delay,
    setDelayMs: (ms: number) => {
      delay = Math.max(0, Math.min(8000, Math.round(ms)));
    },
    stop: () => {
      stopped = true;
      cancelAnimationFrame(raf);
      video.classList.remove("is-delayed-source");
      canvas.classList.remove("is-delayed-preview");
      canvas.hidden = true;
    },
  };
}
