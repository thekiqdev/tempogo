/**
 * Overlay live: último snapshot de tracks por acesso câmara (memória).
 * O worker POST a cada frame; o telemóvel lê em /field/vision/status.
 */

export type LiveTrack = {
  track_id: number;
  box: [number, number, number, number];
  bib: string | null;
  conf: number;
  det_score: number;
  locked: boolean;
  /** peito | reading | hint | provisional | confirming | locked */
  status?: string;
  hint?: string | null;
  hint_conf?: number;
  reading?: boolean;
  /** Candidato já enfileirado/publicado (UI: verde só com isto). */
  published?: boolean;
};

export type LiveTracksSnapshot = {
  access_id: string;
  event_id: string;
  checkpoint_id: string;
  at_ms: number;
  frame_w: number;
  frame_h: number;
  tracks: LiveTrack[];
};

const byAccess = new Map<string, LiveTracksSnapshot>();
const TTL_MS = 4000;

export function putLiveTracks(snap: LiveTracksSnapshot) {
  byAccess.set(snap.access_id, { ...snap, at_ms: Date.now() });
}

export function getLiveTracks(
  accessId: string,
  opts?: { event_id?: string; checkpoint_id?: string; max_age_ms?: number },
): LiveTracksSnapshot | null {
  const snap = byAccess.get(accessId);
  if (!snap) return null;
  const maxAge = opts?.max_age_ms ?? TTL_MS;
  if (Date.now() - snap.at_ms > maxAge) return null;
  if (opts?.event_id && snap.event_id !== opts.event_id) return null;
  if (opts?.checkpoint_id && snap.checkpoint_id !== opts.checkpoint_id) return null;
  return snap;
}
