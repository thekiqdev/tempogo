import type { Checkpoint } from "@tempogo/contracts";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { api, apiForm } from "./api";

type Candidate = {
  id: string;
  checkpoint_id: string;
  bib: string;
  effective_bib: string;
  t_ms: number;
  conf: number;
  track_id: number | null;
  frame: number | null;
  held: boolean;
  locked: boolean;
  model_version: string;
  status: "suggested" | "accepted" | "rejected";
  received_at: string;
  video_ref: string | null;
  review_note: string | null;
  reviewed_bib: string | null;
  promoted_observation_id: string | null;
};

type InboxSummary = {
  total: number;
  last_received_at: string | null;
  last_video_ref: string | null;
  last_model_version: string | null;
};

type ReviewSummary = {
  suggested: number;
  accepted: number;
  corrected: number;
  rejected: number;
  last_reviewed_at: string | null;
};

type VisionReliability = {
  min_confidence: number;
  lock_conf: number;
  instant_lock_conf: number;
  confirm_lock: number;
  score_thresh: number;
  ocr_top_k: number;
  preview_delay_ms: number;
};

const RELIABILITY_DEFAULTS: VisionReliability = {
  min_confidence: 0.3,
  lock_conf: 0.72,
  instant_lock_conf: 0.80,
  confirm_lock: 1,
  score_thresh: 0.5,
  ocr_top_k: 8,
  preview_delay_ms: 250,
};

type ListResult = {
  items: Candidate[];
  counts: Record<string, number>;
  inbox?: InboxSummary;
  review?: ReviewSummary;
  vision_shadow_enabled?: boolean;
  vision_promote_draft_enabled?: boolean;
};

type Credential = {
  id: string;
  label: string;
  created_at: string;
  revoked_at: string | null;
};

type CreatedCredential = {
  id: string;
  label: string;
  token: string;
  note: string;
};

const statusLabel: Record<string, string> = {
  suggested: "Sugerido",
  accepted: "Aceite",
  rejected: "Rejeitado",
};

function formatMs(t: number) {
  const s = Math.floor(t / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")} (${Math.round(t)} ms)`;
}

type CandidateGroup = {
  key: string;
  bib: string;
  track_id: number | null;
  checkpoint_id: string;
  items: Candidate[];
  suggestedIds: string[];
  promoteId: string | null;
  alreadyPromoted: boolean;
  n: number;
  confMin: number;
  confMax: number;
  confAvg: number;
  tMin: number;
  tMax: number;
  locked: boolean;
  held: boolean;
  model_version: string;
  video_ref: string | null;
  status: "suggested" | "accepted" | "rejected" | "mixed";
};

function groupKey(row: Candidate) {
  return `${row.checkpoint_id}|${row.track_id ?? "x"}|${row.effective_bib}`;
}

function aggregateCandidates(items: Candidate[]): CandidateGroup[] {
  const map = new Map<string, Candidate[]>();
  for (const row of items) {
    const key = groupKey(row);
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  }
  const groups: CandidateGroup[] = [];
  for (const [key, rows] of map) {
    const confs = rows.map((r) => Number(r.conf));
    const times = rows.map((r) => Number(r.t_ms));
    const statuses = new Set(rows.map((r) => r.status));
    const status =
      statuses.size === 1
        ? ([...statuses][0] as CandidateGroup["status"])
        : "mixed";
    const head = rows[0]!;
    const acceptedUnpromoted = rows
      .filter((r) => r.status === "accepted" && !r.promoted_observation_id)
      .sort((a, b) => Number(b.conf) - Number(a.conf) || Number(a.t_ms) - Number(b.t_ms));
    groups.push({
      key,
      bib: head.effective_bib,
      track_id: head.track_id,
      checkpoint_id: head.checkpoint_id,
      items: rows,
      suggestedIds: rows.filter((r) => r.status === "suggested").map((r) => r.id),
      promoteId: acceptedUnpromoted[0]?.id ?? null,
      alreadyPromoted: rows.some((r) => Boolean(r.promoted_observation_id)),
      n: rows.length,
      confMin: Math.min(...confs),
      confMax: Math.max(...confs),
      confAvg: confs.reduce((a, b) => a + b, 0) / confs.length,
      tMin: Math.min(...times),
      tMax: Math.max(...times),
      locked: rows.some((r) => r.locked),
      held: rows.some((r) => r.held),
      model_version: head.model_version,
      video_ref: head.video_ref,
      status,
    });
  }
  return groups.sort((a, b) => a.tMin - b.tMin || a.bib.localeCompare(b.bib));
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [status, setStatus] = useState("");
  useEffect(() => {
    setStatus("");
  }, [value]);
  return (
    <span className="access-copy">
      <button
        type="button"
        className="secondary"
        aria-label={label}
        disabled={!value}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setStatus("Copiado!");
          } catch {
            setStatus("Não foi possível copiar. Selecione e copie o texto.");
          }
        }}
      >
        Copiar
      </button>
      <small role="status">{status}</small>
    </span>
  );
}

function workerSnippet(opts: {
  apiBase: string;
  token: string;
  eventId: string;
  checkpointId: string;
}) {
  const token = opts.token || "<cole-o-token>";
  const checkpoint = opts.checkpointId || "<uuid-do-checkpoint>";
  return [
    `$env:PYTHONPATH = "C:\\CURSOR\\cronocheckpoint\\experiments\\vision-spike\\src"`,
    `$env:TEMPOGO_API_BASE = "${opts.apiBase}"`,
    `$env:TEMPOGO_VISION_TOKEN = "${token}"`,
    `$env:TEMPOGO_EVENT_ID = "${opts.eventId}"`,
    `$env:TEMPOGO_CHECKPOINT_ID = "${checkpoint}"`,
    ``,
    `D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe -m vision_spike.shadow_publish \``,
    `  --video "D:\\tempogo-mlops\\evidence\\s1-real\\demo\\uploads\\3m corrida teste.mp4" \``,
    `  --max-frames 40`,
  ].join("\n");
}

type CameraAccess = {
  id: string;
  checkpoint_id: string;
  label: string;
  checkpoint_name: string;
};

function livePathForAccess(accessId: string, prefix = "tg") {
  const id = accessId || "<uuid-acesso-vision_camera>";
  return `${prefix}_${id}`;
}

function liveRtspUrl(accessId: string, rtspBase: string) {
  const base = (rtspBase || "rtsp://127.0.0.1:8554").replace(/\/$/, "");
  return `${base}/${livePathForAccess(accessId)}`;
}

function liveWhipUrl(accessId: string, whipBase: string) {
  const base = (whipBase || "http://127.0.0.1:8889").replace(/\/$/, "");
  return `${base}/${livePathForAccess(accessId)}/whip`;
}

function liveWorkerSnippet(opts: {
  apiBase: string;
  token: string;
  eventId: string;
  checkpointId: string;
  accessId: string;
  stream: string;
}) {
  const token = opts.token || "<cole-o-token>";
  const checkpoint = opts.checkpointId || "<uuid-do-checkpoint>";
  const access = opts.accessId || "<uuid-acesso-vision_camera>";
  const stream =
    opts.stream || liveRtspUrl(access, "rtsp://127.0.0.1:8554");
  return [
    `$env:PYTHONPATH = "C:\\CURSOR\\cronocheckpoint\\experiments\\vision-spike\\src"`,
    `$env:TEMPOGO_API_BASE = "${opts.apiBase}"`,
    `$env:TEMPOGO_VISION_TOKEN = "${token}"`,
    `$env:TEMPOGO_EVENT_ID = "${opts.eventId}"`,
    `$env:TEMPOGO_CHECKPOINT_ID = "${checkpoint}"`,
    `$env:TEMPOGO_VISION_ACCESS_ID = "${access}"`,
    ``,
    `# L3b — RTSP tg_<access_id> (WHIP H264; decode FFmpeg no worker)`,
    `D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe -m vision_spike.shadow_live \``,
    `  --stream "${stream}" \``,
    `  --access-id "${access}" \``,
    `  --max-frames 0 --chunk-frames 8 --stride 2 --ocr-workers 4 --reconnect`,
  ].join("\n");
}

export function VisionShadowPanel({
  eventId,
  points,
}: {
  eventId: string;
  points: Checkpoint[];
}) {
  const [status, setStatus] = useState<"suggested" | "accepted" | "rejected" | "all">("suggested");
  const [data, setData] = useState<ListResult | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [shadowOn, setShadowOn] = useState<boolean | null>(null);
  const [promoteDraftOn, setPromoteDraftOn] = useState<boolean | null>(null);
  const [reliability, setReliability] = useState<VisionReliability>(RELIABILITY_DEFAULTS);
  const [reliabilityDraft, setReliabilityDraft] = useState<VisionReliability>(RELIABILITY_DEFAULTS);
  const [correctId, setCorrectId] = useState<string | null>(null);
  const [correctBib, setCorrectBib] = useState("");
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [credLabel, setCredLabel] = useState("ensaio-local");
  const [freshToken, setFreshToken] = useState<CreatedCredential | null>(null);
  const [checkpointId, setCheckpointId] = useState(points[0]?.id ?? "");
  const [cameraAccesses, setCameraAccesses] = useState<CameraAccess[]>([]);
  const [accessId, setAccessId] = useState("");
  const [rtspBase, setRtspBase] = useState("rtsp://127.0.0.1:8554");
  const [whipBase, setWhipBase] = useState("http://127.0.0.1:8889");
  const [liveStreamPath, setLiveStreamPath] = useState("rtsp://127.0.0.1:8554/tg_<access>");
  const [viewMode, setViewMode] = useState<"grouped" | "detail">("grouped");
  const [correctGroupKey, setCorrectGroupKey] = useState<string | null>(null);
  const [videoPath, setVideoPath] = useState(
    "D:\\tempogo-mlops\\evidence\\s1-real\\demo\\uploads\\3m corrida teste.mp4",
  );
  const [maxFrames, setMaxFrames] = useState(40);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [jobs, setJobs] = useState<
    Array<{
      id: string;
      status: string;
      video_name: string;
      max_frames: number;
      created_at: string;
      finished_at: string | null;
      error: string | null;
      log_tail: string;
    }>
  >([]);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);

  // Worker fala com a API Node (3001); o Vite (5173) só faz proxy do browser.
  const apiBase =
    typeof window !== "undefined"
      ? window.location.origin.replace(/:5173$/, ":3001")
      : "http://127.0.0.1:3001";
  const snippet = useMemo(
    () =>
      workerSnippet({
        apiBase,
        token: freshToken?.token ?? "",
        eventId,
        checkpointId,
      }),
    [apiBase, freshToken?.token, eventId, checkpointId],
  );

  const camerasForCheckpoint = useMemo(
    () => cameraAccesses.filter((c) => !checkpointId || c.checkpoint_id === checkpointId),
    [cameraAccesses, checkpointId],
  );

  const liveSnippet = useMemo(
    () =>
      liveWorkerSnippet({
        apiBase,
        token: freshToken?.token ?? "",
        eventId,
        checkpointId,
        accessId,
        stream: liveStreamPath,
      }),
    [apiBase, freshToken?.token, eventId, checkpointId, accessId, liveStreamPath],
  );
  const groups = useMemo(
    () => aggregateCandidates(data?.items ?? []),
    [data?.items],
  );

  const cpName = (id: string) => points.find((p) => p.id === id)?.name ?? id.slice(0, 8);

  async function refreshCandidates() {
    const q = status === "all" ? "all" : status;
    const list = await api<ListResult>(
      `/vision/shadow/events/${eventId}/candidates?status=${q}`,
    );
    setData(list);
    if (typeof list.vision_promote_draft_enabled === "boolean") {
      setPromoteDraftOn(list.vision_promote_draft_enabled);
    }
    if (typeof list.vision_shadow_enabled === "boolean") {
      setShadowOn(list.vision_shadow_enabled);
    }
  }

  async function refreshCredentials() {
    const list = await api<{ items: Credential[] }>("/vision/worker-credentials");
    setCredentials(list.items);
  }

  async function refreshLiveStatus() {
    const st = await api<{
      vision_shadow_enabled?: boolean;
      camera_accesses?: CameraAccess[];
      vision_reliability?: Partial<VisionReliability>;
    }>(`/vision/shadow/events/${eventId}/live-status`);
    if (typeof st.vision_shadow_enabled === "boolean") {
      setShadowOn(st.vision_shadow_enabled);
    }
    if (st.vision_reliability) {
      const next = { ...RELIABILITY_DEFAULTS, ...st.vision_reliability };
      setReliability(next);
      setReliabilityDraft(next);
    }
    const cams = st.camera_accesses ?? [];
    setCameraAccesses(cams);
    setAccessId((prev) => {
      if (prev && cams.some((c) => c.id === prev)) return prev;
      const forCp = cams.find((c) => c.checkpoint_id === checkpointId);
      return forCp?.id ?? cams[0]?.id ?? "";
    });
  }

  async function refreshJobs() {
    const list = await api<{
      items: Array<{
        id: string;
        status: string;
        video_name: string;
        max_frames: number;
        created_at: string;
        finished_at: string | null;
        error: string | null;
        log_tail: string;
      }>;
    }>(`/vision/shadow/events/${eventId}/jobs`);
    setJobs(list.items);
    return list.items;
  }

  useEffect(() => {
    if (!checkpointId && points[0]?.id) setCheckpointId(points[0].id);
  }, [points, checkpointId]);

  useEffect(() => {
    const forCp = cameraAccesses.find((c) => c.checkpoint_id === checkpointId);
    if (forCp) setAccessId(forCp.id);
  }, [checkpointId, cameraAccesses]);

  useEffect(() => {
    if (!accessId) return;
    setLiveStreamPath(liveRtspUrl(accessId, rtspBase));
  }, [accessId, rtspBase]);

  useEffect(() => {
    let active = true;
    api<{
      vision_shadow_enabled?: boolean;
      vision_promote_draft_enabled?: boolean;
      vision_reliability?: Partial<VisionReliability>;
    }>(`/events/${eventId}`)
      .then((e) => {
        if (!active) return;
        setShadowOn(Boolean(e.vision_shadow_enabled));
        setPromoteDraftOn(Boolean(e.vision_promote_draft_enabled));
        if (e.vision_reliability) {
          const next = { ...RELIABILITY_DEFAULTS, ...e.vision_reliability };
          setReliability(next);
          setReliabilityDraft(next);
        }
      })
      .catch(() => {
        if (active) setShadowOn(null);
      });
    refreshCandidates()
      .then(() => {
        if (active) setError("");
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    refreshCredentials().catch((e: Error) => {
      if (active) setError(e.message);
    });
    refreshLiveStatus().catch(() => {
      /* live-status opcional no primeiro paint */
    });
    refreshJobs().catch(() => undefined);
    return () => {
      active = false;
    };
  }, [eventId, status]);

  useEffect(() => {
    if (!activeJobId) return;
    let stop = false;
    const tick = async () => {
      try {
        const items = await refreshJobs();
        const current = items.find((j) => j.id === activeJobId);
        if (!current) return;
        if (current.status === "succeeded") {
          setNotice(`Job concluído: ${current.video_name}. Actualize os candidatos.`);
          setActiveJobId(null);
          await refreshCandidates();
          return;
        }
        if (current.status === "failed") {
          setError(current.error || "Job de visão falhou");
          setActiveJobId(null);
          return;
        }
      } catch {
        /* ignore poll errors */
      }
      if (!stop) window.setTimeout(() => void tick(), 2500);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [activeJobId, eventId]);

  async function toggleShadow(enabled: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await api<{
        vision_shadow_enabled: boolean;
        vision_promote_draft_enabled?: boolean;
      }>(`/events/${eventId}/vision-shadow`, "POST", { enabled });
      setShadowOn(r.vision_shadow_enabled);
      if (typeof r.vision_promote_draft_enabled === "boolean") {
        setPromoteDraftOn(r.vision_promote_draft_enabled);
      }
      setNotice(enabled ? "Sombra ligada neste evento." : "Sombra desligada.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao alterar sombra");
    } finally {
      setBusy(false);
    }
  }

  async function togglePromoteDraft(enabled: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await api<{ vision_promote_draft_enabled: boolean }>(
        `/events/${eventId}/vision-promote-draft`,
        "POST",
        { enabled },
      );
      setPromoteDraftOn(r.vision_promote_draft_enabled);
      setNotice(
        enabled
          ? "Promoção a rascunho ligada (ainda ≠ Wiclax)."
          : "Promoção a rascunho desligada.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao alterar promoção");
    } finally {
      setBusy(false);
    }
  }

  async function saveReliability(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const body = {
        min_confidence: Number(reliabilityDraft.min_confidence),
        lock_conf: Number(reliabilityDraft.lock_conf),
        instant_lock_conf: Number(reliabilityDraft.instant_lock_conf),
        confirm_lock: Math.round(Number(reliabilityDraft.confirm_lock)),
        score_thresh: Number(reliabilityDraft.score_thresh),
        ocr_top_k: Math.round(Number(reliabilityDraft.ocr_top_k)),
      };
      const r = await api<{ vision_reliability: VisionReliability }>(
        `/events/${eventId}/vision-reliability`,
        "POST",
        body,
      );
      const next = { ...RELIABILITY_DEFAULTS, ...r.vision_reliability };
      setReliability(next);
      setReliabilityDraft(next);
      setNotice(
        "Confiabilidade guardada — o worker aplica no próximo poll (~alguns segundos).",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao guardar confiabilidade");
    } finally {
      setBusy(false);
    }
  }

  function setRelField<K extends keyof VisionReliability>(key: K, value: number) {
    setReliabilityDraft((prev) => ({ ...prev, [key]: value }));
  }

  async function promoteDraft(candidateId: string, label?: string) {
    if (
      !confirm(
        `Promover ${label ?? "este aceite"} a observation rascunho?\nNão vai para o Wiclax.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await api<{ observation_id: string; bib: string; wiclax: boolean }>(
        `/vision/shadow/candidates/${candidateId}/promote-draft`,
        "POST",
        {},
      );
      setNotice(
        `Rascunho criado (bib ${r.bib}, obs ${r.observation_id.slice(0, 8)}…) — Wiclax: não.`,
      );
      await refreshCandidates();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao promover");
    } finally {
      setBusy(false);
    }
  }

  async function createCredential(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const created = await api<CreatedCredential>("/vision/worker-credentials", "POST", {
        label: credLabel.trim(),
      });
      setFreshToken(created);
      setNotice("Token criado — copie agora; não será mostrado outra vez.");
      await refreshCredentials();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao criar token");
    } finally {
      setBusy(false);
    }
  }

  async function revokeCredential(id: string) {
    if (!confirm("Revogar este token? O worker deixa de autenticar.")) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/vision/worker-credentials/${id}/revoke`, "POST", {});
      if (freshToken?.id === id) setFreshToken(null);
      setNotice("Token revogado.");
      await refreshCredentials();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao revogar");
    } finally {
      setBusy(false);
    }
  }

  async function review(
    id: string,
    action: "accept" | "reject" | "correct",
    bib?: string,
  ) {
    setBusy(true);
    setError("");
    try {
      await api(`/vision/shadow/candidates/${id}/review`, "POST", {
        action,
        ...(bib ? { bib } : {}),
      });
      setCorrectId(null);
      setCorrectBib("");
      setCorrectGroupKey(null);
      await refreshCandidates();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha na revisão");
    } finally {
      setBusy(false);
    }
  }

  async function reviewGroup(
    group: CandidateGroup,
    action: "accept" | "reject" | "correct",
    bib?: string,
  ) {
    if (!group.suggestedIds.length) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      for (const id of group.suggestedIds) {
        await api(`/vision/shadow/candidates/${id}/review`, "POST", {
          action,
          ...(bib ? { bib } : {}),
        });
      }
      setCorrectGroupKey(null);
      setCorrectBib("");
      setNotice(
        action === "accept"
          ? `Grupo ${group.bib}: ${group.suggestedIds.length} aceite(s).`
          : action === "reject"
            ? `Grupo ${group.bib}: ${group.suggestedIds.length} rejeitado(s).`
            : `Grupo ${group.bib}: ${group.suggestedIds.length} corrigido(s) → ${bib}.`,
      );
      await refreshCandidates();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha na revisão do grupo");
      await refreshCandidates().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  const counts = data?.counts ?? {};
  const inbox = data?.inbox;
  const reviewStats = data?.review;
  const activeCredentials = credentials.filter((c) => !c.revoked_at);
  const rawCount = data?.items?.length ?? 0;
  const totalCandidates =
    (counts.suggested ?? 0) + (counts.accepted ?? 0) + (counts.rejected ?? 0);
  const linkReady = shadowOn === true && activeCredentials.length > 0;
  const reviewedTotal =
    (reviewStats?.accepted ?? 0) +
    (reviewStats?.corrected ?? 0) +
    (reviewStats?.rejected ?? 0);

  async function startJobFromPath() {
    if (!checkpointId) {
      setError("Escolha um checkpoint.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const job = await api<{ id: string; status: string; video_name: string }>(
        `/vision/shadow/events/${eventId}/jobs`,
        "POST",
        {
          checkpoint_id: checkpointId,
          video_path: videoPath.trim(),
          max_frames: maxFrames,
        },
      );
      setActiveJobId(job.id);
      setNotice(`Job iniciado (${job.video_name}). A inferir em fundo…`);
      await refreshJobs();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao iniciar job");
    } finally {
      setBusy(false);
    }
  }

  async function startJobFromUpload() {
    if (!checkpointId) {
      setError("Escolha um checkpoint.");
      return;
    }
    if (!videoFile) {
      setError("Escolha um ficheiro de vídeo.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const form = new FormData();
      form.append("file", videoFile);
      form.append("checkpoint_id", checkpointId);
      form.append("max_frames", String(maxFrames));
      const job = await apiForm<{ id: string; status: string; video_name: string }>(
        `/vision/shadow/events/${eventId}/jobs/upload`,
        form,
      );
      setActiveJobId(job.id);
      setNotice(`Upload recebido (${job.video_name}). A inferir em fundo…`);
      await refreshJobs();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha no upload");
    } finally {
      setBusy(false);
    }
  }

  async function exportReviews(format: "csv" | "jsonl", scope: "reviewed" | "all") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(
        `/api/v1/vision/shadow/events/${eventId}/candidates/export?format=${format}&scope=${scope}`,
        { credentials: "same-origin" },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(
          (body as { error?: { message?: string } }).error?.message ??
            "Não foi possível exportar.",
        );
      }
      const blob = await res.blob();
      const disp = res.headers.get("Content-Disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disp);
      const name =
        match?.[1] ??
        `vision-shadow-${eventId.slice(0, 8)}.${format === "csv" ? "csv" : "jsonl"}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`Export ${format.toUpperCase()} (${scope}) descarregado.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha no export");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-label="Visão sombra">
      <h2>Visão (sombra)</h2>
      <p className="muted">
        Candidatos da IA — não são passagens oficiais nem vão para o Wiclax. Confirme ou rejeite.
        Promoção a rascunho (E2) só com a flag abaixo; o bridge Wiclax ignora <code>vision_draft</code>.
      </p>
      {error ? <p className="error">{error}</p> : null}
      {notice ? (
        <p className="success" role="status">
          {notice}
        </p>
      ) : null}

      <div className="section-title">
        <h3>Ligação do worker</h3>
      </div>
      <p className="muted">
        Crie um token de máquina, ligue a sombra e copie o comando para o PC do ensaio. Use a API em{" "}
        <code>:3001</code> (não o Vite). O Gradio ainda não envia sozinho para esta aba.
      </p>

      <dl className="review-summary">
        <div>
          <dt>Estado da ligação</dt>
          <dd>
            {shadowOn === null
              ? "—"
              : linkReady
                ? "Pronta (sombra + token)"
                : shadowOn
                  ? "Sombra ligada — falta token activo"
                  : "Sombra desligada"}
          </dd>
        </div>
        <div>
          <dt>Tokens activos</dt>
          <dd>{activeCredentials.length}</dd>
        </div>
        <div>
          <dt>Candidatos no evento</dt>
          <dd>
            {inbox?.total ?? totalCandidates}
            <small className="muted">
              {" "}
              · sug. {counts.suggested ?? 0} / ok {counts.accepted ?? 0} / rej.{" "}
              {counts.rejected ?? 0}
            </small>
          </dd>
        </div>
        <div>
          <dt>Último recebimento</dt>
          <dd>
            {inbox?.last_received_at
              ? new Date(inbox.last_received_at).toLocaleString("pt-BR")
              : "Ainda nenhum"}
            {inbox?.last_video_ref ? (
              <>
                <br />
                <small className="muted">{inbox.last_video_ref}</small>
              </>
            ) : null}
            {inbox?.last_model_version ? (
              <>
                <br />
                <small className="muted">{inbox.last_model_version}</small>
              </>
            ) : null}
          </dd>
        </div>
      </dl>

      <div className="toolbar" style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
        {shadowOn === false ? (
          <button type="button" disabled={busy} onClick={() => void toggleShadow(true)}>
            Ligar sombra neste evento
          </button>
        ) : shadowOn === true ? (
          <button type="button" className="secondary" disabled={busy} onClick={() => void toggleShadow(false)}>
            Desligar sombra
          </button>
        ) : null}
        {promoteDraftOn === false ? (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void togglePromoteDraft(true)}
          >
            Ligar promoção a rascunho
          </button>
        ) : promoteDraftOn === true ? (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void togglePromoteDraft(false)}
          >
            Desligar promoção a rascunho
          </button>
        ) : null}
        <span className="muted">
          Sombra:{" "}
          {shadowOn === null ? "—" : shadowOn ? "ligada (worker pode enviar)" : "desligada"}
        </span>
        {!apiBase.includes(":3001") ? (
          <span className="error">API base deveria ser :3001 — confira o comando.</span>
        ) : (
          <span className="muted">
            API worker: <code>{apiBase}</code>
          </span>
        )}
      </div>

      <div className="section-title" style={{ marginTop: "1.25rem" }}>
        <h3>Confiabilidade (OCR / lock)</h3>
      </div>
      <p className="muted">
        Limiares por evento. Valores mais baixos confirmam mais (e arriscam mais erros); mais altos
        são mais rigorosos. O worker live aplica no poll do kill-switch — sem reiniciar.
      </p>
      <form
        onSubmit={(e) => void saveReliability(e)}
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(11rem, 1fr))",
          gap: "0.75rem",
          alignItems: "end",
          marginTop: "0.5rem",
        }}
      >
        <label>
          OCR mín.
          <input
            type="number"
            min={0}
            max={1}
            step={0.05}
            value={reliabilityDraft.min_confidence}
            onChange={(e) => setRelField("min_confidence", Number(e.target.value))}
          />
          <small className="muted">Aceitar bib (≥ {RELIABILITY_DEFAULTS.min_confidence})</small>
        </label>
        <label>
          Lock
          <input
            type="number"
            min={0}
            max={1}
            step={0.01}
            value={reliabilityDraft.lock_conf}
            onChange={(e) => setRelField("lock_conf", Number(e.target.value))}
          />
          <small className="muted">Confirmar travamento</small>
        </label>
        <label>
          Lock instantâneo
          <input
            type="number"
            min={0}
            max={1}
            step={0.01}
            value={reliabilityDraft.instant_lock_conf}
            onChange={(e) => setRelField("instant_lock_conf", Number(e.target.value))}
          />
          <small className="muted">1 leitura forte</small>
        </label>
        <label>
          Nº confirmações
          <input
            type="number"
            min={1}
            max={5}
            step={1}
            value={reliabilityDraft.confirm_lock}
            onChange={(e) => setRelField("confirm_lock", Number(e.target.value))}
          />
          <small className="muted">Leituras iguais</small>
        </label>
        <label>
          Peito mín.
          <input
            type="number"
            min={0}
            max={1}
            step={0.05}
            value={reliabilityDraft.score_thresh}
            onChange={(e) => setRelField("score_thresh", Number(e.target.value))}
          />
          <small className="muted">Score FRCNN</small>
        </label>
        <label>
          OCR / frame
          <input
            type="number"
            min={1}
            max={16}
            step={1}
            value={reliabilityDraft.ocr_top_k}
            onChange={(e) => setRelField("ocr_top_k", Number(e.target.value))}
          />
          <small className="muted">Peitos em paralelo</small>
        </label>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button type="submit" disabled={busy}>
            Guardar confiabilidade
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => setReliabilityDraft(reliability)}
          >
            Reverter
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => setReliabilityDraft({ ...RELIABILITY_DEFAULTS })}
          >
            Defaults
          </button>
        </div>
      </form>

      <form
        onSubmit={(e) => void createCredential(e)}
        style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "end", marginTop: "0.75rem" }}
      >
        <label>
          Nome do token
          <input
            value={credLabel}
            onChange={(e) => setCredLabel(e.target.value)}
            minLength={2}
            maxLength={80}
            required
            disabled={busy}
          />
        </label>
        <label>
          Checkpoint do worker
          <select
            value={checkpointId}
            onChange={(e) => setCheckpointId(e.target.value)}
            disabled={busy || points.length === 0}
          >
            {points.length === 0 ? <option value="">Sem checkpoints</option> : null}
            {points.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={busy || credLabel.trim().length < 2}>
          Criar token
        </button>
      </form>

      {freshToken ? (
        <div className="access-login-link" style={{ marginTop: "0.75rem" }}>
          <strong>Token de {freshToken.label} (visível só agora)</strong>
          <p>
            <code style={{ wordBreak: "break-all" }}>{freshToken.token}</code>
          </p>
          <CopyButton value={freshToken.token} label="Copiar token do worker" />
          <p className="muted">{freshToken.note}</p>
        </div>
      ) : null}

      <div style={{ marginTop: "0.75rem" }}>
        <strong>Comando PowerShell</strong>
        <p className="muted">
          API: <code>{apiBase}</code> · Evento: <code>{eventId}</code>
          {checkpointId ? (
            <>
              {" "}
              · Checkpoint: <code>{cpName(checkpointId)}</code>
            </>
          ) : null}
        </p>
        <pre
          style={{
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            maxHeight: "16rem",
            overflow: "auto",
            margin: "0.5rem 0",
          }}
        >
          {snippet}
        </pre>
        <CopyButton value={snippet} label="Copiar comando do worker" />
        {!freshToken ? (
          <p className="muted">
            O comando inclui <code>&lt;cole-o-token&gt;</code> até criar um token novo nesta sessão.
          </p>
        ) : null}
      </div>

      <div style={{ marginTop: "1.25rem" }}>
        <strong>Live sombra (L2 / L3b)</strong>
        <p className="muted">
          Telemóvel WHIP → MediaMTX → worker <code>shadow_live</code> no RTSP{" "}
          <code>tg_&lt;access_id&gt;</code>. Mesmos candidatos da Visão / Passagens.
        </p>
        <div className="chip-columns" style={{ marginTop: "0.5rem" }}>
          <label>
            Acesso câmara (access_id)
            <select
              value={accessId}
              onChange={(e) => setAccessId(e.target.value)}
              disabled={busy || camerasForCheckpoint.length === 0}
            >
              {camerasForCheckpoint.length === 0 ? (
                <option value="">Sem acesso câmara neste posto</option>
              ) : null}
              {camerasForCheckpoint.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} · {c.checkpoint_name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Base RTSP (worker)
            <input
              value={rtspBase}
              onChange={(e) => setRtspBase(e.target.value)}
              disabled={busy}
              spellCheck={false}
            />
          </label>
          <label>
            Base WHIP (telemóvel / API)
            <input
              value={whipBase}
              onChange={(e) => setWhipBase(e.target.value)}
              disabled={busy}
              spellCheck={false}
            />
          </label>
          <label>
            Stream do worker (RTSP L3b)
            <input
              value={liveStreamPath}
              onChange={(e) => setLiveStreamPath(e.target.value)}
              disabled={busy}
              spellCheck={false}
            />
          </label>
        </div>
        {accessId ? (
          <div className="muted" style={{ display: "grid", gap: "0.35rem" }}>
            <span>
              access_id: <code>{accessId}</code>{" "}
              <CopyButton value={accessId} label="Copiar access_id" />
            </span>
            <span>
              RTSP: <code>{liveRtspUrl(accessId, rtspBase)}</code>{" "}
              <CopyButton
                value={liveRtspUrl(accessId, rtspBase)}
                label="Copiar RTSP L3b"
              />
            </span>
            <span>
              WHIP: <code>{liveWhipUrl(accessId, whipBase)}</code>{" "}
              <CopyButton
                value={liveWhipUrl(accessId, whipBase)}
                label="Copiar WHIP"
              />
            </span>
          </div>
        ) : (
          <p className="muted">
            Crie um acesso <strong>Câmara (IA)</strong> em Checkpoint → Acessos.
          </p>
        )}
        <pre
          style={{
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            maxHeight: "16rem",
            overflow: "auto",
            margin: "0.5rem 0",
          }}
        >
          {liveSnippet}
        </pre>
        <CopyButton value={liveSnippet} label="Copiar comando live (L3b)" />
        <button
          type="button"
          className="secondary"
          style={{ marginLeft: "0.5rem" }}
          disabled={busy}
          onClick={() =>
            void refreshLiveStatus().catch((e: Error) => setError(e.message))
          }
        >
          Actualizar acessos câmara
        </button>
      </div>

      <div className="table-wrap" style={{ marginTop: "0.75rem" }}>
        <table>
          <thead>
            <tr>
              <th>Label</th>
              <th>Criado</th>
              <th>Estado</th>
              <th>Acções</th>
            </tr>
          </thead>
          <tbody>
            {credentials.map((c) => (
              <tr key={c.id}>
                <td>{c.label}</td>
                <td>
                  <small>{new Date(c.created_at).toLocaleString("pt-BR")}</small>
                </td>
                <td>{c.revoked_at ? "Revogado" : "Activo"}</td>
                <td>
                  {!c.revoked_at ? (
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      onClick={() => void revokeCredential(c.id)}
                    >
                      Revogar
                    </button>
                  ) : (
                    <small className="muted">—</small>
                  )}
                </td>
              </tr>
            ))}
            {!credentials.length ? (
              <tr>
                <td colSpan={4} className="muted">
                  Nenhum token ainda. Crie um para o worker sombra.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {activeCredentials.length === 0 ? (
        <p className="muted">Sem tokens activos — o worker será rejeitado na autenticação.</p>
      ) : null}

      <div className="section-title" style={{ marginTop: "1.25rem" }}>
        <h3>Enviar vídeo (sombra)</h3>
      </div>
      <p className="muted">
        Sem PowerShell: caminho local na máquina da API, ou upload do ficheiro. Requer sombra ligada.
        O job cria um token temporário e corre o mesmo <code>shadow_publish</code>.
      </p>
      <div
        style={{
          display: "flex",
          gap: "0.75rem",
          flexWrap: "wrap",
          alignItems: "end",
          marginTop: "0.5rem",
        }}
      >
        <label style={{ flex: "1 1 18rem" }}>
          Caminho no servidor
          <input
            value={videoPath}
            onChange={(e) => setVideoPath(e.target.value)}
            disabled={busy}
            style={{ width: "100%" }}
          />
        </label>
        <label>
          Máx. frames
          <input
            type="number"
            min={1}
            max={500}
            value={maxFrames}
            onChange={(e) => setMaxFrames(Number(e.target.value) || 40)}
            disabled={busy}
            style={{ width: "5rem" }}
          />
        </label>
        <button
          type="button"
          disabled={busy || !shadowOn || !checkpointId || !videoPath.trim()}
          onClick={() => void startJobFromPath()}
        >
          Enviar caminho
        </button>
      </div>
      <div
        style={{
          display: "flex",
          gap: "0.75rem",
          flexWrap: "wrap",
          alignItems: "end",
          marginTop: "0.75rem",
        }}
      >
        <label>
          Ou ficheiro
          <input
            type="file"
            accept="video/*,.mp4,.mov,.mkv,.avi,.webm"
            disabled={busy}
            onChange={(e) => setVideoFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <button
          type="button"
          disabled={busy || !shadowOn || !checkpointId || !videoFile}
          onClick={() => void startJobFromUpload()}
        >
          Enviar upload
        </button>
      </div>
      {activeJobId ? (
        <p className="muted" role="status">
          Job activo: <code>{activeJobId.slice(0, 8)}</code> — a aguardar conclusão…
        </p>
      ) : null}
      {jobs.length ? (
        <div className="table-wrap" style={{ marginTop: "0.75rem" }}>
          <table>
            <thead>
              <tr>
                <th>Vídeo</th>
                <th>Estado</th>
                <th>Frames</th>
                <th>Criado</th>
                <th>Erro / log</th>
              </tr>
            </thead>
            <tbody>
              {jobs.slice(0, 5).map((j) => (
                <tr key={j.id}>
                  <td>
                    <small>{j.video_name}</small>
                  </td>
                  <td>{j.status}</td>
                  <td>{j.max_frames}</td>
                  <td>
                    <small>{new Date(j.created_at).toLocaleString("pt-BR")}</small>
                  </td>
                  <td>
                    <small className="muted">
                      {j.error || (j.log_tail ? j.log_tail.slice(-180) : "—")}
                    </small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="section-title" style={{ marginTop: "1.25rem" }}>
        <h3>Auditoria da revisão</h3>
      </div>
      <p className="muted">
        Contagens humanas neste evento. “Corrigido” = aceite com bib alterado. Export não afecta
        passagens oficiais.
      </p>
      <dl className="review-summary">
        <div>
          <dt>Sugeridos</dt>
          <dd>{reviewStats?.suggested ?? counts.suggested ?? 0}</dd>
        </div>
        <div>
          <dt>Aceites</dt>
          <dd>{reviewStats?.accepted ?? 0}</dd>
        </div>
        <div>
          <dt>Corrigidos</dt>
          <dd>{reviewStats?.corrected ?? 0}</dd>
        </div>
        <div>
          <dt>Rejeitados</dt>
          <dd>{reviewStats?.rejected ?? counts.rejected ?? 0}</dd>
        </div>
        <div>
          <dt>Última revisão</dt>
          <dd>
            {reviewStats?.last_reviewed_at
              ? new Date(reviewStats.last_reviewed_at).toLocaleString("pt-BR")
              : reviewedTotal
                ? "—"
                : "Ainda nenhuma"}
          </dd>
        </div>
      </dl>
      <div className="toolbar" style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => void exportReviews("csv", "reviewed")}
        >
          Export CSV (revistos)
        </button>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => void exportReviews("jsonl", "reviewed")}
        >
          Export JSONL (revistos)
        </button>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => void exportReviews("csv", "all")}
        >
          Export CSV (todos)
        </button>
      </div>

      <div className="section-title" style={{ marginTop: "1.25rem" }}>
        <h3>Candidatos</h3>
      </div>
      <p className="muted">
        Vista agrupada: um peito (track + bib) por linha. O worker continua a enviar um evento por
        frame — aqui só se resume para revisão.
      </p>
      <div className="toolbar" style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
        <label>
          Filtrar{" "}
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
            disabled={busy}
          >
            <option value="suggested">Sugeridos ({counts.suggested ?? 0})</option>
            <option value="accepted">Aceites ({counts.accepted ?? 0})</option>
            <option value="rejected">Rejeitados ({counts.rejected ?? 0})</option>
            <option value="all">Todos</option>
          </select>
        </label>
        <label>
          Vista{" "}
          <select
            value={viewMode}
            onChange={(e) => setViewMode(e.target.value as "grouped" | "detail")}
            disabled={busy}
          >
            <option value="grouped">
              Agrupado ({groups.length} grupo{groups.length === 1 ? "" : "s"})
            </option>
            <option value="detail">Detalhe ({rawCount} frame{rawCount === 1 ? "" : "s"})</option>
          </select>
        </label>
        <button type="button" disabled={busy} onClick={() => void refreshCandidates()}>
          Actualizar
        </button>
      </div>

      {viewMode === "grouped" ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bib</th>
                <th>Frames</th>
                <th>Tempo (início–fim)</th>
                <th>Conf (mín/méd/máx)</th>
                <th>Track</th>
                <th>Checkpoint</th>
                <th>Modelo</th>
                <th>Estado</th>
                <th>Acções</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.key}>
                  <td>
                    <strong>{g.bib}</strong>
                    {g.locked ? <small> · lock</small> : null}
                    {g.held ? <small> · hold</small> : null}
                  </td>
                  <td>{g.n}</td>
                  <td>
                    {g.n === 1
                      ? formatMs(g.tMin)
                      : `${formatMs(g.tMin)} → ${formatMs(g.tMax)}`}
                  </td>
                  <td>
                    {g.confMin.toFixed(2)} / {g.confAvg.toFixed(2)} / {g.confMax.toFixed(2)}
                  </td>
                  <td>{g.track_id ?? "—"}</td>
                  <td>{cpName(g.checkpoint_id)}</td>
                  <td>
                    <small>{g.model_version}</small>
                  </td>
                  <td>
                    {g.status === "mixed"
                      ? "Misto"
                      : (statusLabel[g.status] ?? g.status)}
                  </td>
                  <td>
                    {g.suggestedIds.length ? (
                      <span style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void reviewGroup(g, "accept")}
                        >
                          Certo ({g.suggestedIds.length})
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void reviewGroup(g, "reject")}
                        >
                          Errado
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setCorrectGroupKey(g.key);
                            setCorrectBib(g.bib);
                            setCorrectId(null);
                          }}
                        >
                          Corrigir
                        </button>
                      </span>
                    ) : g.alreadyPromoted ? (
                      <small className="muted">Rascunho criado</small>
                    ) : promoteDraftOn && g.promoteId ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void promoteDraft(g.promoteId!, `bib ${g.bib}`)}
                      >
                        Promover rascunho
                      </button>
                    ) : (
                      <small className="muted">—</small>
                    )}
                    {correctGroupKey === g.key ? (
                      <span style={{ display: "flex", gap: "0.35rem", marginTop: "0.35rem" }}>
                        <input
                          value={correctBib}
                          onChange={(e) => setCorrectBib(e.target.value)}
                          maxLength={8}
                          aria-label="Novo bib do grupo"
                          style={{ width: "5rem" }}
                        />
                        <button
                          type="button"
                          disabled={busy || !/^[0-9]{1,8}$/.test(correctBib)}
                          onClick={() => void reviewGroup(g, "correct", correctBib)}
                        >
                          Guardar
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setCorrectGroupKey(null)}
                        >
                          Cancelar
                        </button>
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
              {!groups.length ? (
                <tr>
                  <td colSpan={9} className="muted">
                    Sem candidatos neste filtro. Corra o worker sombra ou mude o filtro.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bib</th>
                <th>Tempo vídeo</th>
                <th>Conf</th>
                <th>Track</th>
                <th>Checkpoint</th>
                <th>Modelo</th>
                <th>Estado</th>
                <th>Vídeo</th>
                <th>Acções</th>
              </tr>
            </thead>
            <tbody>
              {(data?.items ?? []).map((row) => (
                <tr key={row.id}>
                  <td>
                    <strong>{row.effective_bib}</strong>
                    {row.reviewed_bib && row.reviewed_bib !== row.bib ? (
                      <small className="muted"> (era {row.bib})</small>
                    ) : null}
                    {row.locked ? <small> · lock</small> : null}
                    {row.held ? <small> · hold</small> : null}
                  </td>
                  <td>{formatMs(Number(row.t_ms))}</td>
                  <td>{Number(row.conf).toFixed(2)}</td>
                  <td>{row.track_id ?? "—"}</td>
                  <td>{cpName(row.checkpoint_id)}</td>
                  <td>
                    <small>{row.model_version}</small>
                  </td>
                  <td>{statusLabel[row.status] ?? row.status}</td>
                  <td>
                    <small>{row.video_ref ?? "—"}</small>
                  </td>
                  <td>
                    {row.status === "suggested" ? (
                      <span style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void review(row.id, "accept")}
                        >
                          Certo
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void review(row.id, "reject")}
                        >
                          Errado
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setCorrectId(row.id);
                            setCorrectBib(row.bib);
                            setCorrectGroupKey(null);
                          }}
                        >
                          Corrigir
                        </button>
                      </span>
                    ) : row.promoted_observation_id ? (
                      <small className="muted">Rascunho</small>
                    ) : promoteDraftOn && row.status === "accepted" ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void promoteDraft(row.id, `bib ${row.effective_bib}`)}
                      >
                        Promover rascunho
                      </button>
                    ) : (
                      <small className="muted">—</small>
                    )}
                    {correctId === row.id ? (
                      <span style={{ display: "flex", gap: "0.35rem", marginTop: "0.35rem" }}>
                        <input
                          value={correctBib}
                          onChange={(e) => setCorrectBib(e.target.value)}
                          maxLength={8}
                          aria-label="Novo bib"
                          style={{ width: "5rem" }}
                        />
                        <button
                          type="button"
                          disabled={busy || !/^[0-9]{1,8}$/.test(correctBib)}
                          onClick={() => void review(row.id, "correct", correctBib)}
                        >
                          Guardar
                        </button>
                        <button type="button" disabled={busy} onClick={() => setCorrectId(null)}>
                          Cancelar
                        </button>
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
              {!data?.items?.length ? (
                <tr>
                  <td colSpan={9} className="muted">
                    Sem candidatos neste filtro. Corra o worker sombra ou mude o filtro.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
