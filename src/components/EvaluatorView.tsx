import { useEffect, useState } from "react";
import { Scale, Loader2, AlertCircle } from "lucide-react";
import type { DecisionAnswer, DecisionApiResponse, InventoryRecord } from "../types/lumina";

interface EvaluatorViewProps {
  prefillRecord?: InventoryRecord | null;
  hasGeminiKey: boolean;
}

const PRESETS = [
  {
    id: "anm_compliance",
    label: "Cumplimiento ANM",
    description: "Evalúa si un expediente minero cita evidencia oficial trazable y su nivel de madurez.",
    sample:
      "Expediente técnico preliminar del proyecto minero en etapa de verificación. Se menciona ingreso en ANM, pendiente adjuntar número de resolución, coordenadas oficiales WGS84 y acta firmada por geólogo responsable.",
  },
  {
    id: "url_contract_audit",
    label: "Auditoría URL / Contrato",
    description: "Determina si una URL o contrato debe tratarse como fuente autoritativa, espejo o bloqueo.",
    sample:
      "Referencia compartida en grupo de mensajería apuntando a una página de terceros con enlace a un listado RWA sin verificación del hash del contrato en mainnet ni firma de custodia.",
  },
  {
    id: "rwa_readiness",
    label: "Preparación RWA / Solana",
    description: "Califica custodia, trazabilidad de reservas y aislamiento entre mainnet y devnet.",
    sample:
      "Token RWA en Solana con entorno devnet aislado del mainnet, documentación de custodia de respaldo físico en preparación y auditoría externa de contrato inteligente pendiente antes de publicación en bolsa.",
  },
  {
    id: "repo_recovery",
    label: "Recuperación de Repositorio",
    description: "Clasifica si un repositorio debe documentarse, archivarse o pasar a validación CI.",
    sample:
      "Servicio Node/Express + Vite con entry point en server.ts, compilación reproducible con npm run build, chequeo TypeScript activo y secretos gestionados únicamente mediante variables de entorno del servidor.",
  },
] as const;

const QUESTION_LABELS: Record<string, string> = {
  has_authoritative_evidence: "Evidencia oficial trazable",
  risk_routing: "Ruta de revisión recomendada",
  readiness_level: "Madurez documental ANM",
  custody_and_audit_present: "Custodia, auditoría y aislamiento",
  listing_gate: "Compuerta de publicación RWA",
  maturity_score: "Nivel de preparación institucional",
  reproducible_entrypoint: "Punto de entrada reproducible",
  recovery_action: "Acción de recuperación",
  stability_score: "Madurez operativa del repo",
  is_authoritative_source: "Elegible como fuente autoritativa",
  classification: "Clasificación en el control plane",
  trust_score: "Confianza y limpieza de referencia",
};

const CHOICE_LABELS: Record<string, string> = {
  legal_compliance: "Revisión legal y ANM",
  technical_geology: "Revisión técnica y geológica",
  ready_for_archive: "Listo para archivo canónico",
  block_unverified: "Bloquear (sin verificar)",
  staging_review: "Revisión en staging / devnet",
  external_audit: "Listo para auditoría externa",
  archive_remove: "Archivar o eliminar",
  document_first: "Documentar primero",
  add_checks: "Añadir CI y pruebas",
  authoritative: "Autoritativo",
  external_mirror: "Espejo externo",
  unverified_blocked: "Bloqueado / no confiable",
  other: "Otro / revisión humana",
};

function formatPct(val: number): string {
  return `${Math.round(val * 1000) / 10}%`;
}

function renderAnswerCard(key: string, answer: DecisionAnswer) {
  const title = QUESTION_LABELS[key] ?? key;

  if (answer.type === "noul") {
    const yesPct = Math.round(answer.noul * 100);
    return (
      <div key={key} className="p-5 space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            Confianza: {formatPct(answer.confidence)}
          </span>
        </div>
        <div className="flex items-baseline gap-3">
          <span
            className={`text-2xl font-mono font-semibold tabular-nums ${
              answer.noul >= 0.65
                ? "text-emerald-400"
                : answer.noul <= 0.35
                  ? "text-rose-400"
                  : "text-amber-400"
            }`}
          >
            {formatPct(answer.noul)}
          </span>
          <span className="text-xs text-slate-400">
            probabilidad calibrada de cumplimiento (&ldquo;Sí&rdquo;)
          </span>
        </div>
        <div className="h-2 w-full rounded bg-[#1a2230] overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              answer.noul >= 0.65
                ? "bg-emerald-500"
                : answer.noul <= 0.35
                  ? "bg-rose-500"
                  : "bg-amber-500"
            }`}
            style={{ width: `${yesPct}%` }}
          />
        </div>
      </div>
    );
  }

  if (answer.type === "choice") {
    const sorted = Object.entries(answer.probabilities).sort(([, a], [, b]) => b - a);
    return (
      <div key={key} className="p-5 space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            Confianza: {formatPct(answer.confidence)}
          </span>
        </div>
        <p className="text-sm text-amber-400 font-medium">
          Selección principal: {CHOICE_LABELS[answer.choice] ?? answer.choice}
        </p>
        <div className="space-y-2 pt-1">
          {sorted.map(([option, prob]) => (
            <div key={option} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className={option === answer.choice ? "text-slate-100 font-medium" : "text-slate-400"}>
                  {CHOICE_LABELS[option] ?? option}
                </span>
                <span className="font-mono text-slate-300 tabular-nums">{formatPct(prob)}</span>
              </div>
              <div className="h-1.5 w-full rounded bg-[#1a2230] overflow-hidden">
                <div
                  className={option === answer.choice ? "h-full bg-amber-500" : "h-full bg-slate-600"}
                  style={{ width: `${Math.round(prob * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Score rubric
  const levels = Object.entries(answer.legend).sort(([a], [b]) => Number(a) - Number(b));
  const maxIdx = Math.max(levels.length - 1, 1);
  const topLevel = Object.entries(answer.probabilities).sort(([, a], [, b]) => b - a)[0]?.[0];

  return (
    <div key={key} className="p-5 space-y-3">
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
        <span className="text-xs font-mono text-slate-400 tabular-nums">
          Concentración: {formatPct(answer.confidence)}
        </span>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-mono font-semibold text-slate-100 tabular-nums">
          {answer.score.toFixed(2)}
        </span>
        <span className="text-xs font-mono text-slate-400 tabular-nums">/ {maxIdx}.00</span>
      </div>
      <div className="space-y-2 pt-1">
        {levels.map(([idxStr, description]) => {
          const prob = answer.probabilities[idxStr] ?? 0;
          const isTop = idxStr === topLevel;
          return (
            <div key={idxStr} className="space-y-1">
              <div className="flex items-start justify-between gap-3 text-xs">
                <span className={isTop ? "text-slate-100 font-medium" : "text-slate-400"}>
                  Nivel {idxStr}: {description}
                </span>
                <span className="font-mono text-slate-300 tabular-nums shrink-0">
                  {formatPct(prob)}
                </span>
              </div>
              <div className="h-1.5 w-full rounded bg-[#1a2230] overflow-hidden">
                <div
                  className={isTop ? "h-full bg-amber-500" : "h-full bg-slate-600"}
                  style={{ width: `${Math.round(prob * 100)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function EvaluatorView({ prefillRecord, hasGeminiKey }: EvaluatorViewProps) {
  const [preset, setPreset] = useState<string>("anm_compliance");
  const [inputText, setInputText] = useState<string>(PRESETS[0].sample);
  const [recordType, setRecordType] = useState("documento_anm");
  const [sourceTier, setSourceTier] = useState("autoritativo");
  const [environment, setEnvironment] = useState("produccion");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DecisionApiResponse | null>(null);

  useEffect(() => {
    if (!prefillRecord) return;
    const mappedPreset =
      prefillRecord.kind === "documento_anm"
        ? "anm_compliance"
        : prefillRecord.kind === "contrato_solana"
          ? "rwa_readiness"
          : prefillRecord.kind === "repositorio"
            ? "repo_recovery"
            : "url_contract_audit";
    setPreset(mappedPreset);
    setRecordType(prefillRecord.kind);
    setSourceTier(prefillRecord.sourceTier);
    setEnvironment(prefillRecord.environment);
    setInputText(
      [
        `Registro: ${prefillRecord.name}`,
        `Responsable: ${prefillRecord.owner}`,
        `Variable de entorno: ${prefillRecord.envVarKey || "No asignada"}`,
        `Referencia/URL: ${prefillRecord.endpointOrRef || "Sin valor registrado"}`,
        `Notas: ${prefillRecord.notes}`,
      ].join("\n"),
    );
    setResult(null);
    setError(null);
  }, [prefillRecord]);

  const handleSelectPreset = (id: string) => {
    setPreset(id);
    const match = PRESETS.find((p) => p.id === id);
    if (match) {
      setInputText(match.sample);
    }
    setResult(null);
    setError(null);
  };

  const handleEvaluate = async () => {
    if (!inputText.trim()) return;
    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await fetch("/api/decisions/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preset,
          input: inputText,
          recordType,
          sourceTier,
          environment,
        }),
      });
      const data = (await response.json()) as DecisionApiResponse & { message?: string };
      if (!response.ok) {
        setError(data.message ?? `Error del servidor (HTTP ${response.status}).`);
        return;
      }
      setResult(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No fue posible conectar con el servidor de evaluación.",
      );
    } finally {
      setLoading(false);
    }
  };

  const activePreset = PRESETS.find((p) => p.id === preset) ?? PRESETS[0];

  return (
    <div className="space-y-6 pb-12">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Evaluador calibrado de verificación y cumplimiento
        </h1>
        <p className="text-sm text-slate-400">
          Clasifica, valida y puntúa expedientes ANM, contratos RWA, URLs externas y repositorios
          con probabilidades calibradas mediante Gemini Decision 2.
        </p>
      </div>

      {!hasGeminiKey && (
        <div className="border border-amber-500/30 bg-amber-950/20 rounded-lg p-4 flex items-start gap-3 text-sm text-amber-200">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <p>
            No se detectó una clave <span className="font-mono">GEMINI_API_KEY</span> configurada en{" "}
            <span className="font-medium">Settings &gt; Secrets</span>. El evaluador mostrará el
            error real del servidor hasta que exista una clave activa.
          </p>
        </div>
      )}

      {/* Preset Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0f141c] border border-[#1e2633] rounded-md w-fit">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => handleSelectPreset(p.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              preset === p.id
                ? "bg-[#1e2633] text-slate-100"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Input Form */}
        <section className="lg:col-span-5 border border-[#1e2633] bg-[#0f141c] rounded-lg p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100">{activePreset.label}</h2>
            <p className="text-xs text-slate-400">{activePreset.description}</p>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Tipo</label>
              <select
                value={recordType}
                onChange={(e) => setRecordType(e.target.value)}
                className="w-full rounded border border-[#2a3446] bg-[#090c10] px-2 py-1.5 text-xs text-slate-200"
              >
                <option value="documento_anm">ANM</option>
                <option value="contrato_solana">Solana</option>
                <option value="espejo_externo">Espejo</option>
                <option value="repositorio">Repo</option>
                <option value="servicio">Servicio</option>
                <option value="dominio">Dominio</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Fuente</label>
              <select
                value={sourceTier}
                onChange={(e) => setSourceTier(e.target.value)}
                className="w-full rounded border border-[#2a3446] bg-[#090c10] px-2 py-1.5 text-xs text-slate-200"
              >
                <option value="autoritativo">Autoritativo</option>
                <option value="espejo_externo">Espejo externo</option>
                <option value="fixture_prueba">Fixture prueba</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Entorno</label>
              <select
                value={environment}
                onChange={(e) => setEnvironment(e.target.value)}
                className="w-full rounded border border-[#2a3446] bg-[#090c10] px-2 py-1.5 text-xs text-slate-200"
              >
                <option value="produccion">Producción</option>
                <option value="staging">Staging</option>
                <option value="devnet">Devnet</option>
                <option value="local">Local</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="decision-input" className="block text-xs text-slate-300">
              Contenido a evaluar
            </label>
            <textarea
              id="decision-input"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              rows={8}
              placeholder="Describe el expediente, enlace, contrato o estado del repositorio..."
              className="w-full rounded-md border border-[#2a3446] bg-[#090c10] p-3 text-sm text-slate-200 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none leading-relaxed"
            />
            <p className="text-[11px] text-slate-500">
              No pegues claves privadas ni API keys reales en este formulario.
            </p>
          </div>

          <button
            type="button"
            onClick={handleEvaluate}
            disabled={loading || !inputText.trim()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-amber-600 text-slate-950 rounded-md hover:bg-amber-500 disabled:opacity-40 transition-colors cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Scale className="w-4 h-4" />}
            <span>{loading ? "Evaluando..." : "Ejecutar evaluación"}</span>
          </button>
        </section>

        {/* Results Panel */}
        <section className="lg:col-span-7 border border-[#1e2633] bg-[#0f141c] rounded-lg min-h-[340px] flex flex-col">
          <div className="px-5 py-4 border-b border-[#1e2633] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Resultados calibrados</h2>
            {result && (
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                Tokens de salida: {result.usage?.total_output_tokens ?? 0}
              </span>
            )}
          </div>

          {error && (
            <div className="p-6 flex items-start gap-3 text-sm text-rose-300">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <p>{error}</p>
            </div>
          )}

          {!error && !result && !loading && (
            <div className="flex-1 p-8 flex flex-col items-center justify-center text-center space-y-2 text-slate-500">
              <Scale className="w-8 h-8 text-slate-600" />
              <p className="text-sm text-slate-400">
                Selecciona una plantilla o envía un registro desde el inventario para obtener
                probabilidades calibradas.
              </p>
            </div>
          )}

          {loading && (
            <div className="flex-1 p-8 flex items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
              <span>Consultando Gemini Decision 2...</span>
            </div>
          )}

          {result && (
            <div className="divide-y divide-[#1e2633]">
              {Object.entries(result.answers).map(([key, answer]) =>
                renderAnswerCard(key, answer),
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
