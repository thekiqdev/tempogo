import { FormEvent, useEffect, useState } from "react";
import { api } from "./api";

const DELAY_MAX_MS = 8000;
const DELAY_DEFAULT_MS = 250;

type VisionReliability = {
  preview_delay_ms?: number;
};

/**
 * Atraso do preview da câmara IA — só visual (WHIP/worker ao vivo).
 * Guardado em vision_reliability do evento (aba Configuração).
 */
export function EventVisionPreviewSettings({
  eventId,
  locked,
}: {
  eventId: string;
  locked: boolean;
}) {
  const [delayMs, setDelayMs] = useState(DELAY_DEFAULT_MS);
  const [draft, setDraft] = useState(String(DELAY_DEFAULT_MS));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const st = await api<{ vision_reliability?: VisionReliability }>(
          `/vision/shadow/events/${eventId}/live-status`,
        );
        if (cancelled) return;
        const ms = Math.max(
          0,
          Math.min(
            DELAY_MAX_MS,
            Math.round(Number(st.vision_reliability?.preview_delay_ms ?? DELAY_DEFAULT_MS)),
          ),
        );
        setDelayMs(ms);
        setDraft(String(ms));
      } catch {
        /* defaults */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [eventId]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (locked) return;
    const n = Number(String(draft).trim().replace(",", "."));
    if (!Number.isFinite(n)) {
      setError("Indique um número válido em ms.");
      return;
    }
    const ms = Math.max(0, Math.min(DELAY_MAX_MS, Math.round(n)));
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await api<{ vision_reliability: { preview_delay_ms?: number } }>(
        `/events/${eventId}/vision-reliability`,
        "POST",
        { preview_delay_ms: ms },
      );
      const next = Math.max(
        0,
        Math.min(
          DELAY_MAX_MS,
          Math.round(Number(r.vision_reliability.preview_delay_ms ?? ms)),
        ),
      );
      setDelayMs(next);
      setDraft(String(next));
      setNotice(
        next === 0
          ? "Preview ao vivo (0 ms). Reinicie a leitura na câmara para aplicar."
          : `Atraso do preview = ${next} ms. Reinicie a leitura na câmara para aplicar.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao guardar atraso");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="section-title">
        <h3>Câmara IA — atraso do preview</h3>
      </div>
      <p className="muted">
        Só atrasa o ecrã do telemóvel para alinhar as caixas. O stream WHIP e o OCR no servidor
        continuam ao vivo. 0 = sem atraso.
      </p>
      <form className="transition" onSubmit={(ev) => void save(ev)}>
        <label>
          Atraso do ecrã (ms)
          <input
            type="number"
            min={0}
            max={DELAY_MAX_MS}
            step={50}
            value={draft}
            disabled={locked || busy}
            onChange={(e) => setDraft(e.target.value)}
          />
          <small className="muted">
            Actual: {delayMs} ms · máx. {DELAY_MAX_MS} ms
          </small>
        </label>
        <button className="primary" disabled={locked || busy}>
          {busy ? "A guardar…" : "Guardar atraso"}
        </button>
      </form>
      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="ok">{notice}</p> : null}
    </section>
  );
}
