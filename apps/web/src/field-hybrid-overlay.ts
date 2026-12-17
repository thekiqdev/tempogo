/**
 * Híbrido placa-first — o FRCNN (worker) manda no bib; peito local só na posição.
 * Pin track↔peito: uma caixa trava num atleta e não salta para o vizinho.
 * Locked: segue sem reabrir leitura; persiste se o snap falhar alguns frames.
 */

import { iouNorm, type LocalPeito } from "./field-local-peito";

export type ServerTrackView = {
  track_id: number;
  box: [number, number, number, number];
  bib: string;
  locked: boolean;
  at_ms: number;
  det_score?: number;
  conf?: number;
  status?: string;
  hint?: string;
  hint_conf?: number;
  reading?: boolean;
};

export type HybridBox = {
  key: string;
  box: [number, number, number, number];
  bib: string;
  kind: "peito" | "provisional" | "locked";
  source: "local" | "server";
  label: string;
  det_score: number;
  conf: number;
  track_id?: number;
};

export type StickyLock = {
  bib: string;
  box: [number, number, number, number];
  conf: number;
  /** Renova enquanto o track locked ainda reporta; senão expira (anti-fantasma). */
  until_ms: number;
  track_id: number;
};

/** Pin estável: este track_id cola neste peito local / última caixa. */
export type TrackPin = {
  track_id: number;
  local_id: number | null;
  box: [number, number, number, number];
  bib: string;
  kind: HybridBox["kind"];
  until_ms: number;
};

/** Snap genérico (provisional / peito). */
const MATCH_IOU = 0.08;
const MATCH_CENTER = 0.14;
/** Snap locked: apertado o suficiente para não roubar vizinho. */
const MATCH_IOU_LOCKED = 0.1;
const MATCH_CENTER_LOCKED = 0.12;
/** Pin: peito local já associado pode afastar-se um pouco e manter-se. */
const PIN_CENTER = 0.22;
const PIN_IOU = 0.05;
const MAX_BOXES = 8;
const GHOST_PEITO_TTL_MS = 220;
/** Locked sem snap: some rápido fora de ecrã. */
const GHOST_LOCKED_TTL_MS = 280;
const GHOST_PROVISIONAL_TTL_MS = 300;
const PIN_TTL_MS = 350;
/** Sticky mínimo; renovar só com track vivo. */
const STICKY_MS = 250;
const STICKY_CENTER = 0.10;
const STICKY_IOU = 0.10;

function kindRank(kind: HybridBox["kind"]): number {
  if (kind === "locked") return 0;
  if (kind === "provisional") return 1;
  return 2;
}

function center(box: [number, number, number, number]): [number, number] {
  return [(box[0] + box[2]) * 0.5, (box[1] + box[3]) * 0.5];
}

function centerDist(
  a: [number, number, number, number],
  b: [number, number, number, number],
): number {
  const [ax, ay] = center(a);
  const [bx, by] = center(b);
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Mantém o TAMANHO da placa (FRCNN) e só desloca o centro para o peito local.
 * Assim acompanha o atleta sem virar caixa de corpo inteiro.
 */
function anchorPlateToLocal(
  plate: [number, number, number, number],
  body: [number, number, number, number],
): [number, number, number, number] {
  const [px0, py0, px1, py1] = plate;
  const pw = Math.max(0.02, px1 - px0);
  const ph = Math.max(0.02, py1 - py0);
  const [bx, by] = center(body);
  // Placa tipicamente no peito (ligeiramente acima do centro do tronco COCO).
  const cy = Math.max(0.02, Math.min(0.98, by - ph * 0.15));
  const cx = Math.max(0.02, Math.min(0.98, bx));
  let x0 = cx - pw * 0.5;
  let y0 = cy - ph * 0.5;
  let x1 = x0 + pw;
  let y1 = y0 + ph;
  if (x0 < 0) {
    x1 -= x0;
    x0 = 0;
  }
  if (y0 < 0) {
    y1 -= y0;
    y0 = 0;
  }
  if (x1 > 1) {
    x0 -= x1 - 1;
    x1 = 1;
  }
  if (y1 > 1) {
    y0 -= y1 - 1;
    y1 = 1;
  }
  return [
    Math.max(0, Math.min(1, x0)),
    Math.max(0, Math.min(1, y0)),
    Math.max(0, Math.min(1, x1)),
    Math.max(0, Math.min(1, y1)),
  ];
}

/** Fundir caixas sobrepostas: 1 placa = 1 quadrado (preferir locked/provisional). */
function dedupeOverlappingBoxes(boxes: HybridBox[]): HybridBox[] {
  const sorted = [...boxes].sort((a, b) => {
    const kr = kindRank(a.kind) - kindRank(b.kind);
    if (kr !== 0) return kr;
    return b.conf - a.conf;
  });
  const kept: HybridBox[] = [];
  for (const b of sorted) {
    const clash = kept.find((k) => {
      const ov = iouNorm(k.box, b.box);
      const dist = centerDist(k.box, b.box);
      const sameBib = Boolean(k.bib && b.bib && k.bib === b.bib);
      // Mesma placa / overlap forte → descartar o mais fraco.
      if (sameBib && (ov >= 0.12 || dist <= 0.1)) return true;
      if (ov >= 0.28 || dist <= 0.06) return true;
      // Locked/provisional engole peito/"a ler" em cima.
      if (
        (k.kind === "locked" || k.kind === "provisional") &&
        !b.bib &&
        (ov >= 0.15 || dist <= 0.09)
      ) {
        return true;
      }
      return false;
    });
    if (clash) continue;
    kept.push(b);
  }
  return kept.slice(0, MAX_BOXES);
}

function serverLabel(s: ServerTrackView): {
  bib: string;
  kind: HybridBox["kind"];
  label: string;
  conf: number;
  det: number;
} {
  const bib = (s.bib || "").trim();
  const kind: HybridBox["kind"] = bib
    ? s.locked
      ? "locked"
      : "provisional"
    : "peito";
  const det = Number(s.det_score || 0);
  const conf = Number(s.conf || 0);
  const hint = (s.hint || "").trim();
  const hintConf = Number(s.hint_conf || 0);
  let label = bib;
  if (!label) {
    if (hint && hintConf >= 0.7) {
      label = `?${hint} · ${hintConf.toFixed(2)}`;
    } else if (s.reading || s.status === "reading") {
      label = det > 0 ? `a ler · ${det.toFixed(2)}` : "a ler…";
    } else {
      label = det > 0 ? `placa · ${det.toFixed(2)}` : "placa";
    }
  }
  return {
    bib,
    kind,
    label,
    conf: bib ? conf : hintConf || det,
    det,
  };
}

function localStillNear(
  lp: LocalPeito,
  ref: [number, number, number, number],
  maxCenter: number,
  minIou: number,
): boolean {
  const dist = centerDist(lp.box, ref);
  const ov = iouNorm(lp.box, ref);
  return dist <= maxCenter || ov >= minIou;
}

/**
 * Preferir peito já pinado neste track; senão melhor candidato livre.
 * Não rouba peito que outro pin locked já reclama com mais proximidade.
 */
function bestLocalForServer(
  s: ServerTrackView,
  local: LocalPeito[],
  usedLocal: Set<number>,
  locked: boolean,
  pin: TrackPin | null,
  pins: Map<number, TrackPin>,
): LocalPeito | null {
  const refBox = pin?.box ?? s.box;

  if (pin?.local_id != null) {
    const pinned = local.find((lp) => lp.id === pin.local_id);
    if (
      pinned &&
      !usedLocal.has(pinned.id) &&
      localStillNear(pinned, refBox, PIN_CENTER, PIN_IOU)
    ) {
      return pinned;
    }
  }

  const minIou = locked ? MATCH_IOU_LOCKED : MATCH_IOU;
  const maxCenter = locked ? MATCH_CENTER_LOCKED : MATCH_CENTER;
  let best: LocalPeito | null = null;
  let bestScore = Infinity;
  for (const lp of local) {
    if (usedLocal.has(lp.id)) continue;
    const ov = iouNorm(lp.box, s.box);
    const dist = centerDist(lp.box, s.box);
    if (ov < minIou && dist > maxCenter) continue;

    // Não saltar para peito claramente mais perto de outro track pinado.
    let stolen = false;
    for (const other of pins.values()) {
      if (other.track_id === s.track_id) continue;
      if (other.kind !== "locked" && other.kind !== "provisional") continue;
      if (!other.bib) continue;
      const dOther = centerDist(lp.box, other.box);
      if (dOther + 0.03 < dist) {
        stolen = true;
        break;
      }
    }
    if (stolen) continue;

    const score = dist * 5 + (1 - ov);
    if (score < bestScore) {
      bestScore = score;
      best = lp;
    }
  }
  return best;
}

/**
 * Actualiza sticky a partir de locked.
 * Renova prazo enquanto o track locked continua a reportar (seguir o atleta).
 */
export function updateStickyLocks(
  prev: Map<string, StickyLock>,
  boxes: HybridBox[],
  nowMs: number,
): Map<string, StickyLock> {
  const next = new Map<string, StickyLock>();
  for (const [bib, st] of prev) {
    if (st.until_ms > nowMs) next.set(bib, { ...st });
  }
  for (const b of boxes) {
    if (b.kind !== "locked" || !b.bib) continue;
    const existing = next.get(b.bib);
    if (existing) {
      existing.box = b.box;
      existing.conf = Math.max(existing.conf, b.conf);
      if (b.track_id != null && b.track_id > 0) existing.track_id = b.track_id;
      // Seguir: renovar só com track vivo.
      existing.until_ms = nowMs + STICKY_MS;
      continue;
    }
    next.set(b.bib, {
      bib: b.bib,
      box: b.box,
      conf: b.conf,
      until_ms: nowMs + STICKY_MS,
      track_id: b.track_id ?? 0,
    });
  }
  return next;
}

/**
 * Sticky só cola no peito local se ainda for o MESMO sítio.
 * Preferir pin do track_id sticky quando existir.
 */
export function applyStickyLocks(
  boxes: HybridBox[],
  sticky: Map<string, StickyLock>,
  local: LocalPeito[],
  nowMs: number,
): HybridBox[] {
  const usedBib = new Set(boxes.filter((b) => b.bib).map((b) => b.bib));
  const out = [...boxes];
  const sortedLocal = [...local].sort((a, b) => b.score - a.score);

  for (const st of sticky.values()) {
    if (st.until_ms <= nowMs) continue;
    if (usedBib.has(st.bib)) continue;

    if (
      st.track_id > 0 &&
      boxes.some((b) => b.track_id === st.track_id)
    ) {
      continue;
    }

    let bestLp: LocalPeito | null = null;
    let bestScore = Infinity;
    for (const lp of sortedLocal) {
      const dist = centerDist(lp.box, st.box);
      const ov = iouNorm(lp.box, st.box);
      if (dist > STICKY_CENTER && ov < STICKY_IOU) continue;
      const taken = boxes.some((b) => {
        const d = centerDist(b.box, lp.box);
        const o = iouNorm(b.box, lp.box);
        return d <= MATCH_CENTER_LOCKED || o >= MATCH_IOU_LOCKED;
      });
      if (taken) continue;
      const score = dist * 5 + (1 - ov);
      if (score < bestScore) {
        bestScore = score;
        bestLp = lp;
      }
    }
    if (!bestLp) {
      // Sem peito local: NÃO manter verde no ar — atleta já saiu.
      continue;
    }
    usedBib.add(st.bib);
    out.push({
      key: `hyb-sticky-${st.bib}`,
      box: anchorPlateToLocal(st.box, bestLp.box),
      bib: st.bib,
      kind: "locked",
      source: "local",
      label: st.bib,
      det_score: bestLp.score,
      conf: st.conf,
      track_id: st.track_id || undefined,
    });
  }
  out.sort((a, b) => kindRank(a.kind) - kindRank(b.kind));
  return dedupeOverlappingBoxes(out);
}

export function fuseLocalAndServer(
  local: LocalPeito[],
  server: ServerTrackView[],
  nowMs: number,
  serverTtlMs: number,
  pins: Map<number, TrackPin> = new Map(),
): HybridBox[] {
  const aliveServer = server.filter((s) => {
    const age = nowMs - s.at_ms;
    return age >= 0 && age <= serverTtlMs;
  });

  const usedLocal = new Set<number>();
  const out: HybridBox[] = [];
  const nextPins = new Map<number, TrackPin>();

  const serverSorted = [...aliveServer].sort((a, b) => {
    const pa = a.locked && a.bib ? 0 : a.bib ? 1 : 2;
    const pb = b.locked && b.bib ? 0 : b.bib ? 1 : 2;
    if (pa !== pb) return pa - pb;
    return Number(b.det_score || 0) - Number(a.det_score || 0);
  });

  // Limpar pins expirados; manter os vivos para anti-roubo.
  for (const [tid, pin] of pins) {
    if (pin.until_ms > nowMs) nextPins.set(tid, { ...pin });
  }

  for (const s of serverSorted) {
    const age = nowMs - s.at_ms;
    const meta = serverLabel(s);
    const hasSignal = Boolean(
      meta.bib || s.hint || s.reading || s.status === "reading",
    );
    const locked = meta.kind === "locked";
    const provisional = meta.kind === "provisional";
    const pin = nextPins.get(s.track_id) ?? null;

    const lp = bestLocalForServer(
      s,
      local,
      usedLocal,
      locked || provisional,
      pin,
      nextPins,
    );

    if (!lp) {
      if (!hasSignal && age > GHOST_PEITO_TTL_MS) continue;
      if (locked && age > GHOST_LOCKED_TTL_MS) continue;
      if (provisional && age > GHOST_PROVISIONAL_TTL_MS) continue;
      if (!hasSignal && meta.kind === "peito" && age > GHOST_PEITO_TTL_MS) {
        continue;
      }
    } else {
      usedLocal.add(lp.id);
    }

    // Geometria = placa FRCNN (modelo treinado). Local só ancora se houver match.
    const plateBox: [number, number, number, number] = s.box;
    let box = plateBox;
    let source: HybridBox["source"] = "server";
    if (lp) {
      // Seguir centro sem mudar o tamanho da placa do modelo.
      box = anchorPlateToLocal(plateBox, lp.box);
      source = "local";
    }
    // Sem snap fresco: geometria = servidor (não congelar pin.box → fantasma).

    // Locked: nunca voltar a mostrar "a ler" — label = bib.
    const label = locked && meta.bib ? meta.bib : meta.label;

    out.push({
      key: `hyb-s${s.track_id}`,
      box,
      bib: meta.bib,
      kind: meta.kind,
      source,
      label,
      det_score: Math.max(lp?.score ?? 0, meta.det),
      conf: meta.conf,
      track_id: s.track_id,
    });

    nextPins.set(s.track_id, {
      track_id: s.track_id,
      local_id: lp?.id ?? pin?.local_id ?? null,
      box,
      bib: meta.bib || pin?.bib || "",
      kind: meta.kind,
      until_ms: nowMs + PIN_TTL_MS,
    });
  }

  // Actualizar mapa de pins in-place (campo guarda o ref).
  pins.clear();
  for (const [tid, pin] of nextPins) pins.set(tid, pin);

  out.sort((a, b) => kindRank(a.kind) - kindRank(b.kind));
  return dedupeOverlappingBoxes(out);
}
