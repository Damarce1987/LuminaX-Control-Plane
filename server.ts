import "dotenv/config";
import express from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createServer as createHttpServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { GoogleGenAI, LiveServerMessage, Modality } from "@google/genai";
import {
  ZKP_GROUP_ID,
  buildMerkleTree,
  canonicalJsonStringify,
  computeAttributeCommitment,
  hashMerkleLeaf,
  isSha256Hex,
  verifyMerkleProof,
  verifySchnorrProof,
  type MerkleStep,
} from "./src/utils/zkpMath.ts";

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";

const USER_AGENT_HEADER = { "User-Agent": "aistudio-build" };

const ALLOWED_LANG_CODES = new Set([
  "es",
  "en",
  "pt",
  "fr",
  "de",
  "it",
  "zh",
  "ja",
  "ko",
]);

const ALLOWED_VOICES = new Set(["Kore", "Puck", "Charon", "Fenrir", "Zephyr"]);

const ANTI_HALLUCINATION_DIRECTIVE =
  " REGLA ESTRICTA ANTI-ALUCINACIÓN (LuminaX Orden Interno): No inventes bajo ninguna circunstancia NIT, números de resolución, radicados, fechas de aprobación, direcciones de contratos en Solana, códigos DANE, coordenadas geográficas ni nombres de funcionarios. Si un dato no fue provisto explícitamente o no proviene de una fuente oficial verificada en tiempo real, responde exactamente 'Pendiente de soporte oficial' o 'No verificado'.";

function getApiKey(): string | undefined {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key && key.length > 0 ? key : undefined;
}

// Dedicated module-scope v1beta clients per capability (SDK 3.x defaults to v1).
function createBetaClient(timeoutMs?: number): GoogleGenAI | null {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      ...(timeoutMs ? { timeout: timeoutMs } : {}),
      headers: USER_AGENT_HEADER,
    },
  });
}

let cachedLiveAi: GoogleGenAI | null = null;
let cachedLiveKey: string | undefined;
function getLiveAi(): GoogleGenAI | null {
  const key = getApiKey();
  if (!key) return null;
  if (!cachedLiveAi || cachedLiveKey !== key) {
    cachedLiveKey = key;
    cachedLiveAi = createBetaClient();
  }
  return cachedLiveAi;
}

let cachedDecisionsAi: GoogleGenAI | null = null;
let cachedDecisionsKey: string | undefined;
function getDecisionsAi(): GoogleGenAI | null {
  const key = getApiKey();
  if (!key) return null;
  if (!cachedDecisionsAi || cachedDecisionsKey !== key) {
    cachedDecisionsKey = key;
    cachedDecisionsAi = createBetaClient();
  }
  return cachedDecisionsAi;
}

let cachedImageBetaAi: GoogleGenAI | null = null;
let cachedImageKey: string | undefined;
function getImageBetaAi(): GoogleGenAI | null {
  const key = getApiKey();
  if (!key) return null;
  if (!cachedImageBetaAi || cachedImageKey !== key) {
    cachedImageKey = key;
    cachedImageBetaAi = createBetaClient(300_000);
  }
  return cachedImageBetaAi;
}

let cachedStandardAi: GoogleGenAI | null = null;
let cachedStandardKey: string | undefined;
function getStandardAi(): GoogleGenAI | null {
  const key = getApiKey();
  if (!key) return null;
  if (!cachedStandardAi || cachedStandardKey !== key) {
    cachedStandardKey = key;
    cachedStandardAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: USER_AGENT_HEADER },
    });
  }
  return cachedStandardAi;
}

function formatUpstreamError(err: unknown, context: string): { status: number; message: string; code: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const statusMatch =
    typeof err === "object" && err !== null && "status" in err && typeof (err as { status?: unknown }).status === "number"
      ? (err as { status: number }).status
      : undefined;

  if (statusMatch === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(raw)) {
    return {
      status: 429,
      code: "RESOURCE_EXHAUSTED",
      message: `${context}: Se alcanzó el límite de cuota o este modelo requiere una clave con facturación habilitada en Settings > Secrets.`,
    };
  }
  if (statusMatch === 403 || /PERMISSION_DENIED|billing|paid/i.test(raw)) {
    return {
      status: 403,
      code: "PERMISSION_DENIED",
      message: `${context}: Acceso denegado. Verifica que la clave en Settings > Secrets tenga permisos y facturación habilitada.`,
    };
  }
  if (statusMatch === 401 || /API_KEY_INVALID|invalid api key/i.test(raw)) {
    return {
      status: 400,
      code: "API_KEY_INVALID",
      message: `${context}: Clave de API inválida. Revisa la configuración en Settings > Secrets.`,
    };
  }
  if (statusMatch === 404 || /NOT_FOUND/i.test(raw)) {
    return {
      status: 404,
      code: "NOT_FOUND",
      message: `${context}: Modelo o endpoint no encontrado (${raw.slice(0, 180)}).`,
    };
  }
  return {
    status: statusMatch && statusMatch >= 400 && statusMatch < 600 ? statusMatch : 500,
    code: "UPSTREAM_ERROR",
    message: `${context}: ${raw.slice(0, 260)}`,
  };
}

interface DecisionEvaluationBody {
  preset?: string;
  input?: string;
  recordType?: string;
  sourceTier?: string;
  environment?: string;
}

const VALID_PRESETS = new Set(["anm_compliance", "url_contract_audit", "repo_recovery", "rwa_readiness"]);

type DecisionQuestion =
  | { type: "noul"; instructions: string; criteria: { true_description: string; false_description: string } }
  | { type: "choice"; instructions: string; criteria: Record<string, string> }
  | { type: "score"; instructions: string; criteria: string[] };

function buildQuestionsForPreset(preset: string): Record<string, DecisionQuestion> {
  switch (preset) {
    case "anm_compliance":
      return {
        has_authoritative_evidence: {
          type: "noul" as const,
          instructions:
            "Does the submitted text reference concrete official filing evidence, regulatory ID, or verifiable agency documentation (such as ANM resolution, concession code, or official deed) rather than vague claims?",
          criteria: {
            true_description: "Contains specific traceable filing numbers, official dates, or formal regulatory documentation references.",
            false_description: "Only contains informal statements, missing references, or placeholders.",
          },
        },
        risk_routing: {
          type: "choice" as const,
          instructions: "Which team should review this mining/ANM submission next?",
          criteria: {
            legal_compliance: "Incomplete or sensitive regulatory filing requiring legal and ANM counsel verification.",
            technical_geology: "Geological, mineralogical, or concession mapping data ready for engineering review.",
            ready_for_archive: "Complete, verified, and consistently documented package ready for canonical archive.",
            other: "Unclear or outside mining compliance scope.",
          },
        },
        readiness_level: {
          type: "score" as const,
          instructions: "Rate the documentation readiness of this ANM submission on an ordered rubric.",
          criteria: [
            "Informal draft: lacks verifiable identifiers, scope, or dates.",
            "Partial dossier: mentions context or milestones but misses formal source proof.",
            "Structured package: includes identifiers and status but needs independent cross-verification.",
            "Audit-ready record: complete, traceable, separated from third-party mirrors, and ready for publication.",
          ],
        },
      };
    case "rwa_readiness":
      return {
        custody_and_audit_present: {
          type: "noul" as const,
          instructions:
            "Does the submitted text explicitly address custody, independent provenance verification, and separation between mainnet and devnet/test fixtures for RWA assets?",
          criteria: {
            true_description: "Explicitly documents custody, audit controls, provenance verification, and environment isolation.",
            false_description: "Omits custody, provenance, auditability, or mixes environments without isolation.",
          },
        },
        listing_gate: {
          type: "choice" as const,
          instructions: "Which publication gate best matches this RWA / Solana asset record?",
          criteria: {
            block_unverified: "Contains unverified contract addresses, hard-coded mirrors, or missing custody proof.",
            staging_review: "Partially verified metadata; suitable only for internal staging or devnet inspection.",
            external_audit: "Strong structure ready for independent third-party custody/contract audit.",
            other: "Outside RWA or Solana token lifecycle scope.",
          },
        },
        maturity_score: {
          type: "score" as const,
          instructions: "Score the RWA institutional readiness of this entry from lowest to highest.",
          criteria: [
            "Unverified: relies on third-party mirrors or unconfirmed claims.",
            "Exploratory: lists platform names without authoritative contract or custody proof.",
            "Controlled staging: separates devnet/mainnet and documents owners, pending audit sign-off.",
            "Production-grade: verified contract metadata, custody proof, compliance notes, and audit trail.",
          ],
        },
      };
    case "repo_recovery":
      return {
        reproducible_entrypoint: {
          type: "noul" as const,
          instructions:
            "Does the repository description identify clear build, runtime, and deployment entry points without duplicate or abandoned package structures?",
          criteria: {
            true_description: "Specifies clear owner, build/runtime commands, deployment target, and active status.",
            false_description: "Vague, abandoned, duplicated, or missing entry-point details.",
          },
        },
        recovery_action: {
          type: "choice" as const,
          instructions: "What recovery action should be assigned to this repository?",
          criteria: {
            archive_remove: "Abandoned, empty, or duplicate package that should be archived or deleted.",
            document_first: "Active code needing canonical ownership, sync rules, and entry-point docs.",
            add_checks: "Documented repo ready for automated CI checks and reproducible build validation.",
            other: "Cannot determine without inspecting the repository tree.",
          },
        },
        stability_score: {
          type: "score" as const,
          instructions: "Rate the operational recovery maturity of this repository.",
          criteria: [
            "At risk: abandoned, duplicated, or undocumented structure.",
            "Inventoried: basic identity recorded but missing runtime/build/CI verification.",
            "Stabilized: clear entry points, owner, and reproducible build steps defined.",
            "Hardened: automated checks, env-aware config, audit logs, and staging validation active.",
          ],
        },
      };
    default:
      return {
        is_authoritative_source: {
          type: "noul" as const,
          instructions:
            "Should this URL, contract, or service entry be treated as an authoritative primary source rather than an unverified link or third-party mirror?",
          criteria: {
            true_description: "Directly owned, verified, environment-scoped, and free of hard-coded secrets or third-party mirror reliance.",
            false_description: "Third-party mirror, unverified claim, test fixture, placeholder, or contains leaked credentials.",
          },
        },
        classification: {
          type: "choice" as const,
          instructions: "How should this record be classified inside the LuminaX Control Plane?",
          criteria: {
            authoritative: "Verified canonical contract, primary domain, or internal repository.",
            external_mirror: "Third-party directory, aggregator, or mirror (e.g., CoinGecko, CMC, GitBook).",
            unverified_blocked: "Missing confirmation, suspicious format, or unsafe default that must be blocked.",
            other: "General documentation or uncategorized reference.",
          },
        },
        trust_score: {
          type: "score" as const,
          instructions: "Score the verification confidence and hygiene of this URL/contract record.",
          criteria: [
            "Unsafe / leaked: contains credentials, unverified defaults, or high risk.",
            "Unverified: lacks independent provenance or environment separation.",
            "Mirror / partial: valid reference but external/third-party or pending owner sign-off.",
            "Canonical: verified, environment-aware, audited, and approved for platform defaults.",
          ],
        },
      };
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  // Health & key availability metadata (never exposes key value)
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(getApiKey()),
      capabilities: {
        decisionsApi: "gemini-decision-2",
        anmReportGenerator: "gemini-helium",
        liveTranslate: "gemini-4-live-translate",
        layeredSvg: "gemini-nano-banana-3",
        interactiveWorld: "models/genie-4",
      },
    });
  });

  // 0. Automated ANM Report Generator + Legal/Regulatory Validation
  app.post("/api/anm/report", async (req, res) => {
    const standardAi = getStandardAi();
    const decisionsAi = getDecisionsAi();
    if (!standardAi || !decisionsAi) {
      res.status(503).json({
        code: "MISSING_API_KEY",
        message: "No hay una clave GEMINI_API_KEY configurada en el servidor (Settings > Secrets).",
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const cleanStr = (val: unknown, max: number) =>
      typeof val === "string" ? val.trim().slice(0, max) : "";

    const tituloMinero = cleanStr(body.tituloMinero, 120);
    const operador = cleanStr(body.operador, 160);
    const departamento = cleanStr(body.departamento, 100);
    const municipio = cleanStr(body.municipio, 100);
    const mineral = cleanStr(body.mineral, 100);
    const etapa = cleanStr(body.etapa, 80);
    const areaHectareas = cleanStr(body.areaHectareas, 40);
    const coordenadas = cleanStr(body.coordenadas, 160);
    const reportType = cleanStr(body.reportType, 120) || "Diagnóstico de estado legal y normativo";
    const resumenTecnico = cleanStr(body.resumenTecnico, 6000);
    const observacionesAdicionales = cleanStr(body.observacionesAdicionales, 2000);
    const soportes = Array.isArray(body.soportes)
      ? body.soportes
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim().slice(0, 140))
          .slice(0, 20)
      : [];
    const faltantes = Array.isArray(body.faltantes)
      ? body.faltantes
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim().slice(0, 140))
          .slice(0, 20)
      : [];

    if (!operador || !resumenTecnico) {
      res.status(400).json({
        code: "INVALID_INPUT",
        message: "Ingresa al menos el titular/operador y el resumen técnico del expediente.",
      });
      return;
    }

    const dossierPayload = {
      tipo_reporte: reportType,
      titulo_o_radicado: tituloMinero || "No registrado (pendiente de verificación en RMN / AnnA Minería)",
      titular_operador: operador,
      ubicacion: [municipio, departamento].filter(Boolean).join(", ") || "No especificada",
      mineral_principal: mineral || "No especificado",
      etapa_contractual: etapa || "Exploración",
      area_hectareas: areaHectareas || "No especificada",
      coordenadas_o_datum: coordenadas || "No registradas (verificar sistema MAGNA-SIRGAS / Origen Nacional)",
      soportes_declarados_disponibles: soportes,
      soportes_pendientes_o_faltantes: faltantes,
      resumen_tecnico: resumenTecnico,
      observaciones_adicionales: observacionesAdicionales,
    };

    const reportSchema = {
      type: "object",
      properties: {
        titulo: { type: "string" },
        estadoLegalGlobal: {
          type: "string",
          enum: ["En regla", "Con observaciones", "Requiere subsanación", "Pendiente de soporte oficial"],
        },
        resumenEjecutivo: { type: "string" },
        secciones: {
          type: "array",
          items: {
            type: "object",
            properties: {
              encabezado: { type: "string" },
              contenido: { type: "string" },
            },
            required: ["encabezado", "contenido"],
          },
        },
        matrizNormativa: {
          type: "array",
          items: {
            type: "object",
            properties: {
              norma: { type: "string" },
              requisito: { type: "string" },
              estado: {
                type: "string",
                enum: ["Cumple", "Parcial", "Pendiente", "No verificado"],
              },
              observacion: { type: "string" },
            },
            required: ["norma", "requisito", "estado", "observacion"],
          },
        },
        riesgosYAlertas: {
          type: "array",
          items: {
            type: "object",
            properties: {
              riesgo: { type: "string" },
              impacto: { type: "string", enum: ["Alto", "Medio", "Bajo"] },
              accionRecomendada: { type: "string" },
            },
            required: ["riesgo", "impacto", "accionRecomendada"],
          },
        },
        planSubsanacion: {
          type: "array",
          items: {
            type: "object",
            properties: {
              paso: { type: "string" },
              responsable: { type: "string" },
              plazoSugerido: { type: "string" },
              evidenciaRequerida: { type: "string" },
            },
            required: ["paso", "responsable", "plazoSugerido", "evidenciaRequerida"],
          },
        },
        clausulaVerificacion: { type: "string" },
      },
      required: [
        "titulo",
        "estadoLegalGlobal",
        "resumenEjecutivo",
        "secciones",
        "matrizNormativa",
        "riesgosYAlertas",
        "planSubsanacion",
        "clausulaVerificacion",
      ],
    };

    try {
      const [reportInteraction, decisionResult] = await Promise.all([
        standardAi.interactions.create({
          model: "gemini-helium",
          store: false,
          system_instruction:
            "Eres un especialista sénior en derecho minero colombiano y cumplimiento técnico ante la Agencia Nacional de Minería (ANM). Redacta reportes formales, rigurosos y realistas en español con base exclusivamente en los datos entregados. Aplica referencias normativas pertinentes de Colombia (Ley 685 de 2001 / Código de Minas, Registro Minero Nacional / AnnA Minería, Programa de Trabajos y Obras - PTO, Formato Básico Minero - FBM, Licencia Ambiental / Plan de Manejo Ambiental, póliza minero-ambiental, canon superficiario, regalías, sistema de coordenadas MAGNA-SIRGAS Origen Nacional y controles de trazabilidad/custodia si involucra activos RWA). Nunca inventes números de resolución, radicados ni certificados inexistentes: si falta un soporte o radicado oficial, márcalo explícitamente como 'Pendiente' o 'No verificado'. Mantén un tono institucional claro." +
            ANTI_HALLUCINATION_DIRECTIVE,
          input: `Genera el reporte estructurado para la ANM y su matriz de validación legal/normativa con base en este expediente:\n${JSON.stringify(dossierPayload, null, 2)}`,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: reportSchema,
          },
        }),
        decisionsAi.decisions.create({
          model: "gemini-decision-2",
          input: [
            { type: "text", text: JSON.stringify(dossierPayload) + "\n" },
            {
              type: "text",
              text: "Evalúa el rigor jurídico, normativo y documental de este expediente minero para la Agencia Nacional de Minería (ANM) en Colombia.",
            },
          ],
          questions: {
            evidencia_oficial_trazable: {
              type: "noul",
              instructions:
                "Does this dossier contain concrete traceable official mining identifiers (such as an active title/contract code in RMN, official coordinates, and formal environmental/PTO documentation declared available)?",
              criteria: {
                true_description:
                  "Includes specific title or filing ID, location/coordinates, and key mandatory legal/technical documents declared available.",
                false_description:
                  "Missing title/filing ID, missing critical regulatory supports, or relies only on informal statements.",
              },
            },
            riesgo_juridico_anm: {
              type: "choice",
              instructions: "What is the primary legal/regulatory risk tier of this ANM dossier?",
              criteria: {
                bajo_listo_radicar:
                  "Key legal, environmental, financial, and technical supports are complete and traceable.",
                medio_requiere_soportes:
                  "Core information is present, but specific mandatory documents or verifications remain pending.",
                alto_bloqueo_legal:
                  "Critical legal prerequisites (title code, environmental permit, policy, or PTO) are missing or unverified.",
                otro: "Insufficient context or outside ANM mining compliance scope.",
              },
            },
            madurez_normativa: {
              type: "score",
              instructions: "Rate the legal and regulatory readiness of this mining dossier from lowest to highest.",
              criteria: [
                "Draft only: lacks title code, coordinates, and most mandatory ANM supports.",
                "Initial dossier: basic technical narrative present, missing multiple core legal obligations.",
                "Substantially complete: structured dossier with most supports declared, pending final verification or signatures.",
                "Filing-ready: traceable title ID, coordinates, PTO/environmental/financial obligations declared complete, ready for professional sign-off.",
              ],
            },
          },
        }),
      ]);

      const rawJson = reportInteraction.output_text?.trim();
      if (!rawJson) {
        res.status(502).json({
          code: "EMPTY_REPORT",
          message: "El modelo no devolvió contenido estructurado para el reporte ANM.",
        });
        return;
      }

      let parsedReport: unknown;
      try {
        parsedReport = JSON.parse(rawJson);
      } catch {
        res.status(502).json({
          code: "INVALID_JSON",
          message: "No fue posible interpretar la estructura JSON del reporte generado.",
        });
        return;
      }

      res.json({
        generatedAt: new Date().toISOString(),
        reportModel: "gemini-helium",
        validationModel: "gemini-decision-2",
        report: parsedReport,
        validacionCalibrada: decisionResult.answers ?? null,
        usage: decisionResult.usage ?? null,
      });
    } catch (err) {
      const mapped = formatUpstreamError(err, "Generador de Reportes ANM");
      res.status(mapped.status).json({ code: mapped.code, message: mapped.message });
    }
  });

  // 0b. Automated ANM Official Registry Verification (Google Search Grounding + Decision 2)
  app.post("/api/anm/verify-license", async (req, res) => {
    const standardAi = getStandardAi();
    const decisionsAi = getDecisionsAi();
    if (!standardAi || !decisionsAi) {
      res.status(503).json({
        code: "MISSING_API_KEY",
        message: "No hay una clave GEMINI_API_KEY configurada en el servidor (Settings > Secrets).",
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const cleanStr = (val: unknown, max: number) =>
      typeof val === "string" ? val.trim().slice(0, max) : "";

    const tituloMinero = cleanStr(body.tituloMinero, 120);
    const operador = cleanStr(body.operador, 160);
    const departamento = cleanStr(body.departamento, 100);
    const municipio = cleanStr(body.municipio, 100);
    const mineral = cleanStr(body.mineral, 100);

    if (!tituloMinero && !operador) {
      res.status(400).json({
        code: "INVALID_INPUT",
        message: "Ingresa el código de título minero / radicado o el titular/operador para consultar registros oficiales de la ANM.",
      });
      return;
    }

    const searchQueryParts = [
      tituloMinero ? `Título minero o expediente: ${tituloMinero}` : "",
      operador ? `Titular / Operador: ${operador}` : "",
      [municipio, departamento].filter(Boolean).length > 0
        ? `Ubicación: ${[municipio, departamento].filter(Boolean).join(", ")}, Colombia`
        : "Colombia",
      mineral ? `Mineral: ${mineral}` : "",
    ].filter(Boolean);
    const querySummary = searchQueryParts.join(" · ");

    const isOfficialGovDomain = (urlStr: string): { domain: string; isOfficial: boolean } => {
      try {
        const parsed = new URL(urlStr);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          return { domain: "", isOfficial: false };
        }
        const host = parsed.hostname.toLowerCase();
        const isOfficial =
          host === "anm.gov.co" ||
          host.endsWith(".anm.gov.co") ||
          host === "datos.gov.co" ||
          host.endsWith(".datos.gov.co") ||
          host === "minenergia.gov.co" ||
          host.endsWith(".minenergia.gov.co") ||
          host === "gov.co" ||
          host.endsWith(".gov.co");
        return { domain: host, isOfficial };
      } catch {
        return { domain: "", isOfficial: false };
      }
    };

    try {
      const searchInteraction = await standardAi.interactions.create({
        model: "gemini-helium",
        store: false,
        tools: [{ type: "google_search" }],
        system_instruction:
          "Eres un verificador técnico de cumplimiento minero para Colombia. Consulta fuentes públicas oficiales de la Agencia Nacional de Minería (anm.gov.co, annamineria.anm.gov.co, datos.gov.co, minenergia.gov.co y otros portales .gov.co). Informa únicamente lo que esté respaldado explícitamente por resultados de búsqueda verificables. Si no aparece registro público exacto del título minero o titular, dilo claramente sin inventar estados, fechas, resoluciones ni códigos. Distingue con precisión entre fuentes oficiales del Estado colombiano (.gov.co / ANM) y referencias externas o medios de terceros. Responde en español conciso y estructurado." +
          ANTI_HALLUCINATION_DIRECTIVE,
        input: `Verifica el estado legal y administrativo público en registros oficiales de la Agencia Nacional de Minería (ANM) de Colombia para:\n${searchQueryParts.join("\n")}\n\nIndica:\n1. Si se encontró coincidencia directa del título minero o titular en portales oficiales (anm.gov.co, AnnA Minería, datos.gov.co o .gov.co).\n2. Estado reportado (vigente, en trámite, suspendido, caducado, con requerimiento o no encontrado en fuentes públicas).\n3. Observaciones relevantes sobre licencias, sanciones, autos o trámites públicos.\n4. Qué verificación presencial o en AnnA Minería sigue siendo obligatoria.`,
      });

      const findingsSummary = searchInteraction.output_text?.trim() ?? "";

      const sourcesMap = new Map<
        string,
        { url: string; title: string; domain: string; isOfficialGov: boolean }
      >();

      for (const step of searchInteraction.steps ?? []) {
        if (step.type === "model_output") {
          for (const block of step.content ?? []) {
            if (block.type === "text") {
              for (const ann of block.annotations ?? []) {
                if (ann.type === "url_citation" && ann.url && !sourcesMap.has(ann.url)) {
                  const { domain, isOfficial } = isOfficialGovDomain(ann.url);
                  if (domain) {
                    sourcesMap.set(ann.url, {
                      url: ann.url,
                      title: ann.title || domain,
                      domain,
                      isOfficialGov: isOfficial,
                    });
                  }
                }
              }
            }
          }
        }
      }

      const sources = Array.from(sourcesMap.values()).sort(
        (a, b) => Number(b.isOfficialGov) - Number(a.isOfficialGov),
      );
      const officialSourcesCount = sources.filter((s) => s.isOfficialGov).length;

      const decisionInput = {
        consulta: { tituloMinero, operador, departamento, municipio, mineral },
        resumen_busqueda_publica: findingsSummary.slice(0, 6000),
        fuentes_oficiales_gov_co_encontradas: officialSourcesCount,
        total_fuentes_citadas: sources.length,
        dominios_citados: sources.map((s) => s.domain).slice(0, 15),
      };

      const decisionResult = await decisionsAi.decisions.create({
        model: "gemini-decision-2",
        input: [
          { type: "text", text: JSON.stringify(decisionInput) + "\n" },
          {
            type: "text",
            text: "Evalúa si los hallazgos públicos respaldan una coincidencia verificable con los registros oficiales de la Agencia Nacional de Minería (ANM) de Colombia.",
          },
        ],
        questions: {
          coincidencia_oficial_anm: {
            type: "noul",
            instructions:
              "Do the search findings and cited .gov.co/ANM sources confirm a direct, verifiable match for the specified mining title code or operator in official Colombian mining records?",
            criteria: {
              true_description:
                "Explicitly matched the specific title ID or operator inside official ANM/.gov.co public records with traceable details.",
              false_description:
                "No direct match found, only generic portal pages, ambiguous results, or non-official third-party mentions.",
            },
          },
          estado_contraste_anm: {
            type: "choice",
            instructions: "Classify the official public verification outcome for this mining license.",
            criteria: {
              vigente_encontrado:
                "Direct match found in official public records indicating an active/valid title or license.",
              con_requerimiento_o_alerta:
                "Direct match found with notices, requirements, suspension, forfeiture, or legal alerts.",
              no_encontrado_en_fuentes_publicas:
                "No verifiable direct record of this exact license/title was found in public search results.",
              otro: "Results are ambiguous or insufficient to classify.",
            },
          },
          confianza_documental_publica: {
            type: "score",
            instructions: "Score the strength of public official evidence retrieved for this mining license.",
            criteria: [
              "No evidence: no direct mention found in public official ANM or .gov.co records.",
              "Weak reference: only generic ANM pages or third-party mentions without exact title match.",
              "Partial official match: referenced in an official .gov.co source, pending full status confirmation in AnnA Minería.",
              "Strong official match: exact title/operator record found on ANM/.gov.co with clear current legal status.",
            ],
          },
        },
      });

      res.json({
        checkedAt: new Date().toISOString(),
        querySummary,
        searchModel: "gemini-helium",
        validationModel: "gemini-decision-2",
        findingsSummary:
          findingsSummary ||
          "No se obtuvieron hallazgos públicos concluyentes para los parámetros indicados.",
        sources,
        officialSourcesCount,
        calibratedMatch: decisionResult.answers ?? null,
      });
    } catch (err) {
      const mapped = formatUpstreamError(err, "Validación de Registros Oficiales ANM");
      res.status(mapped.status).json({ code: mapped.code, message: mapped.message });
    }
  });

  // 0c. Live Official ANM Open-Data Statistics (www.datos.gov.co — zero simulation)
  app.get("/api/anm/official-stats", async (_req, res) => {
    const DATASETS = {
      rmnAnotaciones: {
        id: "si2v-pbq5",
        name: "ANM Títulos Mineros Anotaciones RMN (Estado jurídico Activo)",
      },
      rucomComercializadores: {
        id: "xjzv-xx6n",
        name: "ANM RUCOM Comercializadores/Consumidores Certificados",
      },
      rucomExplotadoresTitulo: {
        id: "42ha-fhvj",
        name: "ANM RUCOM Explotador Minero Autorizado - Título Minero",
      },
      rucomAre: {
        id: "f385-sqmw",
        name: "ANM RUCOM Explotador Minero Autorizado - Áreas de Reserva Especial",
      },
      rucomPlantas: {
        id: "74ct-m5y8",
        name: "ANM RUCOM Plantas De Beneficio Certificadas",
      },
    } as const;

    const fetchSocrata = async (datasetId: string, params: Record<string, string>) => {
      const url = new URL(`https://www.datos.gov.co/resource/${datasetId}.json`);
      for (const [k, v] of Object.entries(params)) {
        url.searchParams.set(k, v);
      }
      const resp = await fetch(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(12_000),
      });
      if (!resp.ok) {
        throw new Error(`datos.gov.co (${datasetId}) respondió HTTP ${resp.status}`);
      }
      return resp.json() as Promise<Array<Record<string, string>>>;
    };

    try {
      const [
        rmnCountRows,
        comercializadoresRows,
        explotadoresRows,
        areRows,
        plantasRows,
        modalitiesRows,
        deptRows,
      ] = await Promise.all([
        fetchSocrata(DATASETS.rmnAnotaciones.id, {
          $select: "count(*) as total",
        }),
        fetchSocrata(DATASETS.rucomComercializadores.id, {
          $select: "count(*) as total",
        }),
        fetchSocrata(DATASETS.rucomExplotadoresTitulo.id, {
          $select: "count(*) as total",
        }),
        fetchSocrata(DATASETS.rucomAre.id, {
          $select: "count(*) as total",
        }),
        fetchSocrata(DATASETS.rucomPlantas.id, {
          $select: "count(*) as total",
        }),
        fetchSocrata(DATASETS.rmnAnotaciones.id, {
          $select: "modalidad,count(*) as total",
          $group: "modalidad",
          $order: "total DESC",
          $limit: "7",
        }),
        fetchSocrata(DATASETS.rucomExplotadoresTitulo.id, {
          $select: "departamento,count(*) as total",
          $group: "departamento",
          $order: "total DESC",
          $limit: "8",
        }),
      ]);

      const toInt = (rows: Array<Record<string, string>>): number => {
        const parsed = Number.parseInt(rows?.[0]?.total ?? "0", 10);
        return Number.isFinite(parsed) ? parsed : 0;
      };

      const rmnTotal = toInt(rmnCountRows);
      const comercializadoresTotal = toInt(comercializadoresRows);
      const explotadoresTotal = toInt(explotadoresRows);
      const areTotal = toInt(areRows);
      const plantasTotal = toInt(plantasRows);

      const portalBase = "https://www.datos.gov.co/d/";
      const attribution = "Agencia Nacional de Minería - ANM, Bogotá D.C.";

      const verificationCategories = [
        {
          id: "rmn_activos",
          name: "Anotaciones RMN activas (Títulos)",
          value: rmnTotal,
          datasetId: DATASETS.rmnAnotaciones.id,
          datasetName: DATASETS.rmnAnotaciones.name,
          portalUrl: `${portalBase}${DATASETS.rmnAnotaciones.id}`,
        },
        {
          id: "rucom_comercializadores",
          name: "RUCOM Comercializadores certificados",
          value: comercializadoresTotal,
          datasetId: DATASETS.rucomComercializadores.id,
          datasetName: DATASETS.rucomComercializadores.name,
          portalUrl: `${portalBase}${DATASETS.rucomComercializadores.id}`,
        },
        {
          id: "rucom_explotadores",
          name: "RUCOM Explotadores con título",
          value: explotadoresTotal,
          datasetId: DATASETS.rucomExplotadoresTitulo.id,
          datasetName: DATASETS.rucomExplotadoresTitulo.name,
          portalUrl: `${portalBase}${DATASETS.rucomExplotadoresTitulo.id}`,
        },
        {
          id: "rucom_are",
          name: "RUCOM Áreas de Reserva Especial",
          value: areTotal,
          datasetId: DATASETS.rucomAre.id,
          datasetName: DATASETS.rucomAre.name,
          portalUrl: `${portalBase}${DATASETS.rucomAre.id}`,
        },
        {
          id: "rucom_plantas",
          name: "RUCOM Plantas certificadas",
          value: plantasTotal,
          datasetId: DATASETS.rucomPlantas.id,
          datasetName: DATASETS.rucomPlantas.name,
          portalUrl: `${portalBase}${DATASETS.rucomPlantas.id}`,
        },
      ].filter((item) => item.value > 0);

      const rmnModalities = modalitiesRows
        .map((row, idx) => ({
          id: `mod-${idx}`,
          name: (row.modalidad || "SIN ESPECIFICAR").trim(),
          value: Number.parseInt(row.total ?? "0", 10) || 0,
          datasetId: DATASETS.rmnAnotaciones.id,
          datasetName: DATASETS.rmnAnotaciones.name,
          portalUrl: `${portalBase}${DATASETS.rmnAnotaciones.id}`,
        }))
        .filter((item) => item.value > 0);

      const topDepartments = deptRows
        .map((row, idx) => ({
          id: `dept-${idx}`,
          name: (row.departamento || "SIN ESPECIFICAR").trim(),
          value: Number.parseInt(row.total ?? "0", 10) || 0,
          datasetId: DATASETS.rucomExplotadoresTitulo.id,
          datasetName: DATASETS.rucomExplotadoresTitulo.name,
          portalUrl: `${portalBase}${DATASETS.rucomExplotadoresTitulo.id}`,
        }))
        .filter((item) => item.value > 0);

      const sources = [
        {
          datasetId: DATASETS.rmnAnotaciones.id,
          name: DATASETS.rmnAnotaciones.name,
          attribution,
          portalUrl: `${portalBase}${DATASETS.rmnAnotaciones.id}`,
          recordCount: rmnTotal,
        },
        {
          datasetId: DATASETS.rucomComercializadores.id,
          name: DATASETS.rucomComercializadores.name,
          attribution,
          portalUrl: `${portalBase}${DATASETS.rucomComercializadores.id}`,
          recordCount: comercializadoresTotal,
        },
        {
          datasetId: DATASETS.rucomExplotadoresTitulo.id,
          name: DATASETS.rucomExplotadoresTitulo.name,
          attribution,
          portalUrl: `${portalBase}${DATASETS.rucomExplotadoresTitulo.id}`,
          recordCount: explotadoresTotal,
        },
        {
          datasetId: DATASETS.rucomAre.id,
          name: DATASETS.rucomAre.name,
          attribution,
          portalUrl: `${portalBase}${DATASETS.rucomAre.id}`,
          recordCount: areTotal,
        },
        {
          datasetId: DATASETS.rucomPlantas.id,
          name: DATASETS.rucomPlantas.name,
          attribution,
          portalUrl: `${portalBase}${DATASETS.rucomPlantas.id}`,
          recordCount: plantasTotal,
        },
      ];

      res.json({
        fetchedAt: new Date().toISOString(),
        entity: attribution,
        portalHost: "www.datos.gov.co",
        verificationCategories,
        rmnModalities,
        topDepartments,
        sources,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        code: "ANM_OFFICIAL_API_ERROR",
        message: `No fue posible obtener los registros reales desde www.datos.gov.co (ANM): ${message}`,
      });
    }
  });

  // 0d. LuminaX Minerales (Oracle) #1 — Live Official ANM Snapshot + SHA-256 Merkle Root
  const nodeSha256Hex = async (input: string): Promise<string> =>
    crypto.createHash("sha256").update(input, "utf8").digest("hex");

  app.get("/api/oracle/snapshot", async (_req, res) => {
    const DATASETS = [
      {
        id: "rmn_activos",
        datasetId: "si2v-pbq5",
        name: "ANM Títulos Mineros Anotaciones RMN (Activo)",
      },
      {
        id: "rucom_comercializadores",
        datasetId: "xjzv-xx6n",
        name: "ANM RUCOM Comercializadores/Consumidores Certificados",
      },
      {
        id: "rucom_explotadores",
        datasetId: "42ha-fhvj",
        name: "ANM RUCOM Explotador Minero Autorizado - Título Minero",
      },
      {
        id: "rucom_are",
        datasetId: "f385-sqmw",
        name: "ANM RUCOM Explotador Minero Autorizado - Áreas de Reserva Especial",
      },
      {
        id: "rucom_plantas",
        datasetId: "74ct-m5y8",
        name: "ANM RUCOM Plantas De Beneficio Certificadas",
      },
    ] as const;

    const entity = "Agencia Nacional de Minería - ANM, Bogotá D.C.";
    const portalBase = "https://www.datos.gov.co/d/";
    const fetchedAt = new Date().toISOString();

    const fetchCount = async (datasetId: string): Promise<number> => {
      const url = new URL(`https://www.datos.gov.co/resource/${datasetId}.json`);
      url.searchParams.set("$select", "count(*) as total");
      const resp = await fetch(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(12_000),
      });
      if (!resp.ok) {
        throw new Error(`datos.gov.co (${datasetId}) respondió HTTP ${resp.status}`);
      }
      const rows = (await resp.json()) as Array<Record<string, string>>;
      const parsed = Number.parseInt(rows?.[0]?.total ?? "0", 10);
      return Number.isFinite(parsed) ? parsed : 0;
    };

    try {
      const counts = await Promise.all(DATASETS.map((ds) => fetchCount(ds.datasetId)));

      const rawLeaves = DATASETS.map((ds, idx) => {
        const recordCount = counts[idx];
        const portalUrl = `${portalBase}${ds.datasetId}`;
        const canonicalPayload = canonicalJsonStringify({
          datasetId: ds.datasetId,
          entity,
          fetchedAt,
          id: ds.id,
          name: ds.name,
          portalUrl,
          recordCount,
        });
        return {
          id: ds.id,
          datasetId: ds.datasetId,
          name: ds.name,
          portalUrl,
          recordCount,
          canonicalPayload,
        };
      });

      const leafHashes = await Promise.all(
        rawLeaves.map((leaf) => hashMerkleLeaf(leaf.canonicalPayload, nodeSha256Hex)),
      );
      const { root: merkleRoot, proofs } = await buildMerkleTree(leafHashes, nodeSha256Hex);
      const totalOfficialRecords = rawLeaves.reduce((sum, l) => sum + l.recordCount, 0);
      const canonicalDigest = await nodeSha256Hex(
        canonicalJsonStringify({
          entity,
          fetchedAt,
          merkleRoot,
          oracleName: "LuminaX Minerales (Oracle) #1",
          totalOfficialRecords,
        }),
      );

      res.json({
        snapshotId: `lmx-orc1-${canonicalDigest.slice(0, 16)}`,
        oracleName: "LuminaX Minerales (Oracle) #1",
        environment: "staging-verificable",
        fetchedAt,
        entity,
        portalHost: "www.datos.gov.co",
        merkleAlgorithm: "SHA-256 (0x00 leaf / 0x01 node)",
        merkleRoot,
        canonicalDigest,
        totalOfficialRecords,
        leaves: rawLeaves.map((leaf, i) => ({
          ...leaf,
          leafHash: leafHashes[i],
          merkleProof: proofs[i],
        })),
        zkpGroupId: ZKP_GROUP_ID,
        mainnetContractActive: false,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        code: "ORACLE_ANM_SNAPSHOT_ERROR",
        message: `No fue posible construir el snapshot criptográfico desde www.datos.gov.co (ANM): ${message}`,
      });
    }
  });

  // 0e. LuminaX Minerales (Oracle) #1 — Independent ZKP Verifier (RFC 3526 Group 14 Schnorr)
  app.post("/api/oracle/verify-zkp", async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;

    // Actively enforce Zero-Knowledge boundary: refuse payloads that include private secrets
    const forbiddenSecretKeys = [
      "secret",
      "witness",
      "privateKey",
      "nonce",
      "rawSecret",
      "passphrase",
      "w",
      "r",
    ];
    for (const key of forbiddenSecretKeys) {
      if (Object.prototype.hasOwnProperty.call(body, key)) {
        res.status(400).json({
          code: "ZKP_BOUNDARY_VIOLATION",
          message:
            "Por seguridad, el verificador rechaza solicitudes que incluyan testigos privados, nonces o claves secretas. Envía únicamente la prueba pública (statementY, commitmentT, challengeC, responseZ, contextHash).",
        });
        return;
      }
    }

    const proof = {
      groupId: body.groupId as typeof ZKP_GROUP_ID,
      statementY: typeof body.statementY === "string" ? body.statementY.trim() : "",
      commitmentT: typeof body.commitmentT === "string" ? body.commitmentT.trim() : "",
      challengeC: typeof body.challengeC === "string" ? body.challengeC.trim() : "",
      responseZ: typeof body.responseZ === "string" ? body.responseZ.trim() : "",
      contextHash: typeof body.contextHash === "string" ? body.contextHash.trim() : "",
    };

    try {
      const { valid, checks } = await verifySchnorrProof(proof, nodeSha256Hex);
      let message = "Prueba ZKP válida: demuestra conocimiento del testigo secreto vinculado al contexto sin revelarlo.";
      if (!checks.formatValid) {
        message = "Formato hexadecimal o rangos inválidos para el grupo RFC 3526 Group 14.";
      } else if (!checks.subgroupValidY || !checks.subgroupValidT) {
        message = "Fallo de membresía en el subgrupo de orden primo q (y o t inválidos).";
      } else if (!checks.challengeMatched) {
        message = "El reto Fiat-Shamir no coincide: la prueba o el contexto (Merkle Root) fueron alterados.";
      } else if (!checks.equationMatched) {
        message = "La ecuación g^z ≡ t · y^c (mod p) no se cumple: prueba manipulada o inválida.";
      }

      res.json({
        valid,
        groupId: ZKP_GROUP_ID,
        checkedAt: new Date().toISOString(),
        checks,
        message,
      });
    } catch {
      res.status(400).json({
        code: "ZKP_VERIFY_ERROR",
        message: "No fue posible verificar la prueba criptográfica con los parámetros recibidos.",
      });
    }
  });

  // 0f. LuminaX Minerales (Oracle) #1 — Constant-Time Selective Disclosure Commitment Verifier
  app.post("/api/oracle/verify-commitment", async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fieldLabel = typeof body.fieldLabel === "string" ? body.fieldLabel.trim() : "";
    const attributeValue = typeof body.attributeValue === "string" ? body.attributeValue.trim() : "";
    const saltHex = typeof body.saltHex === "string" ? body.saltHex.trim().toLowerCase() : "";
    const expectedCommitment =
      typeof body.commitmentHex === "string" ? body.commitmentHex.trim().toLowerCase() : "";
    const merkleRootHex =
      typeof body.merkleRootHex === "string" ? body.merkleRootHex.trim().toLowerCase() : "";
    const merkleProof = Array.isArray(body.merkleProof) ? (body.merkleProof as MerkleStep[]) : null;

    if (
      !fieldLabel ||
      fieldLabel.length > 100 ||
      !attributeValue ||
      attributeValue.length > 512 ||
      !isSha256Hex(saltHex) ||
      !isSha256Hex(expectedCommitment)
    ) {
      res.status(400).json({
        code: "INVALID_COMMITMENT_INPUT",
        message:
          "Verifica que el campo (<=100), el valor (<=512), la sal hexadecimal (64 chars) y el compromiso SHA-256 (64 chars) sean válidos.",
      });
      return;
    }

    const computedCommitment = await computeAttributeCommitment(
      fieldLabel,
      attributeValue,
      saltHex,
      nodeSha256Hex,
    );

    const a = Buffer.from(computedCommitment, "hex");
    const b = Buffer.from(expectedCommitment, "hex");
    const commitmentMatched = a.length === b.length && crypto.timingSafeEqual(a, b);

    let merkleVerified: boolean | null = null;
    if (merkleRootHex && merkleProof) {
      if (isSha256Hex(merkleRootHex) && merkleProof.length <= 16) {
        merkleVerified = await verifyMerkleProof(
          computedCommitment,
          merkleProof,
          merkleRootHex,
          nodeSha256Hex,
        );
      } else {
        merkleVerified = false;
      }
    }

    const valid = commitmentMatched && (merkleVerified === null || merkleVerified);
    res.json({
      valid,
      checkedAt: new Date().toISOString(),
      computedCommitment,
      merkleVerified,
      message: valid
        ? "Compromiso SHA-256 verificado en tiempo constante: el atributo coincide sin alterar el registro público."
        : "El atributo o la sal no coinciden con el compromiso SHA-256 declarado.",
    });
  });

  // 0g. Geo-Visión ANM — Live department, municipality, DANE & mineral records from datos.gov.co
  app.get("/api/oracle/geo-anm", async (req, res) => {
    const datasetParam = req.query.dataset === "are" ? "are" : "titulos";
    const DATASETS_GEO = {
      titulos: {
        id: "42ha-fhvj",
        name: "ANM RUCOM Explotador Minero Autorizado - Título Minero",
        daneField: "codigo_dane",
      },
      are: {
        id: "f385-sqmw",
        name: "ANM RUCOM Explotador Minero Autorizado - Áreas de Reserva Especial",
        daneField: "codigo_dane_unificado",
      },
    } as const;

    const ds = DATASETS_GEO[datasetParam];
    const rawDept = typeof req.query.departamento === "string" ? req.query.departamento.trim().toUpperCase() : "";
    // Strict allowlist regex prevents SoQL injection
    const deptFilter = rawDept && /^[A-ZÑÁÉÍÓÚÜ ]{2,40}$/.test(rawDept) ? rawDept : "";
    const parsedLimit = Number.parseInt(String(req.query.limit ?? "25"), 10);
    const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 10), 60) : 25;

    const fetchGeoSocrata = async (params: Record<string, string>) => {
      const url = new URL(`https://www.datos.gov.co/resource/${ds.id}.json`);
      for (const [k, v] of Object.entries(params)) {
        url.searchParams.set(k, v);
      }
      const resp = await fetch(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(12_000),
      });
      if (!resp.ok) {
        throw new Error(`datos.gov.co (${ds.id}) respondió HTTP ${resp.status}`);
      }
      return resp.json() as Promise<Array<Record<string, string>>>;
    };

    try {
      const recordParams: Record<string, string> = {
        $limit: String(limit),
      };
      const mineralParams: Record<string, string> = {
        $select: "mineral,count(*) as total",
        $group: "mineral",
        $order: "total DESC",
        $limit: "8",
      };
      if (deptFilter) {
        recordParams.$where = `departamento = '${deptFilter}'`;
        mineralParams.$where = `departamento = '${deptFilter}'`;
      }

      const [deptRows, mineralRows, sampleRows] = await Promise.all([
        fetchGeoSocrata({
          $select: "departamento,count(*) as total",
          $group: "departamento",
          $order: "total DESC",
          $limit: "14",
        }),
        fetchGeoSocrata(mineralParams),
        fetchGeoSocrata(recordParams),
      ]);

      const portalUrl = `https://www.datos.gov.co/d/${ds.id}`;
      const departments = deptRows
        .map((r) => ({
          name: (r.departamento || "SIN ESPECIFICAR").trim(),
          count: Number.parseInt(r.total ?? "0", 10) || 0,
        }))
        .filter((d) => d.count > 0);

      const topMinerals = mineralRows
        .map((r) => ({
          name: (r.mineral || "SIN ESPECIFICAR").trim(),
          count: Number.parseInt(r.total ?? "0", 10) || 0,
        }))
        .filter((m) => m.count > 0);

      const records = sampleRows.map((r) => ({
        codigoExpediente: (r.codigo_expediente || "No reportado").trim(),
        titular: (r.nombre_persona || "No reportado").trim(),
        mineral: (r.mineral || "No reportado").trim(),
        municipio: (r.municipio || "No reportado").trim(),
        departamento: (r.departamento || "No reportado").trim(),
        codigoDane: (r[ds.daneField] || "No reportado").trim(),
        datasetId: ds.id,
        portalUrl,
      }));

      res.json({
        fetchedAt: new Date().toISOString(),
        datasetKey: datasetParam,
        datasetId: ds.id,
        datasetName: ds.name,
        entity: "Agencia Nacional de Minería - ANM, Bogotá D.C.",
        portalUrl,
        selectedDepartment: deptFilter,
        departments,
        topMinerals,
        records,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        code: "GEO_ANM_API_ERROR",
        message: `No fue posible obtener registros geográficos reales de la ANM en datos.gov.co: ${message}`,
      });
    }
  });

  // 0h. Unified Ecosystem Sync Status & Anti-Hallucination Model Manifest
  app.get("/api/ecosystem/sync-status", async (_req, res) => {
    const startMs = Date.now();
    const datasetIds = ["si2v-pbq5", "xjzv-xx6n", "42ha-fhvj", "f385-sqmw", "74ct-m5y8"];
    let anmOnline = false;
    let totalRecords = 0;
    let anmError: string | null = null;

    try {
      const counts = await Promise.all(
        datasetIds.map(async (id) => {
          const url = new URL(`https://www.datos.gov.co/resource/${id}.json`);
          url.searchParams.set("$select", "count(*) as total");
          const resp = await fetch(url.toString(), {
            method: "GET",
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(10_000),
          });
          if (!resp.ok) {
            throw new Error(`HTTP ${resp.status} en ${id}`);
          }
          const rows = (await resp.json()) as Array<Record<string, string>>;
          return Number.parseInt(rows?.[0]?.total ?? "0", 10) || 0;
        }),
      );
      anmOnline = true;
      totalRecords = counts.reduce((acc, n) => acc + n, 0);
    } catch (err) {
      anmError = err instanceof Error ? err.message : String(err);
    }

    const latencyMs = Date.now() - startMs;
    const syncedAt = new Date().toISOString();
    const models = [
      {
        id: "gemini-helium",
        endpoint: "POST /api/anm/report · POST /api/anm/verify-license",
        purpose: "Redacción normativa ANM y contraste con fuentes públicas .gov.co",
        apiVersion: "v1beta (Interactions API)",
        guardrail: "Directiva anti-alucinación + Google Search grounding",
        requiresPaidKey: false,
      },
      {
        id: "gemini-decision-2",
        endpoint: "POST /api/decisions/evaluate",
        purpose: "Evaluación probabilística calibrada (noul, choice, score)",
        apiVersion: "v1beta (Decisions API)",
        guardrail: "Respuestas acotadas por rúbrica explícita y probabilidades",
        requiresPaidKey: false,
      },
      {
        id: "gemini-4-live-translate",
        endpoint: "WS /live-translate",
        purpose: "Traducción de voz en tiempo real 16kHz/24kHz PCM",
        apiVersion: "v1beta (Live API)",
        guardrail: "Puente WebSocket servidor; API key nunca enviada al cliente",
        requiresPaidKey: false,
      },
      {
        id: "gemini-nano-banana-3",
        endpoint: "POST /api/layers/generate",
        purpose: "Generación SVG por capas para diseño técnico",
        apiVersion: "v1beta (Interactions API)",
        guardrail: "Sanitización DOMPurify en navegador + requiere clave de pago",
        requiresPaidKey: true,
      },
      {
        id: "models/genie-4",
        endpoint: "POST /api/genie/session",
        purpose: "Entorno interactivo WebRTC con token efímero",
        apiVersion: "v1beta (Live Interactions)",
        guardrail: "Desactivado hasta configurar clave con facturación",
        requiresPaidKey: true,
      },
    ];

    const manifestPayload = canonicalJsonStringify({
      anmOnline,
      datasetCount: datasetIds.length,
      geminiKeyConfigured: Boolean(getApiKey()),
      googleMapsKeyConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY?.trim()),
      models: models.map((m) => m.id),
      syncedAt,
      totalRecords,
      zkpGroupId: ZKP_GROUP_ID,
    });
    const manifestDigest = await nodeSha256Hex(manifestPayload);

    res.json({
      syncedAt,
      manifestId: `lmx-sync-${manifestDigest.slice(0, 12)}`,
      manifestDigest,
      anm: {
        online: anmOnline,
        latencyMs,
        entity: "Agencia Nacional de Minería - ANM, Bogotá D.C.",
        portalHost: "www.datos.gov.co",
        totalRecords,
        datasetCount: datasetIds.length,
        error: anmError,
      },
      gemini: {
        keyConfigured: Boolean(getApiKey()),
        serverSideOnly: true,
        antiHallucinationEnforced: true,
      },
      geoVision: {
        anmLiveDataReady: true,
        googleMapsKeyConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY?.trim()),
      },
      zkpOracle: {
        groupId: ZKP_GROUP_ID,
        algorithm: "Fiat-Shamir Schnorr + SHA-256 Merkle",
        witnessLocation: "browser-memory-only",
        environment: "staging-verificable",
        mainnetContractActive: false,
      },
      models,
    });
  });

  // 1. Gemini Decision 2 — Calibrated yes/no, choice, and rubric scoring (v1beta)
  app.post("/api/decisions/evaluate", async (req, res) => {
    const decisionsAi = getDecisionsAi();
    if (!decisionsAi) {
      res.status(503).json({
        code: "MISSING_API_KEY",
        message: "No hay una clave GEMINI_API_KEY configurada en el servidor (Settings > Secrets).",
      });
      return;
    }

    const body = req.body as DecisionEvaluationBody;
    const preset = typeof body.preset === "string" && VALID_PRESETS.has(body.preset) ? body.preset : "url_contract_audit";
    const textInput = typeof body.input === "string" ? body.input.trim() : "";

    if (!textInput) {
      res.status(400).json({
        code: "INVALID_INPUT",
        message: "Ingresa una descripción, URL, contrato o paquete documental para evaluar.",
      });
      return;
    }
    if (textInput.length > 12_000) {
      res.status(400).json({
        code: "INPUT_TOO_LARGE",
        message: "El texto supera el límite permitido de 12,000 caracteres.",
      });
      return;
    }

    const metadata = {
      record_type: typeof body.recordType === "string" ? body.recordType.slice(0, 64) : "unspecified",
      source_tier: typeof body.sourceTier === "string" ? body.sourceTier.slice(0, 64) : "unspecified",
      environment: typeof body.environment === "string" ? body.environment.slice(0, 64) : "unspecified",
    };

    try {
      const questions = buildQuestionsForPreset(preset);
      const result = await decisionsAi.decisions.create({
        model: "gemini-decision-2",
        input: [
          { type: "text", text: JSON.stringify(metadata) + "\n" },
          { type: "text", text: textInput },
        ],
        questions,
      });

      if (!result.answers) {
        res.status(400).json({
          code: "NO_ANSWERS",
          message: "La API de decisiones no devolvió respuestas para esta entrada.",
          promptFeedback: result.prompt_feedback ?? null,
        });
        return;
      }

      res.json({
        model: "gemini-decision-2",
        preset,
        answers: result.answers,
        usage: result.usage ?? null,
      });
    } catch (err) {
      const mapped = formatUpstreamError(err, "Gemini Decision 2");
      res.status(mapped.status).json({ code: mapped.code, message: mapped.message });
    }
  });

  // 2. Nano Banana 3 — Editable Layered SVG (v1beta, paid model)
  app.post("/api/layers/generate", async (req, res) => {
    const imageBetaAi = getImageBetaAi();
    if (!imageBetaAi) {
      res.status(503).json({
        code: "MISSING_API_KEY",
        message: "No hay una clave GEMINI_API_KEY configurada en el servidor (Settings > Secrets).",
      });
      return;
    }

    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt || prompt.length > 2000) {
      res.status(400).json({
        code: "INVALID_INPUT",
        message: "Describe el esquema o diagrama deseado (máximo 2,000 caracteres).",
      });
      return;
    }

    try {
      const interaction = await imageBetaAi.interactions.create({
        model: "gemini-nano-banana-3",
        input: prompt,
        generation_config: {
          image_config: { task: "svg_layering" },
          thinking_level: "medium",
        },
        store: false,
      });

      let svgContent = "";
      let previewDataUrl = "";

      for (const step of interaction.steps ?? []) {
        if (step.type === "model_output") {
          for (const block of step.content ?? []) {
            if (block.type === "image" && block.data) {
              if (block.mime_type === "image/svg+xml") {
                svgContent = Buffer.from(block.data, "base64").toString("utf-8");
              } else {
                const mime = block.mime_type || "image/png";
                previewDataUrl = `data:${mime};base64,${block.data}`;
              }
            }
          }
        }
      }

      if (!svgContent) {
        res.status(502).json({
          code: "EMPTY_SVG",
          message: "El modelo no devolvió un bloque SVG por capas. Reintenta con una descripción más estructurada.",
        });
        return;
      }

      res.json({
        model: "gemini-nano-banana-3",
        svg: svgContent,
        previewDataUrl,
      });
    } catch (err) {
      const mapped = formatUpstreamError(err, "Nano Banana 3");
      res.status(mapped.status).json({ code: mapped.code, message: mapped.message });
    }
  });

  // 3. Genie 4 — Mint ephemeral auth token for browser WebRTC (v1beta, paid model)
  app.post("/api/genie/session", async (_req, res) => {
    const genieAi = createBetaClient();
    if (!genieAi) {
      res.status(503).json({
        code: "MISSING_API_KEY",
        message: "No hay una clave GEMINI_API_KEY configurada en el servidor (Settings > Secrets).",
      });
      return;
    }

    try {
      const interaction = await genieAi.interactions.create({
        model: "models/genie-4",
        api_version: "v1beta",
      });
      const tokenResp = await genieAi.interactions.authTokens.create(interaction.id, {
        api_version: "v1beta",
      });
      res.json({
        interactionId: interaction.id,
        authToken: tokenResp.auth_token,
      });
    } catch (err) {
      const mapped = formatUpstreamError(err, "Genie 4");
      res.status(mapped.status).json({ code: mapped.code, message: mapped.message });
    }
  });

  // Static / Vite middleware
  const httpServer = createHttpServer(app);

  // 4. Live Speech-to-Speech Translation WebSocket Bridge (gemini-4-live-translate on v1beta)
  const wss = new WebSocketServer({ server: httpServer, path: "/live-translate" });

  wss.on("connection", (clientWs: WebSocket, req) => {
    const url = new URL(req.url ?? "/live-translate", `http://${req.headers.host ?? "localhost"}`);
    const targetParam = (url.searchParams.get("target") ?? "en").toLowerCase();
    const voiceParam = url.searchParams.get("voice") ?? "";
    const targetLanguageCode = ALLOWED_LANG_CODES.has(targetParam) ? targetParam : "en";
    const voiceName = ALLOWED_VOICES.has(voiceParam) ? voiceParam : undefined;

    const liveAi = getLiveAi();
    if (!liveAi) {
      clientWs.send(
        JSON.stringify({
          error: "No hay una clave GEMINI_API_KEY configurada en Settings > Secrets para iniciar la traducción en vivo.",
        }),
      );
      clientWs.close();
      return;
    }

    let closed = false;
    let sessionRef: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    const sessionPromise = liveAi.live
      .connect({
        model: "gemini-4-live-translate",
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode,
            echoTargetLanguage: false,
          },
          ...(voiceName
            ? {
                speechConfig: {
                  voiceConfig: { prebuiltVoiceConfig: { voiceName } },
                },
              }
            : {}),
        },
        callbacks: {
          onopen: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ ready: true, targetLanguageCode }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (closed || clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ inputTranscript: content.inputTranscription.text }),
              );
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ outputTranscript: content.outputTranscription.text }),
              );
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
          },
          onerror: (err: unknown) => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              const mapped = formatUpstreamError(err, "Traducción en vivo");
              clientWs.send(JSON.stringify({ error: mapped.message }));
            }
          },
          onclose: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ closed: true }));
              clientWs.close();
            }
          },
        },
      })
      .then((session) => {
        sessionRef = session;
        if (closed) {
          session.close();
        }
        return session;
      })
      .catch((err: unknown) => {
        const mapped = formatUpstreamError(err, "Traducción en vivo");
        if (!closed && clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ error: mapped.message }));
          clientWs.close();
        }
        return null;
      });

    clientWs.on("message", (raw) => {
      if (closed) return;
      try {
        const parsed = JSON.parse(raw.toString()) as { audio?: unknown };
        if (typeof parsed.audio === "string" && parsed.audio.length > 0 && parsed.audio.length < 256_000) {
          void sessionPromise.then((session) => {
            if (session && !closed) {
              session.sendRealtimeInput({
                audio: { data: parsed.audio as string, mimeType: "audio/pcm;rate=16000" },
              });
            }
          });
        }
      } catch {
        // Ignore malformed client audio packet
      }
    });

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (sessionRef) {
        try {
          sessionRef.close();
        } catch {
          // Ignore close error
        }
      }
    };

    clientWs.on("close", cleanup);
    clientWs.on("error", cleanup);
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`LuminaX Control Plane server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
