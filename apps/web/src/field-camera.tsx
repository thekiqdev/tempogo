import { useEffect, useMemo, useRef, useState } from "react";
import { FieldError, request } from "./field-api";
import {
  applyStickyLocks,
  fuseLocalAndServer,
  updateStickyLocks,
  type ServerTrackView,
  type StickyLock,
  type TrackPin,
} from "./field-hybrid-overlay";
import { startLocalPeitoLoop, type LocalPeito } from "./field-local-peito";
import {
  startDelayedPreview,
  type PreviewDelayHandle,
} from "./field-preview-delay";
import type { FieldSession } from "./field-store";
import { startWhipPublish, stopWhipPublish, type WhipSession } from "./field-whip";

/**
 * Atraso leve SÓ do ecrã para alinhar caixas FRCNN.
 * WHIP/worker continuam ao vivo. 0 = sem atraso.
 */
/** Default se o evento ainda não tiver preview_delay_ms. */
const DEFAULT_DELAY_MS = 250;
/** Máximo alinhado ao buffer do preview atrasado. */
const DELAY_MAX_MS = 8000;

type VisionCandidate = {
  id: string;
  bib: string;
  effective_bib: string;
  t_ms: number;
  conf: number;
  track_id: number | null;
  status: string;
  received_at: string;
  video_ref: string | null;
  box?: [number, number, number, number] | null;
};

type CameraScreen = "camera" | "leituras";
type JobStatus = "queued" | "running" | "succeeded" | "failed";
type CaptureMode = "stream" | "chunks";

type LiveOverlayTrack = {
  track_id: number;
  box: [number, number, number, number];
  bib: string | null;
  conf: number;
  det_score: number;
  locked: boolean;
  status?: string;
  hint?: string | null;
  hint_conf?: number;
  reading?: boolean;
  published?: boolean;
};

type VisionStatus = {
  vision_shadow_enabled: boolean;
  capture_mode?: CaptureMode;
  preview_delay_ms?: number;
  live_stream?: {
    path: string;
    whip_url: string;
    rtsp_url: string | null;
  } | null;
  live_overlay?: {
    at_ms: number;
    age_ms: number;
    frame_w: number;
    frame_h: number;
    tracks: LiveOverlayTrack[];
  } | null;
};

function clampPreviewDelayMs(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_DELAY_MS;
  return Math.max(0, Math.min(DELAY_MAX_MS, Math.round(n)));
}

function pickRecorderMime(): string | undefined {
  const options = ["video/webm;codecs=vp8", "video/webm", "video/mp4"];
  for (const m of options) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) return m;
  }
  return undefined;
}

function currentScreen(): CameraScreen {
  return location.hash.slice(1) === "leituras" ? "leituras" : "camera";
}

function jobStatusLabel(status: JobStatus | null): string {
  switch (status) {
    case "queued":
      return "Na fila";
    case "running":
      return "A processar";
    case "succeeded":
      return "Processado";
    case "failed":
      return "Falhou";
    default:
      return "";
  }
}

function shortJobError(message: string | null | undefined): string {
  const text = (message ?? "").trim().replace(/\s+/g, " ");
  if (!text) return "Processamento falhou";
  return text.length > 160 ? text.slice(0, 157) + "…" : text;
}

function formatPassTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatAge(iso: string, nowMs: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const sec = Math.max(0, Math.round((nowMs - t) / 1000));
  if (sec < 3) return "agora";
  if (sec < 60) return `há ${sec}s`;
  return `há ${Math.floor(sec / 60)}m`;
}

/** HUD “NOVO” só uns segundos — evita overlay do bib anterior sobre o atleta seguinte. */
const HUD_TTL_MS = 3_000;
/**
 * TTL curto: evita fantasma verde após o atleta sair do ecrã.
 */
const BOX_TTL_MS = 700;
/** Overlay mais frequente = confirmação visual mais cedo no preview. */
const LIVE_POLL_MS = 50;
const IDLE_POLL_MS = 2500;
/** Extrapolação leve entre polls — o snap local manda na posição. */
const BOX_PREDICT_MAX_MS = 180;
const BOX_PREDICT_LOCKED_MS = 120;

type BoxKind = "peito" | "provisional" | "locked";

type SmoothTrack = {
  box: [number, number, number, number];
  vx: number;
  vy: number;
  at_ms: number;
  bib: string;
  kind: BoxKind;
  det_score: number;
  conf: number;
  status?: string;
  hint?: string;
  hint_conf?: number;
  reading?: boolean;
  published?: boolean;
};

function trackKind(bib: string, locked: boolean): BoxKind {
  if (!bib) return "peito";
  return locked ? "locked" : "provisional";
}

/**
 * Box normalizado 0–1 (ou pixels legado) → rect no preview com object-fit: cover.
 * Preferir sempre 0–1 vindos do worker (mesmo espaço visual independente da resolução).
 */
function mapBoxToPreview(
  box: [number, number, number, number],
  video: HTMLVideoElement,
  stage: HTMLElement,
): { left: number; top: number; width: number; height: number } | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const cw = stage.clientWidth;
  const ch = stage.clientHeight;
  if (!vw || !vh || !cw || !ch) return null;
  let [x0, y0, x1, y1] = box;
  if (!(x1 > x0 && y1 > y0)) return null;
  const normalized = x1 <= 1.5 && y1 <= 1.5 && x0 >= -0.05 && y0 >= -0.05;
  if (normalized) {
    x0 *= vw;
    y0 *= vh;
    x1 *= vw;
    y1 *= vh;
  }
  const scale = Math.max(cw / vw, ch / vh);
  const dispW = vw * scale;
  const dispH = vh * scale;
  const ox = (cw - dispW) / 2;
  const oy = (ch - dispH) / 2;
  return {
    left: ox + x0 * scale,
    top: oy + y0 * scale,
    width: (x1 - x0) * scale,
    height: (y1 - y0) * scale,
  };
}

export function FieldCamera({
  session,
  onExit,
}: {
  session: FieldSession;
  onExit: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const delayCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const whipRef = useRef<WhipSession | null>(null);
  const previewDelayRef = useRef<PreviewDelayHandle | null>(null);
  const uploading = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const [screen, setScreen] = useState<CameraScreen>(currentScreen);
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [shadowOn, setShadowOn] = useState<boolean | null>(null);
  const [captureMode, setCaptureMode] = useState<CaptureMode>("chunks");
  const [liveStream, setLiveStream] = useState<VisionStatus["live_stream"]>(null);
  const [liveOverlay, setLiveOverlay] = useState<VisionStatus["live_overlay"]>(null);
  const [items, setItems] = useState<VisionCandidate[]>([]);
  const [lastJob, setLastJob] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<JobStatus | null>(null);
  const [jobError, setJobError] = useState("");
  const [chunksSent, setChunksSent] = useState(0);
  const [hudPulse, setHudPulse] = useState(false);
  const [freshBib, setFreshBib] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [localPeitos, setLocalPeitos] = useState<LocalPeito[]>([]);
  const [localDetectOn, setLocalDetectOn] = useState(false);
  /** Delay do ecrã vindo da Configuração do evento (vision_reliability). */
  const [delayPresetMs, setDelayPresetMs] = useState<number>(DEFAULT_DELAY_MS);
  const [screenDelayMs, setScreenDelayMs] = useState(DEFAULT_DELAY_MS);
  const smoothRef = useRef<Map<number, SmoothTrack>>(new Map());
  const localPeitosRef = useRef<LocalPeito[]>([]);
  const stickyLocksRef = useRef<Map<string, StickyLock>>(new Map());
  const trackPinsRef = useRef<Map<number, TrackPin>>(new Map());
  const delayPresetRef = useRef(delayPresetMs);
  delayPresetRef.current = delayPresetMs;

  async function refreshStatus() {
    const s = await request<VisionStatus>("/vision/status");
    setShadowOn(s.vision_shadow_enabled);
    setCaptureMode(s.capture_mode === "stream" ? "stream" : "chunks");
    setLiveStream(s.live_stream ?? null);
    if (s.live_overlay !== undefined) setLiveOverlay(s.live_overlay ?? null);
    if (s.preview_delay_ms != null) {
      setDelayPresetMs(clampPreviewDelayMs(s.preview_delay_ms));
    }
  }

  async function refreshOverlay() {
    const s = await request<{ live_overlay: VisionStatus["live_overlay"] }>("/vision/overlay");
    setLiveOverlay(s.live_overlay ?? null);
  }

  async function refreshCandidates() {
    const list = await request<{ items: VisionCandidate[] }>("/vision/candidates");
    setItems(list.items);
  }

  function navigate(next: CameraScreen) {
    setScreen(next);
    history.replaceState(null, "", next === "camera" ? "/checkpoint" : "/checkpoint#leituras");
    queueMicrotask(() => title.current?.focus());
  }

  useEffect(() => {
    const onHash = () => setScreen(currentScreen());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await refreshStatus();
        await refreshCandidates();
        if (active) setError("");
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Falha ao carregar Visão");
      }
    })();
    const pollMs = live ? LIVE_POLL_MS : IDLE_POLL_MS;
    let tick = 0;
    const timer = setInterval(() => {
      tick += 1;
      // Em live: overlay leve a cada tick; status/candidatos mais espaçados.
      if (live) {
        void refreshOverlay().catch(() => undefined);
        // 50ms * 10 ≈ 0,5s status; 50ms * 3 ≈ 150ms Passagens (confirmação na lista).
        if (tick % 10 === 1) void refreshStatus().catch(() => undefined);
        if (tick % 3 === 1) void refreshCandidates().catch(() => undefined);
      } else {
        void refreshCandidates().catch(() => undefined);
        if (tick % 2 === 1) void refreshStatus().catch(() => undefined);
      }
    }, pollMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [session.session_id, live]);

  // "Novo" só na 1ª vez que o bib aparece — republicar o mesmo número não pulsa.
  const knownBibsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const bibsNow = new Set(
      items
        .map((row) => (row.effective_bib || row.bib || "").trim())
        .filter(Boolean),
    );
    if (knownBibsRef.current === null) {
      knownBibsRef.current = bibsNow;
      return;
    }
    const top = items[0];
    const bib = (top?.effective_bib || top?.bib || "").trim();
    if (!bib || knownBibsRef.current.has(bib)) return;
    knownBibsRef.current.add(bib);
    setHudPulse(true);
    setFreshBib(bib);
    const clearPulse = window.setTimeout(() => setHudPulse(false), 1200);
    const clearFresh = window.setTimeout(() => setFreshBib(null), 4000);
    return () => {
      window.clearTimeout(clearPulse);
      window.clearTimeout(clearFresh);
    };
  }, [items]);

  useEffect(() => {
    if (!live) {
      smoothRef.current.clear();
      stickyLocksRef.current.clear();
      trackPinsRef.current.clear();
      setLocalPeitos([]);
      setLocalDetectOn(false);
      return;
    }
    const t = window.setInterval(() => setNowMs(Date.now()), 50);
    return () => window.clearInterval(t);
  }, [live]);

  // Aplica delay fixo do ecrã (WHIP intacto). 0 = vídeo vivo.
  useEffect(() => {
    if (!live || captureMode !== "stream") return;
    const video = videoRef.current;
    const canvas = delayCanvasRef.current;
    if (!video) return;
    const ms = Math.max(0, Math.round(delayPresetMs));
    previewDelayRef.current?.stop();
    previewDelayRef.current = null;
    if (ms > 0 && canvas) {
      previewDelayRef.current = startDelayedPreview(video, canvas, ms);
      setScreenDelayMs(ms);
    } else {
      if (canvas) canvas.hidden = true;
      video.classList.remove("is-delayed-source");
      setScreenDelayMs(0);
    }
    return () => {
      previewDelayRef.current?.stop();
      previewDelayRef.current = null;
    };
  }, [live, captureMode, delayPresetMs]);

  // Peito local no mesmo frame do ecrã; COCO mais espaçado = menos travão.
  useEffect(() => {
    if (!live || captureMode !== "stream") {
      setLocalPeitos([]);
      localPeitosRef.current = [];
      setLocalDetectOn(false);
      return;
    }
    const video = videoRef.current;
    const canvas = delayCanvasRef.current;
    const source =
      delayPresetMs > 0 && canvas ? canvas : video;
    if (!source) return;
    let stopped = false;
    let stopLoop: (() => void) | null = null;
    // Pequeno atraso para o canvas atrasado ter o 1º frame.
    const startTimer = window.setTimeout(() => {
      if (stopped) return;
      stopLoop = startLocalPeitoLoop(
        source,
        (peitos) => {
          if (stopped) return;
          localPeitosRef.current = peitos;
          setLocalPeitos(peitos);
          setLocalDetectOn(true);
        },
        { intervalMs: 150, minScore: 0.55, maxPeople: 6 },
      );
    }, delayPresetMs > 0 ? 200 : 0);
    return () => {
      stopped = true;
      window.clearTimeout(startTimer);
      stopLoop?.();
      localPeitosRef.current = [];
      setLocalPeitos([]);
      setLocalDetectOn(false);
    };
  }, [live, captureMode, delayPresetMs]);

  // Actualiza velocidade das caixas quando chega um snapshot novo do worker.
  useEffect(() => {
    if (!liveOverlay) return;
    const next = new Map<number, SmoothTrack>();
    const prev = smoothRef.current;
    for (const tr of liveOverlay.tracks) {
      if (!tr.box || tr.box.length < 4) continue;
      const box = tr.box as [number, number, number, number];
      const bib = (tr.bib || "").trim();
      const kind = trackKind(bib, Boolean(tr.locked));
      const old = prev.get(tr.track_id);
      let vx = 0;
      let vy = 0;
      if (old) {
        const dt = Math.max(1, liveOverlay.at_ms - old.at_ms) / 1000;
        const ocx = (old.box[0] + old.box[2]) / 2;
        const ocy = (old.box[1] + old.box[3]) / 2;
        const ncx = (box[0] + box[2]) / 2;
        const ncy = (box[1] + box[3]) / 2;
        const rawVx = (ncx - ocx) / dt;
        const rawVy = (ncy - ocy) / dt;
        // Locked: menos extrapolação (caixa mais “presa” à última detecção).
        const blend = kind === "locked" ? 0.35 : 0.45;
        vx = (1 - blend) * old.vx + blend * rawVx;
        vy = (1 - blend) * old.vy + blend * rawVy;
        if (kind === "locked") {
          vx *= 0.85;
          vy *= 0.85;
        }
      }
      next.set(tr.track_id, {
        box,
        vx,
        vy,
        at_ms: liveOverlay.at_ms,
        bib,
        kind,
        det_score: Number(tr.det_score || 0),
        conf: Number(tr.conf || 0),
        status: tr.status,
        hint: (tr.hint || "").trim() || undefined,
        hint_conf: Number(tr.hint_conf || 0),
        reading: Boolean(tr.reading),
        published: Boolean(tr.published),
      });
    }
    smoothRef.current = next;
  }, [liveOverlay]);

  useEffect(() => {
    return () => {
      stopCamera(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** H2 — poll do último job até estado terminal. */
  useEffect(() => {
    if (!lastJob) return;
    if (jobStatus === "succeeded" || jobStatus === "failed") return;
    let active = true;

    async function pollJob() {
      try {
        const job = await request<{
          status: JobStatus;
          error: string | null;
        }>(`/vision/jobs/${lastJob}`);
        if (!active) return;
        setJobStatus(job.status);
        if (job.status === "failed") {
          const msg = shortJobError(job.error);
          setJobError(msg);
          setError(msg);
          setNotice("");
        } else if (job.status === "succeeded") {
          setJobError("");
          setNotice("Trecho processado. A lista actualiza em segundos.");
          void refreshCandidates().catch(() => undefined);
        } else {
          setJobError("");
        }
      } catch (e) {
        if (!active) return;
        if (e instanceof FieldError && e.status === 404) {
          setJobStatus("failed");
          const msg = "Job não encontrado (API reiniciou ou expirou).";
          setJobError(msg);
          setError(msg);
          setNotice("");
        }
      }
    }

    void pollJob();
    const timer = setInterval(() => void pollJob(), 1500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [lastJob, jobStatus]);

  async function uploadChunk(blob: Blob) {
    if (uploading.current) return;
    uploading.current = true;
    try {
      const form = new FormData();
      const ext = blob.type.includes("mp4") ? "mp4" : "webm";
      form.append("file", blob, `chunk-${Date.now()}.${ext}`);
      form.append("max_frames", "40");
      const r = await fetch("/api/v1/field/vision/chunk", {
        method: "POST",
        credentials: "same-origin",
        headers: { "X-CSRF-Token": session.csrf_token },
        body: form,
        signal: AbortSignal.timeout(120000),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new FieldError(
          (data as { error?: { message?: string } }).error?.message ??
            "Falha ao enviar trecho de vídeo",
          r.status,
        );
      }
      const jobId = String((data as { job_id?: string }).job_id ?? "");
      const status = ((data as { status?: JobStatus }).status ?? "queued") as JobStatus;
      setLastJob(jobId || null);
      setJobStatus(jobId ? status : null);
      setJobError("");
      setChunksSent((n) => n + 1);
      setNotice("Trecho enviado. A processar…");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha no envio");
      setJobStatus("failed");
      setJobError(e instanceof Error ? e.message : "Falha no envio");
    } finally {
      uploading.current = false;
    }
  }

  async function startCamera() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const st = await request<VisionStatus>("/vision/status");
      setShadowOn(st.vision_shadow_enabled);
      const mode: CaptureMode = st.capture_mode === "stream" ? "stream" : "chunks";
      setCaptureMode(mode);
      setLiveStream(st.live_stream ?? null);
      const configuredDelay = clampPreviewDelayMs(st.preview_delay_ms ?? DEFAULT_DELAY_MS);
      setDelayPresetMs(configuredDelay);
      delayPresetRef.current = configuredDelay;
      if (!st.vision_shadow_enabled) {
        throw new Error("Sombra desligada neste evento — peça ao admin para ligar na Visão.");
      }
      if (mode === "stream" && !st.live_stream?.whip_url) {
        throw new Error(
          "Modo stream activo, mas o servidor não devolveu URL WHIP. Confirme MediaMTX e o módulo Visão live.",
        );
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }

      if (mode === "stream") {
        whipRef.current = await startWhipPublish(stream, st.live_stream!.whip_url);
        const canvas = delayCanvasRef.current;
        const video = videoRef.current;
        // Delay do ecrã: useEffect [live, delayPresetMs] aplica o preset.
        previewDelayRef.current?.stop();
        previewDelayRef.current = null;
        if (canvas) canvas.hidden = true;
        video?.classList.remove("is-delayed-source");
        const d = delayPresetRef.current;
        setScreenDelayMs(d);
        setLive(true);
        setNotice(
          st.live_stream?.rtsp_url
            ? d > 0
              ? `IA ao vivo (FRCNN+OCR). Ecrã −${d}ms (teste no HUD). ${st.live_stream.rtsp_url}`
              : `Preview ao vivo. Caixa = FRCNN; número = OCR. ${st.live_stream.rtsp_url}`
            : d > 0
              ? `IA ao vivo; ecrã atrasado ~${d}ms.`
              : "Preview ao vivo; leitura no worker.",
        );
      } else {
        const mime = pickRecorderMime();
        const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        recorderRef.current = recorder;
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 8000) void uploadChunk(ev.data);
        };
        recorder.start(8000);
        setLive(true);
        setNotice("Modo legado: a enviar trechos para a IA.");
      }
    } catch (e) {
      stopCamera(true);
      setError(
        e instanceof Error
          ? e.message
          : "Não foi possível abrir a câmara. Verifique permissões do browser.",
      );
    } finally {
      setBusy(false);
    }
  }

  function stopCamera(silent = false) {
    try {
      recorderRef.current?.state === "recording" && recorderRef.current.stop();
    } catch {
      /* ignore */
    }
    recorderRef.current = null;
    const whip = whipRef.current;
    whipRef.current = null;
    void stopWhipPublish(whip);
    previewDelayRef.current?.stop();
    previewDelayRef.current = null;
    for (const t of streamRef.current?.getTracks() ?? []) t.stop();
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setLive(false);
    if (!silent) setNotice("Leitura parada.");
  }

  async function logout() {
    stopCamera(true);
    try {
      await request("/logout", session.csrf_token, {});
    } catch {
      /* ignore */
    }
    onExit();
  }

  /**
   * L1.2 — uma linha por bib (UI), como passagem: 1ª hora + N leituras + conf máx.
   * Não grava observation; só agrega vision_candidates. # = ordem da 1ª leitura.
   */
  const ranking = useMemo(() => {
    const map = new Map<string, VisionCandidate[]>();
    for (const row of items) {
      const key = (row.effective_bib || row.bib || "").trim() || "—";
      const list = map.get(key) ?? [];
      list.push(row);
      map.set(key, list);
    }
    const groups = [...map.entries()].map(([bib, rows]) => {
      const ordered = [...rows].sort((a, b) => {
        const ta = Date.parse(a.received_at) || 0;
        const tb = Date.parse(b.received_at) || 0;
        return ta - tb || a.id.localeCompare(b.id);
      });
      const first = ordered[0]!;
      const last = ordered[ordered.length - 1]!;
      const statuses = new Set(rows.map((r) => r.status));
      return {
        bib,
        n: rows.length,
        conf: Math.max(...rows.map((r) => Number(r.conf) || 0)),
        firstAt: first.received_at,
        lastAt: last.received_at,
        firstTime: formatPassTime(first.received_at),
        lastTime: formatPassTime(last.received_at),
        status: statuses.size === 1 ? [...statuses][0]! : "mixed",
      };
    });
    groups.sort((a, b) => {
      const ta = Date.parse(a.firstAt) || 0;
      const tb = Date.parse(b.firstAt) || 0;
      return ta - tb || a.bib.localeCompare(b.bib);
    });
    return groups.map((g, index) => ({ ...g, pos: index + 1, id: g.bib }));
  }, [items]);

  const latestBibKey = useMemo(() => {
    if (!ranking.length) return "";
    let best = ranking[0]!;
    for (const row of ranking) {
      if ((Date.parse(row.lastAt) || 0) >= (Date.parse(best.lastAt) || 0)) best = row;
    }
    return best.bib;
  }, [ranking]);

  /** H1 — último bib; HUD curto (anti-fantasma no preview). */
  const lastHit = items[0] ?? null;
  const lastBib = (lastHit?.effective_bib || lastHit?.bib || "").trim();
  const lastHitAgeMs = lastHit ? nowMs - (Date.parse(lastHit.received_at) || 0) : Number.POSITIVE_INFINITY;
  const showHud =
    Boolean(lastBib) && Number.isFinite(lastHitAgeMs) && lastHitAgeMs >= 0 && lastHitAgeMs <= HUD_TTL_MS;
  const lastAge = showHud && lastHit ? formatAge(lastHit.received_at, nowMs) : "";

  /** Bibs já na BD (Passagens) — verde só depois disto. */
  const publishedBibs = useMemo(() => {
    const s = new Set<string>();
    for (const row of items) {
      const b = (row.effective_bib || row.bib || "").trim();
      if (b) s.add(b);
    }
    return s;
  }, [items]);

  const liveBoxes = useMemo(() => {
    type BoxRow = {
      key: string;
      bib: string;
      label: string;
      kind: BoxKind;
      style: { left: number; top: number; width: number; height: number };
    };
    if (!live) return [] as BoxRow[];
    const video = videoRef.current;
    const stage = previewRef.current;
    if (!video || !stage) return [] as BoxRow[];

    const smooth = smoothRef.current;
    const serverViews: ServerTrackView[] = [];
    for (const [trackId, st] of smooth) {
      const age = nowMs - st.at_ms;
      if (!(age >= 0 && age <= BOX_TTL_MS)) continue;
      // Extrapolação curta entre polls; snap local corrige a posição no fuse.
      const maxPred =
        st.kind === "locked" ? BOX_PREDICT_LOCKED_MS : BOX_PREDICT_MAX_MS;
      const predMs = Math.min(age, maxPred) / 1000;
      serverViews.push({
        track_id: trackId,
        box: [
          st.box[0] + st.vx * predMs,
          st.box[1] + st.vy * predMs,
          st.box[2] + st.vx * predMs,
          st.box[3] + st.vy * predMs,
        ],
        bib: st.bib,
        // Verde no lock do worker — Passagens continua a fonte oficial da lista.
        locked: st.kind === "locked",
        at_ms: st.at_ms,
        det_score: st.det_score,
        conf: st.conf,
        status: st.status,
        hint: st.hint,
        hint_conf: st.hint_conf,
        reading: st.reading,
      });
    }

    // Pin track↔peito: locked segue sem saltar; número só do worker.
    const locals = localDetectOn ? localPeitos : [];
    if (locals.length > 0 || serverViews.length > 0) {
      let fused = fuseLocalAndServer(
        locals,
        serverViews,
        nowMs,
        BOX_TTL_MS,
        trackPinsRef.current,
      );
      stickyLocksRef.current = updateStickyLocks(
        stickyLocksRef.current,
        fused,
        nowMs,
      );
      fused = applyStickyLocks(fused, stickyLocksRef.current, locals, nowMs);
      const out: BoxRow[] = [];
      for (const f of fused) {
        const mapped = mapBoxToPreview(f.box, video, stage);
        if (!mapped) continue;
        // Lock do worker = verde já (não espera Passagens). Lista = oficial.
        out.push({
          key: f.key,
          bib: f.bib,
          label: f.bib && (f.kind === "locked" || f.kind === "provisional")
            ? f.bib
            : f.label,
          kind: f.kind,
          style: mapped,
        });
      }
      if (out.length) return out;
    }

    // Fallback legado (chunks) — TTL curto.
    const out: BoxRow[] = [];
    const seen = new Set<string>();
    for (const row of items) {
      if (out.length >= 6) break;
      const age = nowMs - (Date.parse(row.received_at) || 0);
      if (!(age >= 0 && age <= BOX_TTL_MS)) continue;
      if (!row.box) continue;
      const mapped = mapBoxToPreview(row.box, video, stage);
      if (!mapped) continue;
      const bib = (row.effective_bib || row.bib || "").trim();
      const key = `${row.track_id ?? row.id}:${bib}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        key,
        bib,
        label: bib || "peito",
        kind: bib ? "provisional" : "peito",
        style: mapped,
      });
    }
    return out;
  }, [items, live, liveOverlay, localDetectOn, localPeitos, nowMs, publishedBibs]);

  const jobLabel = jobStatusLabel(jobStatus);
  const statusLabel =
    shadowOn === false
      ? "Sombra desligada"
      : captureMode === "stream" && live
        ? "Stream ao vivo"
        : jobStatus === "failed"
          ? "Falhou"
          : jobStatus === "queued" || jobStatus === "running"
            ? jobLabel
            : live
              ? uploading.current
                ? "A enviar…"
                : "A ler"
              : shadowOn
                ? captureMode === "stream"
                  ? "Pronto · stream"
                  : "Pronto · trechos"
                : "A ligar…";

  return (
    <main className="field-app field-camera" data-screen={screen}>
      <header className="operator-header">
        <div>
          <p className="operator-brand">TempoGo · Câmara IA</p>
          <h1>{session.checkpoint_name}</h1>
          <p title={session.event_name}>{session.event_name}</p>
        </div>
        <button
          className="operator-context"
          onClick={() => void logout()}
          disabled={busy}
          aria-label="Sair do checkpoint"
        >
          Sair
        </button>
      </header>

      <div className="operator-status">
        <span>
          {statusLabel}
          {captureMode === "chunks" && chunksSent ? ` · ${chunksSent} trecho(s)` : ""}
          {captureMode === "stream" && liveStream?.path ? ` · ${liveStream.path}` : ""}
          {captureMode === "chunks" &&
          jobLabel &&
          jobStatus !== "failed" &&
          statusLabel !== jobLabel
            ? ` · ${jobLabel}`
            : ""}
        </span>
        <button type="button" onClick={() => navigate(screen === "camera" ? "leituras" : "camera")}>
          {screen === "camera"
            ? `${ranking.length} passagem(ns)`
            : "Voltar à câmara"}
        </button>
      </div>

      {shadowOn === false ? (
        <div className="operator-warning" role="status">
          Sombra desligada neste evento. Peça ao admin para ligar na Visão.
        </div>
      ) : null}
      {jobStatus === "failed" && jobError ? (
        <p className="error" role="alert">
          Job: {jobError}
        </p>
      ) : error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {notice && jobStatus !== "failed" ? (
        <p className="success" role="status">
          {notice}
        </p>
      ) : null}

      <h2 className="screen-reader-only" ref={title} tabIndex={-1}>
        {screen === "camera" ? "Câmara" : "Leituras"}
      </h2>

      <section
        className="operator-capture operator-camera"
        hidden={screen !== "camera"}
        aria-label="Leitura por câmara"
      >
        <div className="field-camera-stage">
          <div
            ref={previewRef}
            className={
              "field-camera-preview field-camera-preview-lg" + (live ? " is-live" : "")
            }
          >
            <video ref={videoRef} playsInline muted autoPlay className="field-camera-video" />
            <canvas
              ref={delayCanvasRef}
              className="field-camera-video field-camera-delay-canvas"
              hidden
              aria-hidden="true"
            />
            {!live ? (
              <p className="field-camera-placeholder">Câmara parada</p>
            ) : (
              <>
                <span className="field-camera-live">
                  {captureMode === "stream"
                    ? screenDelayMs > 0
                      ? `● IA=ao vivo · ecrã −${screenDelayMs}ms`
                      : `● preview ao vivo${localDetectOn ? " · snap peito" : ""}`
                    : "● A ler"}
                  {liveOverlay && liveOverlay.age_ms != null
                    ? ` · overlay ${Math.max(0, Math.round(liveOverlay.age_ms))}ms`
                    : ""}
                </span>
                <div className="field-camera-finish-line" aria-hidden="true" title="Linha de leitura" />
                {liveBoxes.length === 0 ? (
                  <span className="field-camera-processing" aria-hidden="true">
                    A processar
                  </span>
                ) : null}
                <div className="field-camera-boxes" aria-hidden="true">
                  {liveBoxes.map((b) => (
                    <div
                      key={b.key}
                      className={`field-camera-box is-${b.kind}`}
                      style={{
                        left: `${b.style.left}px`,
                        top: `${b.style.top}px`,
                        width: `${b.style.width}px`,
                        height: `${b.style.height}px`,
                      }}
                    >
                      <span className={`field-camera-box-label is-${b.kind}`}>
                        {b.label || b.bib || "placa"}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
            {showHud ? (
              <div
                className={"field-camera-hud" + (hudPulse ? " is-pulse" : "")}
                aria-live="polite"
                aria-label={`Último lido ${lastBib}`}
              >
                <span className="field-camera-hud-label">
                  {hudPulse ? "Novo" : "Último lido"}
                  {lastAge ? ` · ${lastAge}` : ""}
                </span>
                <strong>{lastBib}</strong>
                {lastHit ? (
                  <span className="field-camera-hud-meta">
                    conf {Number(lastHit.conf || 0).toFixed(2)}
                    {lastHit.track_id != null ? ` · trk ${lastHit.track_id}` : ""}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          <aside className="field-timing-board" aria-label="Passagens agrupadas por bib">
            <div className="field-timing-head">
              <div>
                <p className="field-timing-kicker">Cronometragem</p>
                <h3>Passagens</h3>
              </div>
              <span className="field-timing-count">{ranking.length}</span>
            </div>
            <div className="field-timing-cols field-timing-cols-grouped" aria-hidden="true">
              <span>#</span>
              <span>Bib</span>
              <span>1ª hora</span>
              <span>N</span>
              <span>Conf</span>
            </div>
            {!ranking.length ? (
              <p className="field-timing-empty">
                À espera de leituras. Abra a câmara ou aguarde o processamento.
              </p>
            ) : (
              <ol className="field-timing-list">
                {ranking.map((row) => (
                  <li
                    key={row.id}
                    className={
                      "field-timing-row-grouped" +
                      (row.bib === latestBibKey ? " is-latest" : "") +
                      (row.bib === freshBib ? " is-fresh" : "")
                    }
                    data-status={row.status}
                  >
                    <span className="field-timing-pos">{row.pos}</span>
                    <strong className="field-timing-bib">{row.bib}</strong>
                    <time
                      className="field-timing-time"
                      dateTime={row.firstAt}
                      title={
                        row.n > 1
                          ? `1ª ${row.firstTime} · última ${row.lastTime} · ${row.n} leituras`
                          : `1ª ${row.firstTime}`
                      }
                    >
                      {row.firstTime}
                    </time>
                    <span className="field-timing-n">{row.n}</span>
                    <span className="field-timing-conf">{row.conf.toFixed(2)}</span>
                  </li>
                ))}
              </ol>
            )}
            <p className="field-timing-foot">
              Agrupado por bib · 1ª hora · sombra (não oficial)
            </p>
          </aside>
        </div>

        <p className="capture-readiness">
          {session.label}
          {captureMode === "stream"
            ? " · L3 stream (sem trechos)"
            : " · legado trechos"}
          {captureMode === "chunks" && lastJob ? ` · job ${lastJob.slice(0, 8)}` : ""}
          {captureMode === "chunks" && jobLabel ? ` · ${jobLabel}` : ""}
          {captureMode === "stream" && liveStream?.rtsp_url
            ? ` · ${liveStream.rtsp_url}`
            : ""}
          {" · "}
          ainda sombra (não oficial)
        </p>

        {!live ? (
          <button
            type="button"
            className="primary register"
            disabled={busy || shadowOn === false}
            onClick={() => void startCamera()}
          >
            {busy ? "A abrir…" : "Abrir câmara"}
          </button>
        ) : (
          <button type="button" className="primary register" onClick={() => stopCamera()}>
            Parar leitura
          </button>
        )}
      </section>

      <section
        className="operator-panel"
        hidden={screen !== "leituras"}
        aria-label="Números lidos"
      >
        <div className="section-title">
          <h3>Números lidos</h3>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() =>
              void refreshCandidates().catch((e: Error) => setError(e.message))
            }
          >
            Actualizar
          </button>
        </div>
        <p className="muted">
          Verde = bib já na lista Passagens. Ainda sombra — não é check-in oficial.
        </p>
        {!ranking.length ? (
          <p className="empty">Ainda sem leituras. Abra a câmara ou aguarde o processamento.</p>
        ) : (
          <ul className="field-camera-list">
            {ranking.map((g) => (
              <li key={g.bib}>
                <strong>{g.bib}</strong>
                <span>
                  #{g.pos} · {g.n} leitura{g.n === 1 ? "" : "s"} · conf {g.conf.toFixed(2)} ·{" "}
                  {g.status}
                </span>
                <small>
                  1ª {g.firstTime}
                  {g.n > 1 ? ` · última ${g.lastTime}` : ""}
                </small>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
