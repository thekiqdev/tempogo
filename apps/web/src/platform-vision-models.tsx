import { type FormEvent, useEffect, useState } from "react";

type VisionModel = {
  id: string;
  name: string;
  label: string;
  artifact_sha256: string;
  artifact_path: string | null;
  license_note: string | null;
  framework: string | null;
  metrics: Record<string, unknown>;
  links: { cvat?: string; clearml?: string; docs?: string };
  status: "draft" | "approved" | "rejected" | "retired";
  reason: string | null;
  updated_at: string;
};

type List = { items: VisionModel[]; approved: VisionModel | null };

const statusLabel: Record<string, string> = {
  draft: "Rascunho",
  approved: "Aprovado",
  rejected: "Rejeitado",
  retired: "Retirado",
};

async function platformFetch<T>(path: string, csrf: string, method = "GET", body?: unknown) {
  const r = await fetch("/api/v1/platform" + path, {
    method,
    credentials: "same-origin",
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(method !== "GET" ? { "X-CSRF-Token": csrf } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error?.message ?? "Falha na plataforma");
  return data as T;
}

export function PlatformVisionModels({ csrf }: { csrf: string }) {
  const [data, setData] = useState<List | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: "bib-detector-frcnn-mobilenet",
    label: "FRCNN MobileNet peitoral",
    artifact_sha256: "",
    artifact_path: "D:\\tempogo-mlops\\models\\bib_detector_frcnn_mobilenet.pt",
    license_note: "torchvision BSD-style — sem Ultralytics/AGPL",
    framework: "pytorch",
    cvat: "",
    clearml: "",
  });

  async function refresh() {
    setData(await platformFetch<List>("/vision/models", csrf));
  }

  useEffect(() => {
    refresh().catch((e: Error) => setError(e.message));
  }, [csrf]);

  async function register(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await platformFetch("/vision/models", csrf, "POST", {
        name: form.name,
        label: form.label,
        artifact_sha256: form.artifact_sha256.trim().toLowerCase(),
        artifact_path: form.artifact_path || undefined,
        license_note: form.license_note || undefined,
        framework: form.framework || undefined,
        links: {
          ...(form.cvat ? { cvat: form.cvat } : {}),
          ...(form.clearml ? { clearml: form.clearml } : {}),
        },
        manifest: { name: form.name, source: "super-admin-register" },
        metrics: {},
      });
      setNotice("Modelo registado como rascunho.");
      window.dispatchEvent(new Event("platform:saved"));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha");
    } finally {
      setBusy(false);
    }
  }

  async function act(id: string, action: "approve" | "reject" | "revert") {
    const raw = prompt(
      action === "approve"
        ? "Motivo da aprovação (opcional):"
        : "Motivo (obrigatório, mín. 5 caracteres):",
    );
    if (raw === null) return;
    const reason = raw.trim();
    if (action !== "approve" && reason.length < 5) {
      setError("Indique um motivo com pelo menos 5 caracteres.");
      return;
    }
    if (action === "approve" && reason.length > 0 && reason.length < 5) {
      setError("Motivo demasiado curto.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body =
        action === "approve"
          ? reason
            ? { reason }
            : {}
          : { reason };
      await platformFetch(`/vision/models/${id}/${action}`, csrf, "POST", body);
      setNotice(
        action === "approve"
          ? "Modelo aprovado — worker só aceita esta versão."
          : action === "revert"
            ? "Revertido para esta versão."
            : "Modelo rejeitado.",
      );
      window.dispatchEvent(new Event("platform:saved"));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="crm-panel" aria-label="Modelos de visão">
      <h2>Modelos de visão</h2>
      <p className="muted">
        Catálogo P5: registar manifesto/hash e <strong>aprovar</strong> a versão que o worker sombra
        pode usar. Não faz upload de pesos nem treino.
      </p>
      {error ? <p className="error">{error}</p> : null}
      {notice ? (
        <p role="status" className="crm-notice">
          {notice}
        </p>
      ) : null}

      {data?.approved ? (
        <p>
          <strong>Activo:</strong> {data.approved.label}{" "}
          <code>{data.approved.name}</code> · sha256{" "}
          <code>{data.approved.artifact_sha256.slice(0, 12)}…</code>
        </p>
      ) : (
        <p className="muted">Nenhum modelo aprovado — o worker rejeitará candidatos.</p>
      )}

      <form data-draft onSubmit={(e) => void register(e)} className="crm-form">
        <h3>Registar versão (metadados)</h3>
        <label>
          Name / model_version
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <label>
          Label
          <input
            required
            value={form.label}
            onChange={(e) => setForm({ ...form, label: e.target.value })}
          />
        </label>
        <label>
          artifact_sha256 (64 hex)
          <input
            required
            pattern="[a-fA-F0-9]{64}"
            value={form.artifact_sha256}
            onChange={(e) => setForm({ ...form, artifact_sha256: e.target.value })}
          />
        </label>
        <label>
          Caminho local (referência)
          <input
            value={form.artifact_path}
            onChange={(e) => setForm({ ...form, artifact_path: e.target.value })}
          />
        </label>
        <label>
          Licença
          <input
            value={form.license_note}
            onChange={(e) => setForm({ ...form, license_note: e.target.value })}
          />
        </label>
        <label>
          Link CVAT
          <input
            value={form.cvat}
            onChange={(e) => setForm({ ...form, cvat: e.target.value })}
            placeholder="https://…"
          />
        </label>
        <label>
          Link ClearML
          <input
            value={form.clearml}
            onChange={(e) => setForm({ ...form, clearml: e.target.value })}
            placeholder="https://…"
          />
        </label>
        <button type="submit" disabled={busy}>
          Registar rascunho
        </button>
      </form>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Label</th>
              <th>Version</th>
              <th>Hash</th>
              <th>Estado</th>
              <th>Links</th>
              <th>Acções</th>
            </tr>
          </thead>
          <tbody>
            {(data?.items ?? []).map((m) => (
              <tr key={m.id}>
                <td>{m.label}</td>
                <td>
                  <code>{m.name}</code>
                </td>
                <td>
                  <code title={m.artifact_sha256}>{m.artifact_sha256.slice(0, 12)}…</code>
                </td>
                <td>{statusLabel[m.status] ?? m.status}</td>
                <td>
                  {m.links?.cvat ? (
                    <a href={m.links.cvat} target="_blank" rel="noreferrer">
                      CVAT
                    </a>
                  ) : null}{" "}
                  {m.links?.clearml ? (
                    <a href={m.links.clearml} target="_blank" rel="noreferrer">
                      ClearML
                    </a>
                  ) : null}
                </td>
                <td>
                  <span style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                    {m.status !== "approved" ? (
                      <button type="button" disabled={busy} onClick={() => void act(m.id, "approve")}>
                        Aprovar
                      </button>
                    ) : null}
                    {m.status === "draft" || m.status === "retired" ? (
                      <button type="button" disabled={busy} onClick={() => void act(m.id, "reject")}>
                        Rejeitar
                      </button>
                    ) : null}
                    {m.status !== "approved" && m.status !== "rejected" ? (
                      <button type="button" disabled={busy} onClick={() => void act(m.id, "revert")}>
                        Reverter p/ esta
                      </button>
                    ) : null}
                  </span>
                </td>
              </tr>
            ))}
            {!data?.items?.length ? (
              <tr>
                <td colSpan={6} className="muted">
                  Sem modelos. Registe o manifesto do ensaio (sha256 do .pt).
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
