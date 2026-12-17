import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { transaction } from "./db.js";
import type { PlatformOptions } from "./platform.js";
import { failure, managementAudit, type PlatformGuard } from "./platform-management.js";
import { clearWiclaxBlockedPorts, lanAddresses, wiclaxPoolSnapshot } from "./wiclax-manager.js";
import { formatWiclaxPortPool, parseWiclaxPortPool } from "./wiclax-ports.js";

function cleanUrl(value: string, kind: "http" | "rtsp") {
  const raw = value.trim().replace(/\/$/, "");
  if (!raw) return "";
  if (kind === "http" && !/^https?:\/\//i.test(raw)) return "";
  if (kind === "rtsp" && !/^rtsps?:\/\//i.test(raw)) return "";
  return raw.slice(0, 300);
}

function cleanPrefix(value: string) {
  const cleaned = value.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  return cleaned || "tg";
}

/** Bases WHIP/RTSP automáticas (LAN + env). O utilizador só liga o módulo. */
export function visionLiveAutoDefaults(env: NodeJS.ProcessEnv = process.env) {
  const envWhip = cleanUrl(env.VISION_LIVE_WHIP_BASE ?? "", "http");
  const envRtsp = cleanUrl(env.VISION_LIVE_RTSP_BASE ?? "", "rtsp");
  const path_prefix = cleanPrefix(env.VISION_LIVE_PATH_PREFIX ?? "tg");
  const lan = lanAddresses(env)[0];
  return {
    whip_base: envWhip || (lan ? `http://${lan}:8889` : "http://127.0.0.1:8889"),
    rtsp_base: envRtsp || "rtsp://127.0.0.1:8554",
    path_prefix,
  };
}

function resolveVisionLiveBases(input: {
  whip_base?: string;
  rtsp_base?: string;
  path_prefix?: string;
}) {
  const auto = visionLiveAutoDefaults();
  return {
    whip_base: cleanUrl(String(input.whip_base ?? ""), "http") || auto.whip_base,
    rtsp_base: cleanUrl(String(input.rtsp_base ?? ""), "rtsp") || auto.rtsp_base,
    path_prefix: cleanPrefix(String(input.path_prefix ?? auto.path_prefix)),
  };
}

export async function platformSettings(c: pg.PoolClient) {
  const row = (
    await c.query(
      `SELECT logo_data_url,mfa_required,version,wiclax_ports,
              vision_live_enabled,vision_live_whip_base,vision_live_rtsp_base,vision_live_path_prefix
         FROM app.platform_settings WHERE singleton`,
    )
  ).rows[0] as {
    logo_data_url: string | null;
    mfa_required: boolean;
    version: number;
    wiclax_ports: number[] | null;
    vision_live_enabled: boolean;
    vision_live_whip_base: string;
    vision_live_rtsp_base: string;
    vision_live_path_prefix: string;
  };
  const ports = [
    ...new Set((row.wiclax_ports ?? []).filter((p) => Number.isInteger(p) && p >= 1024 && p <= 65535)),
  ].sort((a, b) => a - b);
  const auto = visionLiveAutoDefaults();
  const enabled = Boolean(row.vision_live_enabled);
  const resolved = resolveVisionLiveBases({
    whip_base: String(row.vision_live_whip_base ?? ""),
    rtsp_base: String(row.vision_live_rtsp_base ?? ""),
    path_prefix: String(row.vision_live_path_prefix ?? "tg"),
  });
  return {
    logo_data_url: row.logo_data_url,
    mfa_required: row.mfa_required,
    version: row.version,
    wiclax_ports: ports,
    wiclax_ports_text: formatWiclaxPortPool(ports),
    vision_live_enabled: enabled,
    vision_live_whip_base: enabled
      ? resolved.whip_base
      : cleanUrl(String(row.vision_live_whip_base ?? ""), "http"),
    vision_live_rtsp_base: enabled
      ? resolved.rtsp_base
      : cleanUrl(String(row.vision_live_rtsp_base ?? ""), "rtsp"),
    vision_live_path_prefix: enabled
      ? resolved.path_prefix
      : cleanPrefix(String(row.vision_live_path_prefix ?? "tg")),
    vision_live_defaults: auto,
  };
}

/** Leitura para a API de campo (role app) — módulo Visão live. */
export async function visionLiveModule(c: pg.PoolClient) {
  const row = (
    await c.query(
      `SELECT vision_live_enabled, vision_live_whip_base, vision_live_rtsp_base, vision_live_path_prefix
         FROM app.platform_settings WHERE singleton`,
    )
  ).rows[0] as
    | {
        vision_live_enabled: boolean;
        vision_live_whip_base: string;
        vision_live_rtsp_base: string;
        vision_live_path_prefix: string;
      }
    | undefined;
  if (!row) {
    return {
      enabled: false,
      whip_base: "",
      rtsp_base: "",
      path_prefix: "tg",
    };
  }
  const enabled = Boolean(row.vision_live_enabled);
  if (!enabled) {
    return {
      enabled: false,
      whip_base: "",
      rtsp_base: "",
      path_prefix: cleanPrefix(String(row.vision_live_path_prefix ?? "tg")),
    };
  }
  const resolved = resolveVisionLiveBases({
    whip_base: String(row.vision_live_whip_base ?? ""),
    rtsp_base: String(row.vision_live_rtsp_base ?? ""),
    path_prefix: String(row.vision_live_path_prefix ?? "tg"),
  });
  return {
    enabled: true,
    whip_base: resolved.whip_base,
    rtsp_base: resolved.rtsp_base,
    path_prefix: resolved.path_prefix,
  };
}
const logo = z
  .string()
  .max(350000)
  .refine((value) => {
    const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if (!match?.[2]) return false;
    const data = Buffer.from(match[2], "base64");
    if (data.length > 256 * 1024 || data.toString("base64") !== match[2]) return false;
    return match[1] === "png"
      ? data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
      : data[0] === 255 && data[1] === 216 && data[2] === 255;
  }, "Envie um logo PNG ou JPEG de até 256 KB.");

const portsInput = z
  .union([z.string().max(4000), z.array(z.number().int().min(1024).max(65535)).max(500)])
  .transform((value, ctx) => {
    const ports =
      typeof value === "string"
        ? parseWiclaxPortPool(value)
        : [...new Set(value)].sort((a, b) => a - b);
    if (ports.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Informe ao menos uma porta Wiclax (ex.: 3097-3116).",
      });
      return z.NEVER;
    }
    if (ports.length > 500) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "No máximo 500 portas no pool." });
      return z.NEVER;
    }
    return ports;
  });

export function registerPlatformSettings(
  app: FastifyInstance,
  o: PlatformOptions,
  guard: PlatformGuard,
) {
  app.get("/api/v1/platform/branding", async () =>
    transaction(o.pool, async (c) => ({
      logo_data_url: (await platformSettings(c)).logo_data_url,
    })),
  );
  app.get("/api/v1/platform/settings", async (req) =>
    transaction(o.pool, async (c) => {
      await guard(req, c);
      const settings = await platformSettings(c);
      const pool = await wiclaxPoolSnapshot(o.pool, { restore: false });
      return { ...settings, wiclax_pool: pool };
    }),
  );
  app.post("/api/v1/platform/settings/wiclax-clear-blocked", async (req) => {
    await transaction(o.pool, async (c) => {
      await guard(req, c, true);
    });
    const pool = await clearWiclaxBlockedPorts(o.pool);
    return { wiclax_pool: pool };
  });
  app.post("/api/v1/platform/settings", { bodyLimit: 360000 }, async (req) => {
    const input = z
      .object({
        logo_data_url: logo.nullable(),
        mfa_required: z.boolean(),
        wiclax_ports: portsInput,
        vision_live_enabled: z.boolean().default(false),
        vision_live_whip_base: z.string().max(300).default(""),
        vision_live_rtsp_base: z.string().max(300).default(""),
        vision_live_path_prefix: z.string().max(32).default("tg"),
        version: z.number().int().nonnegative(),
      })
      .strict()
      .parse(req.body);
    if (input.vision_live_whip_base.trim() && !cleanUrl(input.vision_live_whip_base, "http")) {
      throw failure("VALIDATION_ERROR", "Base WHIP inválida (use http:// ou https://).");
    }
    if (input.vision_live_rtsp_base.trim() && !cleanUrl(input.vision_live_rtsp_base, "rtsp")) {
      throw failure("VALIDATION_ERROR", "Base RTSP inválida (use rtsp:// ou rtsps://).");
    }
    const resolved = input.vision_live_enabled
      ? resolveVisionLiveBases({
          whip_base: input.vision_live_whip_base,
          rtsp_base: input.vision_live_rtsp_base,
          path_prefix: input.vision_live_path_prefix,
        })
      : {
          whip_base: cleanUrl(input.vision_live_whip_base, "http"),
          rtsp_base: cleanUrl(input.vision_live_rtsp_base, "rtsp"),
          path_prefix: cleanPrefix(input.vision_live_path_prefix),
        };
    const whipBase = resolved.whip_base;
    const rtspBase = resolved.rtsp_base;
    const pathPrefix = resolved.path_prefix;
    const saved = await transaction(o.pool, async (c) => {
      const s = await guard(req, c, true);
      const old = (await c.query("SELECT * FROM app.platform_settings WHERE singleton FOR UPDATE"))
        .rows[0];
      if (old.version !== input.version)
        throw failure(
          "VERSION_CONFLICT",
          "As configurações foram alteradas. Recarregue a página antes de salvar.",
        );
      await c.query(
        `UPDATE app.platform_settings SET
           logo_data_url=$1,mfa_required=$2,wiclax_ports=$3,
           vision_live_enabled=$4,vision_live_whip_base=$5,vision_live_rtsp_base=$6,
           vision_live_path_prefix=$7,version=version+1
         WHERE singleton`,
        [
          input.logo_data_url,
          input.mfa_required,
          input.wiclax_ports,
          input.vision_live_enabled,
          whipBase,
          rtspBase,
          pathPrefix,
        ],
      );
      await managementAudit(
        c,
        s.u.user_id,
        null,
        "platform.settings.updated",
        s.u.user_id,
        req.id,
        {
          mfa_required: input.mfa_required,
          previous_mfa_required: old.mfa_required,
          logo_changed: old.logo_data_url !== input.logo_data_url,
          wiclax_ports_count: input.wiclax_ports.length,
          vision_live_enabled: input.vision_live_enabled,
          previous_vision_live_enabled: Boolean(old.vision_live_enabled),
        },
      );
      return {
        settings: await platformSettings(c),
        requires_login: input.mfa_required && s.mfa_authenticated === false,
      };
    });
    // Snapshot depois do COMMIT para refletir o pool gravado (outra conexão).
    return {
      ...saved.settings,
      wiclax_pool: await wiclaxPoolSnapshot(o.pool, { restore: false }),
      requires_login: saved.requires_login,
    };
  });
}
