import type { Checkpoint as CP, RaceEvent as Race, AdminSession as User } from "@tempogo/contracts";
import { type FormEvent, StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { timezoneLabels } from "./admin-format";
import { type AdminPath, buildAdminPath, parseAdminPath, syncAdminPath } from "./admin-path";
import { api, setCsrf } from "./api";
import { AuditPanel } from "./audit-panel";
import { AccessPanel } from "./capture-admin";
import { EventChipSettings } from "./chip-import";
import { EventVisionPreviewSettings } from "./event-vision-preview-settings";
import { CheckpointForm, EventForm } from "./event-forms";
import { EventOverview } from "./event-overview";
import { FieldApp } from "./field";
import { ObservationPanel, ReconciliationPanel } from "./management-panel";
import { HeaderActions, HeaderActionsContext, HeaderContent, HeaderContext } from "./page-header";
import { PlatformApp } from "./platform";
import { RecoveryPanel } from "./recovery-admin";
import { VisionShadowPanel } from "./vision-shadow-panel";
import "./style.css";

type EventView = {
  tab: string;
  editEvent: boolean;
  checkpointId: string | "new" | null;
  checkpointAction: "edit" | "access" | null;
};

function viewFromPath(path: AdminPath): EventView {
  if (path.kind !== "event") {
    return { tab: "summary", editEvent: false, checkpointId: null, checkpointAction: null };
  }
  return {
    tab: path.tab,
    editEvent: path.editEvent,
    checkpointId: path.checkpointId,
    checkpointAction: path.checkpointAction,
  };
}

const states: Record<string, string> = {
  draft: "Rascunho",
  ready: "Pronto",
  running: "Em andamento",
  closed: "Encerrado",
  finalized: "Finalizado",
  archived: "Arquivado",
};
const kinds: Record<string, string> = {
  start: "Largada",
  intermediate: "Intermediário",
  finish: "Chegada",
};
function ErrorMessage({ text }: { text: string }) {
  return text ? (
    <p className="error" role="alert">
      {text}
    </p>
  ) : null;
}
function Brand() {
  return (
    <span className="brand">
      Tempo<span>Go</span>
    </span>
  );
}
function Auth({ onLogin }: { onLogin: (u: User) => void }) {
  const [mode, setMode] = useState(() => (location.hash.startsWith("#reset=") ? "reset" : "login"));
  const [resetToken] = useState(
    () => new URLSearchParams(location.hash.slice(1)).get("reset") ?? "",
  );
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState(""),
    [temporaryPassword, setTemporaryPassword] = useState("");
  const [organizations, setOrganizations] = useState<{ id: string; name: string }[]>([]),
    [org, setOrg] = useState("");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (location.hash.startsWith("#reset=")) history.replaceState(null, "", location.pathname);
  }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      if (mode === "login") {
        const result = await api<
          | User
          | { organizations: { id: string; name: string }[] }
          | { password_change_required: true }
        >("/auth/admin/login", "POST", {
          email,
          password,
          ...(org ? { organization_id: org } : {}),
        });
        if ("password_change_required" in result) {
          setTemporaryPassword(password);
          setPassword("");
          setConfirm("");
          setMode("change-initial");
        } else if ("organizations" in result) {
          setOrganizations(result.organizations);
          setOrg(result.organizations[0]?.id ?? "");
        } else {
          setCsrf(result.csrf_token);
          onLogin(result);
        }
      } else if (mode === "change-initial") {
        if (password !== confirm) throw new Error("As senhas devem ser iguais.");
        const r = await api<{ message: string }>("/auth/password/change-initial", "POST", {
          email,
          password: temporaryPassword,
          new_password: password,
        });
        setTemporaryPassword("");
        setPassword("");
        setConfirm("");
        setMode("login");
        setNotice(r.message);
      } else if (mode === "forgot") {
        const r = await api<{ message: string }>("/auth/password/forgot", "POST", { email });
        setNotice(r.message);
      } else {
        if (password !== confirm) throw new Error("As senhas devem ser iguais.");
        const r = await api<{ message: string }>("/auth/password/reset", "POST", {
          token: resetToken,
          password,
        });
        setMode("login");
        setPassword("");
        setNotice(r.message);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha de acesso");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login-layout">
      <aside className="login-story">
        <Brand />
        <div>
          <p className="eyebrow">CORRIDAS DE RUA</p>
          <h1>
            Uma prova.
            <br />
            Todos os pontos
            <br />
            sob seu controle.
          </h1>
          <p>Prepare o percurso, organize os checkpoints e deixe tudo pronto para a equipe.</p>
        </div>
        <span className="login-foot">TempoGo · Administração de provas</span>
      </aside>
      <main className="login-panel">
        <div className="auth-card">
          <p className="eyebrow">ACESSO DO ORGANIZADOR</p>
          <h2>
            {mode === "login"
              ? "Bem-vindo de volta"
              : mode === "forgot"
                ? "Recuperar acesso"
                : "Definir nova senha"}
          </h2>
          <p className="muted">
            {mode === "login"
              ? "Entre para preparar a sua próxima corrida."
              : mode === "forgot"
                ? "Enviaremos um link de uso único para seu email."
                : "Escolha uma senha com pelo menos 12 caracteres."}
          </p>
          <form onSubmit={submit}>
            {mode !== "reset" && mode !== "change-initial" && (
              <label>
                Email
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}
            {mode !== "forgot" && (
              <label>
                Senha
                <input
                  type="password"
                  required
                  minLength={mode === "reset" || mode === "change-initial" ? 12 : 1}
                  maxLength={128}
                  autoComplete={
                    mode === "reset" || mode === "change-initial"
                      ? "new-password"
                      : "current-password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            )}
            {(mode === "reset" || mode === "change-initial") && (
              <label>
                Confirmar senha
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </label>
            )}
            {organizations.length > 0 && mode === "login" && (
              <label>
                Organização
                <select value={org} onChange={(e) => setOrg(e.target.value)}>
                  {organizations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <ErrorMessage text={error} />
            {notice && (
              <p className="success" role="status">
                {notice}
              </p>
            )}
            <button className="primary full" disabled={busy}>
              {busy
                ? "Aguarde…"
                : mode === "login"
                  ? "Entrar na organização"
                  : mode === "forgot"
                    ? "Enviar instruções"
                    : "Salvar nova senha"}
            </button>
          </form>
          <button
            className="text-button"
            onClick={() => {
              setMode(mode === "login" ? "forgot" : "login");
              setError("");
              setNotice("");
            }}
          >
            {mode === "login" ? "Esqueci minha senha" : "Voltar para o login"}
          </button>
        </div>
      </main>
    </div>
  );
}
function Detail({
  race,
  view,
  onViewChange,
  onReload,
  onBack,
}: {
  race: Race;
  view: EventView;
  onViewChange: (next: EventView) => void;
  onReload: () => Promise<void>;
  onBack: () => void;
}) {
  const [points, setPoints] = useState<CP[]>([]),
    [pointsLoading, setPointsLoading] = useState(true),
    [pointsError, setPointsError] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const tab = view.tab;
  const edit = view.editEvent;
  const editingCheckpoint =
    view.checkpointAction === "edit" && view.checkpointId
      ? view.checkpointId === "new"
        ? ("new" as const)
        : points.find((p) => p.id === view.checkpointId)
      : null;
  const cpAccess =
    view.checkpointAction === "access" && view.checkpointId && view.checkpointId !== "new"
      ? (points.find((p) => p.id === view.checkpointId) ?? null)
      : null;
  const waitingCheckpoint =
    !!view.checkpointId &&
    view.checkpointId !== "new" &&
    pointsLoading &&
    (view.checkpointAction === "edit" || view.checkpointAction === "access");
  const choices: Record<string, string[]> = {
    draft: ["ready"],
    ready: ["running", "draft"],
    running: ["closed"],
    closed: ["running", "finalized"],
    finalized: ["closed"],
  };
  async function load() {
    const p = await api<{ items: CP[] }>("/events/" + race.id + "/checkpoints");
    setPoints(p.items);
    setPointsError("");
    setPointsLoading(false);
  }
  useEffect(() => {
    setPointsLoading(true);
    load().catch((e) => {
      setPointsError(e.message);
      setPointsLoading(false);
    });
  }, [race.id, race.version]);
  useEffect(() => {
    if (tab !== "checkpoints") return;
    let active = true;
    const timer = setInterval(() => {
      api<{ items: CP[] }>("/events/" + race.id + "/checkpoints")
        .then((result) => {
          if (active) setPoints(result.items);
        })
        .catch(() => {
          if (active)
            setPoints((previous) => previous.map((p) => ({ ...p, online_devices: undefined })));
        });
    }, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [race.id, tab]);
  async function change(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    const target = String(f.get("target_state"));
    try {
      await api("/events/" + race.id + "/transitions", "POST", {
        target_state: target,
        expected_version: race.version,
        reason: f.get("reason"),
        ...(target === "finalized" && f.get("exception_reason")
          ? { exception_reason: f.get("exception_reason") }
          : {}),
        ...(target === "running" && race.state === "ready"
          ? { gun_start_at: new Date(String(f.get("gun_start_at"))).toISOString() }
          : {}),
      });
      await onReload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function operate(action: "start" | "pause" | "resume") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/events/" + race.id + "/operations", "POST", {
        action,
        expected_version: race.version,
      });
      await onReload();
      if (action !== "pause") {
        onViewChange({
          tab: "summary",
          editEvent: false,
          checkpointId: null,
          checkpointAction: null,
        });
      }
      window.scrollTo(0, 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function navigate(value: string) {
    if (value === "access") {
      onViewChange({
        tab: "checkpoints",
        editEvent: false,
        checkpointId: points[0]?.id ?? null,
        checkpointAction: points[0] ? "access" : null,
      });
    } else {
      onViewChange({
        tab: value,
        editEvent: false,
        checkpointId: null,
        checkpointAction: null,
      });
    }
    setError("");
    window.scrollTo(0, 0);
  }
  const header = (
    <HeaderContent>
      <div className="organizer-heading">
        <button
          className="header-back"
          onClick={onBack}
          aria-label="Todos os eventos"
          title="Todos os eventos"
        >
          ←
        </button>
        <div className="header-title-block">
          <h1>
            {editingCheckpoint
              ? editingCheckpoint === "new"
                ? "Novo checkpoint"
                : "Editar checkpoint"
              : edit
                ? "Editar evento"
                : race.name}
          </h1>
          <p className="header-metadata">
            {(editingCheckpoint || edit) && <span>{race.name}</span>}
            <span>
              {race.category_name}
              {race.distance_m ? " · " + race.distance_m / 1000 + " km" : ""}
            </span>
            <span>{race.local_date.split("-").reverse().join("/")}</span>
            {race.location && <span>{race.location}</span>}
          </p>
        </div>
        <span className={"badge " + race.state}>
          {race.paused_for_edit ? "Pausado para edição" : states[race.state]}
        </span>
      </div>
    </HeaderContent>
  );
  if (pointsError)
    return (
      <section className="panel">
        {header}
        <button className="text-button" onClick={onBack}>
          ← Todos os eventos
        </button>
        <h2>Não foi possível carregar o percurso</h2>
        <ErrorMessage text={pointsError} />
        <button
          className="primary"
          disabled={pointsLoading}
          onClick={async () => {
            setPointsLoading(true);
            try {
              await load();
            } catch (e) {
              setPointsError((e as Error).message);
            } finally {
              setPointsLoading(false);
            }
          }}
        >
          {pointsLoading ? "Carregando…" : "Tentar novamente"}
        </button>
      </section>
    );
  if (waitingCheckpoint)
    return (
      <section className="panel">
        {header}
        <p role="status">Carregando checkpoint…</p>
      </section>
    );
  if (editingCheckpoint)
    return (
      <div className="focused-editor">
        {header}
        <CheckpointForm
          key={editingCheckpoint === "new" ? "new" : editingCheckpoint.id}
          checkpoint={editingCheckpoint === "new" ? undefined : editingCheckpoint}
          eventId={race.id}
          points={points}
          next={Math.max(0, ...points.map((p) => p.sequence)) + 1}
          onSaved={async () => {
            await onReload();
            await load();
            onViewChange({
              tab: "checkpoints",
              editEvent: false,
              checkpointId: null,
              checkpointAction: null,
            });
          }}
          onCancel={() =>
            onViewChange({
              tab: "checkpoints",
              editEvent: false,
              checkpointId: null,
              checkpointAction: null,
            })
          }
        />{" "}
      </div>
    );
  if (edit)
    return (
      <div className="focused-editor">
        {header}
        <EventForm
          race={race}
          onSave={async () => {
            await onReload();
            onViewChange({
              tab: "settings",
              editEvent: false,
              checkpointId: null,
              checkpointAction: null,
            });
          }}
          onCancel={() =>
            onViewChange({
              tab: "settings",
              editEvent: false,
              checkpointId: null,
              checkpointAction: null,
            })
          }
        />
      </div>
    );
  return (
    <>
      {header}
      <ErrorMessage text={error} />
      <nav className="tabs admin-desktop-tabs" aria-label="Detalhes do evento">
        {[
          ["summary", "Resumo"],
          ["checkpoints", "Checkpoints"],
          ["observations", "Passagens"],
          ["vision", "Visão"],
          ["recovery", "Recuperação"],
          ["audit", "Histórico"],
          ["settings", "Configuração"],
        ].map(([v, n]) => (
          <button
            type="button"
            key={v}
            className={tab === v ? "active" : ""}
            onClick={() => navigate(v ?? "summary")}
          >
            {n}
          </button>
        ))}
      </nav>
      {tab === "summary" && (
        <EventOverview
          race={race}
          busy={busy}
          onOperate={operate}
          points={points}
          loading={pointsLoading}
          onNavigate={navigate}
          onAdd={() =>
            onViewChange({
              tab: "checkpoints",
              editEvent: false,
              checkpointId: "new",
              checkpointAction: "edit",
            })
          }
        />
      )}
      {tab === "more" && (
        <section className="admin-more">
          <h2>Mais opções</h2>
          <p className="muted">Encontre as ferramentas da sua prova.</p>
          {[
            ["observations", "Passagens", "Consultar, revisar e exportar registros"],
            ["vision", "Visão (sombra)", "Rever candidatos da IA — não são passagens oficiais"],
            ["recovery", "Recuperação", "Aparelhos e recuperação de registros"],
            ["audit", "Histórico", "Quem alterou o quê na sua prova"],
            ["settings", "Configuração", "Dados, início e encerramento da prova"],
          ].map(([value, label, help]) => (
            <button key={value} onClick={() => navigate(value ?? "summary")}>
              <span>
                <strong>{label}</strong>
                <small>{help}</small>
              </span>
              <span aria-hidden="true">›</span>
            </button>
          ))}
        </section>
      )}
      <nav className="admin-mobile-nav" aria-label="Navegação do evento">
        {(race.state === "running"
          ? [
              ["summary", "Resumo", "▦"],
              ["checkpoints", "Percurso", "↗"],
              ["observations", "Passagens", "≡"],
            ]
          : [
              ["summary", "Resumo", "▦"],
              ["checkpoints", "Percurso", "↗"],
              ["access", "Equipe", "♧"],
              ["more", "Mais", "•••"],
            ]
        ).map(([value, label, icon]) => (
          <button
            key={value}
            aria-current={
              tab === value ||
              (value === "more" &&
              ["settings", "observations", "vision", "recovery", "audit"].includes(tab))
                ? "page"
                : undefined
            }
            onClick={() => navigate(value ?? "summary")}
          >
            <span aria-hidden="true">{icon}</span>
            {label}
          </button>
        ))}
      </nav>

      {tab === "checkpoints" && (
        <>
          {cpAccess ? (
            <AccessPanel
              eventId={race.id}
              points={points}
              initialPoint={cpAccess.id}
              eventClosed={
                ["finalized", "archived"].includes(race.state) ||
                (race.state === "closed" && !race.paused_for_edit)
              }
              onBack={() =>
                onViewChange({
                  tab: "checkpoints",
                  editEvent: false,
                  checkpointId: null,
                  checkpointAction: null,
                })
              }
            />
          ) : (
            <>
              <div className="section-title">
                <h3>
                  Pontos do percurso <span className="count">{points.length}</span>
                </h3>
                {(race.state === "draft" || race.paused_for_edit) && (
                  <HeaderActions>
                    <button
                      className="primary"
                      onClick={() =>
                        onViewChange({
                          tab: "checkpoints",
                          editEvent: false,
                          checkpointId: "new",
                          checkpointAction: "edit",
                        })
                      }
                    >
                      + Adicionar checkpoint
                    </button>
                  </HeaderActions>
                )}
              </div>
              <p className="section-intro">
                Cada checkpoint é um ponto de registro. Organize os pontos na ordem em que os
                corredores passam por eles.
              </p>
              {race.state !== "draft" && !race.paused_for_edit && (
                <p className="next-hint">
                  Percurso disponível para consulta. A edição é permitida enquanto a prova está em
                  rascunho.
                </p>
              )}
              {pointsLoading ? (
                <p role="status">Carregando percurso…</p>
              ) : points.length === 0 ? (
                <div className="empty">
                  <span className="empty-marker">01</span>
                  <h3>Defina o primeiro ponto da prova</h3>
                  <p>Adicione largada, pontos intermediários e chegada na ordem do percurso.</p>
                </div>
              ) : (
                <div className="checkpoint-list">
                  {points.map((p) => (
                    <article className="checkpoint" key={p.id}>
                      <span className="point-number">{String(p.sequence).padStart(2, "0")}</span>
                      <div>
                        <h3>{p.name}</h3>
                        <p>
                          {kinds[p.kind]} ·{" "}
                          {p.distance_m === null
                            ? "Distância não informada"
                            : p.distance_m / 1000 + " km"}{" "}
                          · {p.active ? "Ativo" : "Inativo"}
                        </p>
                      </div>
                      <span
                        className={"checkpoint-presence " + (p.online_devices ? "is-online" : "")}
                      >
                        {p.online_devices == null
                          ? "Presença indisponível"
                          : p.online_devices + " online"}
                      </span>
                      <div className="checkpoint-actions">
                        {(race.state === "draft" || race.paused_for_edit) && (
                          <button
                            className="secondary"
                            onClick={() =>
                              onViewChange({
                                tab: "checkpoints",
                                editEvent: false,
                                checkpointId: p.id,
                                checkpointAction: "edit",
                              })
                            }
                          >
                            Editar
                          </button>
                        )}
                        <button
                          className="secondary"
                          onClick={() =>
                            onViewChange({
                              tab: "checkpoints",
                              editEvent: false,
                              checkpointId: p.id,
                              checkpointAction: "access",
                            })
                          }
                        >
                          Acessos
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
      {tab === "observations" && <ObservationPanel eventId={race.id} points={points} />}
      {tab === "vision" && <VisionShadowPanel eventId={race.id} points={points} />}
      {tab === "recovery" && <RecoveryPanel eventId={race.id} />}
      {tab === "settings" && (
        <>
          <section className="panel">
            <div className="section-title">
              <h3>Dados e operação</h3>
              {(race.state === "draft" || race.paused_for_edit) && (
                <HeaderActions>
                  <button
                    className="secondary"
                    onClick={() =>
                      onViewChange({
                        tab: "settings",
                        editEvent: true,
                        checkpointId: null,
                        checkpointAction: null,
                      })
                    }
                  >
                    Editar dados
                  </button>
                </HeaderActions>
              )}
            </div>
            <dl className="review-summary">
              <div>
                <dt>Voltas</dt>
                <dd>
                  {race.laps ?? 1}
                  {(race.laps ?? 1) > 1
                    ? ` · intervalo mínimo de ${((race.min_lap_seconds ?? 60) / 60).toLocaleString("pt-BR", { maximumFractionDigits: 4 })} minutos`
                    : ""}
                </dd>
              </div>
              <div>
                <dt>Data</dt>
                <dd>{race.local_date.split("-").reverse().join("/")}</dd>
              </div>
              <div>
                <dt>Local</dt>
                <dd>{race.location || "Não informado"}</dd>
              </div>
              <div>
                <dt>Fuso horário</dt>
                <dd>{timezoneLabels[race.timezone] ?? race.timezone}</dd>
              </div>
              <div>
                <dt>Modalidade</dt>
                <dd>
                  {race.category_name} ·{" "}
                  {race.distance_m == null
                    ? "Distância não informada"
                    : race.distance_m / 1000 + " km"}
                </dd>
              </div>
            </dl>
            <p className="muted">
              Os dados e o percurso podem ser editados em rascunho ou durante uma pausa para edição.
            </p>
            {race.gun_start_at && (
              <p>
                Largada:{" "}
                {new Intl.DateTimeFormat("pt-BR", {
                  dateStyle: "short",
                  timeStyle: "medium",
                  timeZone: race.timezone,
                }).format(new Date(race.gun_start_at))}
              </p>
            )}
            {["draft", "ready"].includes(race.state) && (
              <div className="next-hint">
                <p>Para começar, confira as tarefas e use o botão Iniciar evento no Resumo.</p>
                <button className="primary" onClick={() => navigate("summary")}>
                  Ir para o início do evento
                </button>
              </div>
            )}
            {race.state === "running" && (
              <div className="event-pause-control">
                <h3>Precisa editar a prova?</h3>
                <p>
                  Pause a coleta para alterar os dados ou o percurso. A largada original será
                  preservada. Aparelhos offline podem ter registros pendentes, que serão sinalizados
                  para revisão ao sincronizar.
                </p>
                <button className="secondary" disabled={busy} onClick={() => void operate("pause")}>
                  Pausar para editar
                </button>
              </div>
            )}
            {race.paused_for_edit && (
              <div className="event-pause-control">
                <h3>Evento pausado para edição</h3>
                <p>
                  Edite os dados ou o percurso e retome quando estiver pronto. O tempo da prova
                  continua contando desde a largada original.
                </p>
                <button className="secondary" onClick={() => navigate("checkpoints")}>
                  Editar percurso
                </button>
                <button className="primary" disabled={busy} onClick={() => void operate("resume")}>
                  Retomar evento
                </button>
              </div>
            )}
            {!race.paused_for_edit &&
              !["draft", "ready"].includes(race.state) &&
              (choices[race.state]?.length ?? 0) > 0 && (
                <form key={race.state} className="transition" onSubmit={change}>
                  <h3>Próxima ação da prova</h3>
                  <p className="field-help">
                    Preparar libera a conferência da operação. Iniciar habilita a coleta; encerrar
                    interrompe novos registros. Finalize após revisar e conciliar.
                  </p>
                  <label>
                    Próximo estado
                    <select aria-label="Próximo estado" name="target_state">
                      {choices[race.state]?.map((s) => (
                        <option key={s} value={s}>
                          {states[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {race.state === "ready" && (
                    <label>
                      Horário real da largada (fuso deste aparelho)
                      <input
                        type="datetime-local"
                        name="gun_start_at"
                        step="1"
                        defaultValue={new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
                          .toISOString()
                          .slice(0, 19)}
                      />
                    </label>
                  )}
                  <label>
                    Motivo
                    <textarea
                      name="reason"
                      required
                      minLength={3}
                      maxLength={500}
                      placeholder="Descreva a alteração para o histórico"
                    />
                  </label>
                  {race.state === "closed" && (
                    <label>
                      Exceção de conciliação (opcional; mínimo 10 caracteres)
                      <textarea
                        name="exception_reason"
                        minLength={10}
                        maxLength={500}
                        placeholder="Justifique aparelhos não conciliados apenas ao finalizar"
                      />
                    </label>
                  )}
                  <button className="primary" disabled={busy}>
                    {busy ? "Atualizando…" : "Confirmar alteração"}
                  </button>
                </form>
              )}
            <p className="footnote">
              Finalizar exige resolver revisões e conciliar aparelhos ou justificar uma exceção.
              Reabrir retorna à coleta fechada para nova conferência.
            </p>
          </section>
        </>
      )}
      {tab === "settings" && (
        <EventChipSettings
          eventId={race.id}
          locked={["finalized", "archived"].includes(race.state)}
        />
      )}
      {tab === "settings" && (
        <EventVisionPreviewSettings
          eventId={race.id}
          locked={["finalized", "archived"].includes(race.state)}
        />
      )}
      {tab === "settings" && (
        <ReconciliationPanel eventId={race.id} version={race.version} state={race.state} />
      )}
      {tab === "audit" && <AuditPanel eventId={race.id} />}
    </>
  );
}
function Dashboard({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [path, setPath] = useState(() =>
    location.pathname === "/" ? "/eventos" : location.pathname,
  );
  const route = parseAdminPath(path);
  const [events, setEvents] = useState<Race[]>([]),
    [selected, setSelected] = useState<Race | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [offset, setOffset] = useState(0);
  const [headerTarget, setHeaderTarget] = useState<HTMLElement | null>(null);
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(null);
  const create = route.kind === "create";
  const eventView = viewFromPath(route);

  async function refresh() {
    const r = await api<{ items: Race[] }>("/events?limit=20&offset=" + offset);
    setEvents(r.items);
  }

  function go(nextPath: string, mode: "push" | "replace" = "push") {
    syncAdminPath(nextPath, mode);
    setPath(nextPath);
  }

  function openList(mode: "push" | "replace" = "push") {
    setSelected(null);
    go(buildAdminPath({ kind: "list" }), mode);
    refresh().catch((e) => setError(e.message));
  }

  function openCreate() {
    setSelected(null);
    go(buildAdminPath({ kind: "create" }));
  }

  async function open(id: string, propagate = false, view?: EventView) {
    setError("");
    try {
      const race = await api<Race>("/events/" + id);
      setSelected(race);
      const nextView = view ?? eventView;
      const next = buildAdminPath({
        kind: "event",
        eventId: race.id,
        name: race.name,
        tab: nextView.tab,
        editEvent: nextView.editEvent,
        checkpointId: nextView.checkpointId,
        checkpointAction: nextView.checkpointAction,
      });
      go(
        next,
        location.pathname === next ? "replace" : route.kind === "event" ? "replace" : "push",
      );
      return race;
    } catch (e) {
      setError((e as Error).message);
      if (propagate) throw e;
    }
  }

  function changeEventView(next: EventView) {
    if (!selected) return;
    go(
      buildAdminPath({
        kind: "event",
        eventId: selected.id,
        name: selected.name,
        tab: next.tab,
        editEvent: next.editEvent,
        checkpointId: next.checkpointId,
        checkpointAction: next.checkpointAction,
      }),
    );
  }

  useEffect(() => {
    if (location.pathname === "/") syncAdminPath("/eventos", "replace");
    const onPop = () => setPath(location.pathname === "/" ? "/eventos" : location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    setLoading(true);
    refresh()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [offset]);

  useEffect(() => {
    if (route.kind === "list" || route.kind === "create") {
      setSelected(null);
      return;
    }
    if (selected?.id === route.eventId) {
      const canonical = buildAdminPath({
        kind: "event",
        eventId: selected.id,
        name: selected.name,
        tab: route.tab,
        editEvent: route.editEvent,
        checkpointId: route.checkpointId,
        checkpointAction: route.checkpointAction,
      });
      if (canonical !== path) go(canonical, "replace");
      return;
    }
    void open(route.eventId, false, viewFromPath(route));
  }, [route.kind, route.kind === "event" ? route.eventId : ""]);

  return (
    <div className={"workspace admin-workspace" + (selected ? " has-event" : "")}>
      <aside className="sidebar">
        <Brand />
        <div className="org">
          <span>ORGANIZAÇÃO</span>
          <strong>{user.organization.name}</strong>
        </div>
        <button className="side-link" onClick={() => openList()}>
          ◉ Eventos
        </button>
        <details className="sidebar-bottom">
          <summary>Minha conta</summary>
          <span>{user.user.email}</span>
          <button
            onClick={async () => {
              try {
                await api("/auth/logout", "POST");
                onLogout();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Sair da conta ↗
          </button>
        </details>
      </aside>
      <main className="content">
        <header className="topbar organizer-topbar">
          <div className="organizer-header-content" ref={setHeaderTarget}>
            {!selected && (
              <div className="header-title-block">
                <h1>{create ? "Novo evento" : "Eventos"}</h1>
              </div>
            )}
          </div>
          <div className="header-actions" ref={setActionsTarget}>
            {!create && !selected && (
              <button className="primary" onClick={openCreate}>
                + Novo evento
              </button>
            )}
          </div>
        </header>
        <HeaderContext.Provider value={headerTarget}>
          <HeaderActionsContext.Provider value={actionsTarget}>
            <div className="page">
              <ErrorMessage text={error} />
              {create ? (
                <EventForm
                  onSave={async (id) => {
                    await refresh();
                    await open(id, true, {
                      tab: "summary",
                      editEvent: false,
                      checkpointId: null,
                      checkpointAction: null,
                    });
                  }}
                  onCancel={() => openList()}
                />
              ) : selected ? (
                <Detail
                  key={selected.id}
                  race={selected}
                  view={eventView}
                  onViewChange={changeEventView}
                  onReload={async () => {
                    await open(selected.id, true, eventView);
                    await refresh();
                  }}
                  onBack={() => openList()}
                />
              ) : route.kind === "event" ? (
                error ? (
                  <section className="panel">
                    <h2>Não foi possível abrir o evento</h2>
                    <button className="secondary" onClick={() => openList()}>
                      Voltar aos eventos
                    </button>
                    <button
                      className="primary"
                      onClick={() => void open(route.eventId, false, viewFromPath(route))}
                    >
                      Tentar novamente
                    </button>
                  </section>
                ) : (
                  <p role="status">Abrindo evento…</p>
                )
              ) : (
                <>
                  {loading ? (
                    <p role="status">Carregando eventos…</p>
                  ) : events.length === 0 ? (
                    <section className="empty">
                      <span className="empty-marker">01</span>
                      <h2>Sua próxima prova começa aqui</h2>
                      <p>Cadastre o evento e organize os checkpoints do percurso.</p>
                      <button className="primary" onClick={openCreate}>
                        Criar primeiro evento
                      </button>
                    </section>
                  ) : (
                    <div className="events-list">
                      {events.map((e) => (
                        <button
                          className="event-row"
                          key={e.id}
                          onClick={() =>
                            void open(e.id, false, {
                              tab: "summary",
                              editEvent: false,
                              checkpointId: null,
                              checkpointAction: null,
                            })
                          }
                        >
                          <div className="date-tile">
                            <strong>{e.local_date.slice(8)}</strong>
                            <span>
                              {new Date(e.local_date + "T12:00:00")
                                .toLocaleDateString("pt-BR", { month: "short" })
                                .replace(".", "")}
                            </span>
                          </div>
                          <div className="event-info">
                            <h3>{e.name}</h3>
                            <p>
                              {e.location || "Local não informado"} ·{" "}
                              {e.distance_m ? e.distance_m / 1000 + " km" : e.category_name}
                            </p>
                          </div>
                          <span className={"badge " + e.state}>
                            {e.paused_for_edit ? "Pausado para edição" : states[e.state]}
                          </span>
                          <span className="arrow">↗</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="pagination">
                    <button
                      className="secondary"
                      disabled={offset === 0}
                      onClick={() => setOffset(Math.max(0, offset - 20))}
                    >
                      Anterior
                    </button>
                    <span>Página {offset / 20 + 1}</span>
                    <button
                      className="secondary"
                      disabled={events.length < 20}
                      onClick={() => setOffset(offset + 20)}
                    >
                      Próxima
                    </button>
                  </div>
                  <p className="footnote">
                    Cada evento pertence à sua organização. Alterações ficam registradas no
                    histórico.
                  </p>
                </>
              )}
            </div>
          </HeaderActionsContext.Provider>
        </HeaderContext.Provider>
      </main>
    </div>
  );
}
function App() {
  const [resetting] = useState(() => location.hash.startsWith("#reset="));
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    const expired = () => {
      setUser(null);
      setCsrf("");
    };
    window.addEventListener("session-expired", expired);
    if (resetting) {
      setLoading(false);
      return () => window.removeEventListener("session-expired", expired);
    }
    api<User>("/auth/me")
      .then((u) => {
        setCsrf(u.csrf_token);
        setUser(u);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
    return () => window.removeEventListener("session-expired", expired);
  }, []);
  if (loading)
    return (
      <div className="boot" role="status">
        Carregando TempoGo…
      </div>
    );
  return user ? (
    <Dashboard
      user={user}
      onLogout={() => {
        setUser(null);
        setCsrf("");
      }}
    />
  ) : (
    <Auth onLogin={setUser} />
  );
}
const root = document.getElementById("root");
if (!root) throw new Error("Elemento raiz ausente");
createRoot(root).render(
  <StrictMode>
    {location.pathname.startsWith("/plataforma") ? (
      <PlatformApp />
    ) : location.pathname === "/checkpoint" || location.pathname.startsWith("/evento/") ? (
      <FieldApp />
    ) : (
      <App />
    )}
  </StrictMode>,
);
