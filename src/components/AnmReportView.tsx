import { useEffect, useState } from "react";
import {
  FileText,
  Loader2,
  AlertCircle,
  Download,
  Printer,
  CheckSquare,
  Square,
  Trash2,
  FolderOpen,
} from "lucide-react";
import type {
  AnmLegalStatus,
  AnmNormativeRow,
  AnmReportApiResponse,
  DecisionAnswer,
  InventoryRecord,
} from "../types/lumina";

interface AnmReportViewProps {
  hasGeminiKey: boolean;
  anmRecords: InventoryRecord[];
}

const STORAGE_HISTORY_KEY = "luminax_anm_reports_v1";

const REPORT_TYPES = [
  "Diagnóstico de estado legal y normativo",
  "Informe Técnico Anual / Formato Básico Minero (FBM)",
  "Paquete de cumplimiento ANM y trazabilidad RWA",
];

const STAGES = [
  "Exploración",
  "Construcción y Montaje",
  "Explotación",
  "Cierre y Abandono / Rehabilitación",
];

const CHECKLIST_SUPPORTS = [
  "Título o contrato inscrito en el Registro Minero Nacional (RMN)",
  "Programa de Trabajos y Obras (PTO) aprobado",
  "Licencia Ambiental o Plan de Manejo Ambiental (PMA) vigente",
  "Póliza minero-ambiental vigente y aprobada",
  "Pago al día de canon superficiario o regalías",
  "Formato Básico Minero (FBM) radicado en AnnA Minería",
  "Polígono en coordenadas MAGNA-SIRGAS Origen Nacional",
  "Certificación de no afectación / consulta previa (si aplica)",
  "Firma de geólogo o ingeniero de minas con matrícula vigente",
  "Revisión jurídica de apoderado / abogado minero",
];

const LEGAL_STATUS_STYLE: Record<AnmLegalStatus, string> = {
  "En regla": "text-emerald-400",
  "Con observaciones": "text-amber-400",
  "Requiere subsanación": "text-rose-400",
  "Pendiente de soporte oficial": "text-amber-300",
};

const NORM_STATUS_STYLE: Record<AnmNormativeRow["estado"], string> = {
  Cumple: "text-emerald-400",
  Parcial: "text-amber-400",
  Pendiente: "text-rose-400",
  "No verificado": "text-slate-400",
};

const RISK_CHOICE_LABELS: Record<string, string> = {
  bajo_listo_radicar: "Bajo (listo para revisión final y radicación)",
  medio_requiere_soportes: "Medio (requiere completar soportes)",
  alto_bloqueo_legal: "Alto (bloqueo legal o requisitos críticos pendientes)",
  otro: "Por confirmar mediante revisión humana",
};

function formatPct(val: number): string {
  return `${Math.round(val * 1000) / 10}%`;
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function reportToMarkdown(entry: AnmReportApiResponse): string {
  const r = entry.report;
  const lines: string[] = [
    `# ${r.titulo}`,
    "",
    `- **Fecha de generación:** ${entry.generatedAt.slice(0, 10)}`,
    `- **Titular / Operador:** ${entry.operador || "No especificado"}`,
    `- **Título / Radicado:** ${entry.tituloMinero || "No registrado"}`,
    `- **Estado legal global:** ${r.estadoLegalGlobal}`,
    "",
    "## Resumen ejecutivo",
    r.resumenEjecutivo,
    "",
  ];

  for (const sec of r.secciones) {
    lines.push(`## ${sec.encabezado}`, sec.contenido, "");
  }

  lines.push("## Matriz de validación legal y normativa", "");
  lines.push("| Norma | Requisito | Estado | Observación |");
  lines.push("| --- | --- | --- | --- |");
  for (const row of r.matrizNormativa) {
    lines.push(
      `| ${row.norma.replace(/\|/g, "/")} | ${row.requisito.replace(/\|/g, "/")} | ${row.estado} | ${row.observacion.replace(/\|/g, "/")} |`,
    );
  }
  lines.push("");

  lines.push("## Riesgos y alertas identificadas", "");
  for (const risk of r.riesgosYAlertas) {
    lines.push(`- **[${risk.impacto}]** ${risk.riesgo} — ${risk.accionRecomendada}`);
  }
  lines.push("");

  lines.push("## Plan de subsanación", "");
  lines.push("| Paso | Responsable | Plazo sugerido | Evidencia requerida |");
  lines.push("| --- | --- | --- | --- |");
  for (const step of r.planSubsanacion) {
    lines.push(
      `| ${step.paso.replace(/\|/g, "/")} | ${step.responsable.replace(/\|/g, "/")} | ${step.plazoSugerido.replace(/\|/g, "/")} | ${step.evidenciaRequerida.replace(/\|/g, "/")} |`,
    );
  }
  lines.push("", "## Cláusula de verificación", r.clausulaVerificacion, "");
  return lines.join("\n");
}

function loadHistory(): AnmReportApiResponse[] {
  try {
    const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as AnmReportApiResponse[]) : [];
  } catch {
    return [];
  }
}

export default function AnmReportView({ hasGeminiKey, anmRecords }: AnmReportViewProps) {
  const [reportType, setReportType] = useState(REPORT_TYPES[0]);
  const [tituloMinero, setTituloMinero] = useState("");
  const [operador, setOperador] = useState("LuminaX Recursos & Tecnología");
  const [departamento, setDepartamento] = useState("");
  const [municipio, setMunicipio] = useState("");
  const [mineral, setMineral] = useState("Oro / Cobre / Minerales metálicos");
  const [etapa, setEtapa] = useState(STAGES[0]);
  const [areaHectareas, setAreaHectareas] = useState("");
  const [coordenadas, setCoordenadas] = useState("");
  const [resumenTecnico, setResumenTecnico] = useState(
    "Seguimiento de actividades de exploración técnica y verificación documental del expediente ante la Agencia Nacional de Minería (ANM). Se requiere consolidar el estado de cumplimiento legal, técnico, ambiental y de trazabilidad para respaldo institucional.",
  );
  const [observacionesAdicionales, setObservacionesAdicionales] = useState("");
  const [checkedSupports, setCheckedSupports] = useState<string[]>([
    CHECKLIST_SUPPORTS[6],
  ]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentReport, setCurrentReport] = useState<AnmReportApiResponse | null>(null);
  const [history, setHistory] = useState<AnmReportApiResponse[]>(loadHistory);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(history.slice(0, 12)));
    } catch {
      // ignore storage quota errors
    }
  }, [history]);

  const toggleSupport = (label: string) => {
    setCheckedSupports((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label],
    );
  };

  const loadFromInventoryRecord = (rec: InventoryRecord) => {
    setTituloMinero(rec.endpointOrRef || "");
    setOperador(rec.owner || "LuminaX Recursos & Tecnología");
    setResumenTecnico(
      `Expediente cargado desde el inventario canónico (${rec.name}). Estado actual de verificación interna: ${rec.verificationStatus}. Entorno: ${rec.environment}. Notas: ${rec.notes}`,
    );
    setObservacionesAdicionales(
      rec.envVarKey ? `Variable de entorno de control: ${rec.envVarKey}` : "",
    );
    setError(null);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const faltantes = CHECKLIST_SUPPORTS.filter((s) => !checkedSupports.includes(s));

    try {
      const res = await fetch("/api/anm/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportType,
          tituloMinero,
          operador,
          departamento,
          municipio,
          mineral,
          etapa,
          areaHectareas,
          coordenadas,
          resumenTecnico,
          observacionesAdicionales,
          soportes: checkedSupports,
          faltantes,
        }),
      });

      const data = (await res.json()) as AnmReportApiResponse & { message?: string };
      if (!res.ok) {
        setError(data.message ?? `Error del servidor (HTTP ${res.status}).`);
        return;
      }

      const enriched: AnmReportApiResponse = {
        ...data,
        id: `anm-${Date.now()}`,
        operador: operador.trim(),
        tituloMinero: tituloMinero.trim(),
      };
      setCurrentReport(enriched);
      setHistory((prev) => [enriched, ...prev.slice(0, 11)]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible conectar con el generador de reportes ANM.",
      );
    } finally {
      setLoading(false);
    }
  };

  const deleteHistoryItem = (id?: string) => {
    if (!id) return;
    setHistory((prev) => prev.filter((item) => item.id !== id));
    if (currentReport?.id === id) setCurrentReport(null);
  };

  const renderDecisionSummary = (answers: Record<string, DecisionAnswer> | null) => {
    if (!answers) return null;
    const ev = answers.evidencia_oficial_trazable;
    const risk = answers.riesgo_juridico_anm;
    const maturity = answers.madurez_normativa;

    return (
      <div className="grid sm:grid-cols-3 gap-4 py-4 px-5 border-b border-[#1e2633] bg-[#121822]">
        {ev?.type === "noul" && (
          <div className="space-y-1">
            <p className="text-[11px] text-slate-400">Evidencia oficial trazable</p>
            <p
              className={`text-lg font-mono font-semibold tabular-nums ${
                ev.noul >= 0.65
                  ? "text-emerald-400"
                  : ev.noul <= 0.35
                    ? "text-rose-400"
                    : "text-amber-400"
              }`}
            >
              {formatPct(ev.noul)}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              Confianza {formatPct(ev.confidence)}
            </p>
          </div>
        )}
        {risk?.type === "choice" && (
          <div className="space-y-1">
            <p className="text-[11px] text-slate-400">Clasificación de riesgo jurídico</p>
            <p className="text-xs font-medium text-amber-300 leading-snug">
              {RISK_CHOICE_LABELS[risk.choice] ?? risk.choice}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              Confianza {formatPct(risk.confidence)}
            </p>
          </div>
        )}
        {maturity?.type === "score" && (
          <div className="space-y-1">
            <p className="text-[11px] text-slate-400">Madurez normativa</p>
            <p className="text-lg font-mono font-semibold text-slate-100 tabular-nums">
              {maturity.score.toFixed(2)}{" "}
              <span className="text-xs text-slate-500 font-normal">/ 3.00</span>
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              Concentración {formatPct(maturity.confidence)}
            </p>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="no-print space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-100">
          Generador de reportes ANM y validación normativa
        </h1>
        <p className="text-sm text-slate-400">
          Redacta borradores estructurados para la Agencia Nacional de Minería con matriz legal
          (Ley 685 de 2001, PTO, FBM, ambiental y póliza) y verificación calibrada de riesgos.
        </p>
      </div>

      {!hasGeminiKey && (
        <div className="no-print border border-amber-500/30 bg-amber-950/20 rounded-lg p-4 flex items-start gap-3 text-sm text-amber-200">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <p>
            No se detectó una clave <span className="font-mono">GEMINI_API_KEY</span> configurada en{" "}
            <span className="font-medium">Settings &gt; Secrets</span>. El generador mostrará el
            error real del servidor hasta que exista una clave activa.
          </p>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Form Column */}
        <form
          onSubmit={handleGenerate}
          className="no-print lg:col-span-5 border border-[#1e2633] bg-[#0f141c] rounded-lg p-6 space-y-5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-100">Datos del expediente</h2>
              <p className="text-xs text-slate-400">
                Los campos vacíos se marcan como pendientes sin inventar radicados.
              </p>
            </div>
            {anmRecords.length > 0 && (
              <div className="relative">
                <select
                  aria-label="Cargar registro ANM desde inventario"
                  defaultValue=""
                  onChange={(e) => {
                    const match = anmRecords.find((r) => r.id === e.target.value);
                    if (match) loadFromInventoryRecord(match);
                  }}
                  className="rounded border border-[#2a3446] bg-[#141a24] px-2.5 py-1.5 text-[11px] text-amber-300 max-w-[165px]"
                >
                  <option value="" disabled>
                    Cargar de inventario
                  </option>
                  {anmRecords.map((rec) => (
                    <option key={rec.id} value={rec.id}>
                      {rec.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label className="block text-xs text-slate-400">Tipo de reporte</label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-xs text-slate-200"
            >
              {REPORT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Titular / Operador *</label>
              <input
                required
                type="text"
                value={operador}
                onChange={(e) => setOperador(e.target.value)}
                placeholder="Razón social o titular"
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Título minero / Radicado</label>
              <input
                type="text"
                value={tituloMinero}
                onChange={(e) => setTituloMinero(e.target.value)}
                placeholder="Opcional si está pendiente"
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm font-mono text-slate-100"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Departamento</label>
              <input
                type="text"
                value={departamento}
                onChange={(e) => setDepartamento(e.target.value)}
                placeholder="Ej. Antioquia, Boyacá..."
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Municipio</label>
              <input
                type="text"
                value={municipio}
                onChange={(e) => setMunicipio(e.target.value)}
                placeholder="Ej. Segovia, Muzo..."
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm text-slate-100"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Mineral principal</label>
              <input
                type="text"
                value={mineral}
                onChange={(e) => setMineral(e.target.value)}
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Etapa contractual</label>
              <select
                value={etapa}
                onChange={(e) => setEtapa(e.target.value)}
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-xs text-slate-200"
              >
                {STAGES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Área (hectáreas)</label>
              <input
                type="text"
                value={areaHectareas}
                onChange={(e) => setAreaHectareas(e.target.value)}
                placeholder="Ej. 124.50"
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm font-mono tabular-nums text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-slate-400">Coordenadas / Datum</label>
              <input
                type="text"
                value={coordenadas}
                onChange={(e) => setCoordenadas(e.target.value)}
                placeholder="MAGNA-SIRGAS Origen Nacional"
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-sm font-mono text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs text-slate-400">Resumen técnico del periodo *</label>
            <textarea
              required
              rows={4}
              value={resumenTecnico}
              onChange={(e) => setResumenTecnico(e.target.value)}
              className="w-full rounded-md border border-[#2a3446] bg-[#090c10] p-3 text-sm text-slate-100 leading-relaxed"
            />
          </div>

          {/* Legal & Technical Supports Checklist */}
          <div className="space-y-2 pt-2 border-t border-[#1e2633]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">
                Soportes legales y técnicos disponibles
              </span>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {checkedSupports.length}/{CHECKLIST_SUPPORTS.length}
              </span>
            </div>
            <ul className="space-y-1.5 max-h-[240px] overflow-y-auto pr-1">
              {CHECKLIST_SUPPORTS.map((label) => {
                const isChecked = checkedSupports.includes(label);
                return (
                  <li key={label}>
                    <button
                      type="button"
                      onClick={() => toggleSupport(label)}
                      className="w-full flex items-start gap-2 text-left py-1.5 px-2 rounded hover:bg-[#141a24] transition-colors cursor-pointer"
                    >
                      {isChecked ? (
                        <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                      )}
                      <span className={`text-xs leading-snug ${isChecked ? "text-slate-200" : "text-slate-400"}`}>
                        {label}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="space-y-1">
            <label className="block text-xs text-slate-400">Observaciones adicionales</label>
            <textarea
              rows={2}
              value={observacionesAdicionales}
              onChange={(e) => setObservacionesAdicionales(e.target.value)}
              placeholder="Ej. requerimientos previos, vínculo con custodia RWA o fechas de vencimiento..."
              className="w-full rounded-md border border-[#2a3446] bg-[#090c10] p-2.5 text-xs text-slate-200"
            />
          </div>

          <button
            type="submit"
            disabled={loading || !operador.trim() || !resumenTecnico.trim()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-amber-600 text-slate-950 rounded-md hover:bg-amber-500 disabled:opacity-40 transition-colors cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
            <span>{loading ? "Generando y validando..." : "Generar reporte ANM"}</span>
          </button>
        </form>

        {/* Report Output Column */}
        <section className="lg:col-span-7 space-y-6">
          <div className="anm-print-surface border border-[#1e2633] bg-[#0f141c] rounded-lg min-h-[420px] flex flex-col overflow-hidden">
            {/* Toolbar */}
            <div className="no-print px-5 py-3.5 border-b border-[#1e2633] flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Vista previa del reporte</h2>
              {currentReport && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      downloadFile(
                        `reporte-anm-${currentReport.generatedAt.slice(0, 10)}.md`,
                        reportToMarkdown(currentReport),
                        "text/markdown;charset=utf-8",
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-200 border border-[#2a3446] rounded hover:bg-[#1a2230] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Markdown</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadFile(
                        `reporte-anm-${currentReport.generatedAt.slice(0, 10)}.json`,
                        JSON.stringify(currentReport, null, 2),
                        "application/json",
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-200 border border-[#2a3446] rounded hover:bg-[#1a2230] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1e2633] text-slate-100 rounded hover:bg-[#2a3446] cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Imprimir / PDF</span>
                  </button>
                </div>
              )}
            </div>

            {error && (
              <div className="p-6 flex items-start gap-3 text-sm text-rose-300">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <p>{error}</p>
              </div>
            )}

            {loading && (
              <div className="flex-1 p-10 flex flex-col items-center justify-center gap-3 text-slate-400">
                <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
                <p className="text-sm">
                  Redactando reporte estructurado y ejecutando validación normativa calibrada...
                </p>
              </div>
            )}

            {!loading && !error && !currentReport && (
              <div className="flex-1 p-10 flex flex-col items-center justify-center text-center space-y-2 text-slate-500">
                <FileText className="w-8 h-8 text-slate-600" />
                <p className="text-sm text-slate-400 max-w-md">
                  Completa los datos del expediente minero, marca los soportes disponibles y genera
                  un borrador formal con validación legal y plan de subsanación.
                </p>
              </div>
            )}

            {!loading && currentReport && (
              <div>
                {/* Report Header */}
                <div className="p-6 border-b border-[#1e2633] space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span>Agencia Nacional de Minería (ANM)</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {currentReport.generatedAt.slice(0, 10)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${LEGAL_STATUS_STYLE[currentReport.report.estadoLegalGlobal]}`}>
                      {currentReport.report.estadoLegalGlobal}
                    </span>
                  </div>
                  <h2 className="text-xl font-bold text-slate-100 leading-snug">
                    {currentReport.report.titulo}
                  </h2>
                  <p className="text-sm text-slate-300 leading-relaxed pt-1">
                    {currentReport.report.resumenEjecutivo}
                  </p>
                </div>

                {/* Calibrated Validation Summary */}
                {renderDecisionSummary(currentReport.validacionCalibrada)}

                {/* Formal Sections */}
                <div className="p-6 space-y-6">
                  {currentReport.report.secciones.map((sec, idx) => (
                    <section key={idx} className="space-y-1.5">
                      <h3 className="text-sm font-semibold text-slate-100">{sec.encabezado}</h3>
                      <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">
                        {sec.contenido}
                      </p>
                    </section>
                  ))}

                  {/* Normative Validation Matrix */}
                  <section className="space-y-3 pt-4 border-t border-[#1e2633]">
                    <h3 className="text-sm font-semibold text-slate-100">
                      Matriz de validación legal y normativa
                    </h3>
                    <div className="overflow-x-auto border border-[#1e2633] rounded-md">
                      <table className="w-full text-left border-collapse text-xs min-w-[540px]">
                        <thead>
                          <tr className="border-b border-[#1e2633] bg-[#121822] text-slate-400">
                            <th className="py-2.5 px-3">Norma</th>
                            <th className="py-2.5 px-3">Requisito</th>
                            <th className="py-2.5 px-3">Estado</th>
                            <th className="py-2.5 px-3">Observación</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1e2633]">
                          {currentReport.report.matrizNormativa.map((row, idx) => (
                            <tr key={idx} className="align-top">
                              <td className="py-2.5 px-3 font-medium text-slate-200 whitespace-nowrap">
                                {row.norma}
                              </td>
                              <td className="py-2.5 px-3 text-slate-300">{row.requisito}</td>
                              <td
                                className={`py-2.5 px-3 font-medium whitespace-nowrap ${
                                  NORM_STATUS_STYLE[row.estado]
                                }`}
                              >
                                {row.estado}
                              </td>
                              <td className="py-2.5 px-3 text-slate-400">{row.observacion}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  {/* Risks & Alerts */}
                  {currentReport.report.riesgosYAlertas.length > 0 && (
                    <section className="space-y-2.5 pt-4 border-t border-[#1e2633]">
                      <h3 className="text-sm font-semibold text-slate-100">
                        Riesgos y alertas identificadas
                      </h3>
                      <div className="divide-y divide-[#1e2633] border border-[#1e2633] rounded-md">
                        {currentReport.report.riesgosYAlertas.map((risk, idx) => (
                          <div key={idx} className="p-3.5 space-y-1">
                            <div className="flex items-center gap-2 text-xs">
                              <span
                                className={`font-semibold ${
                                  risk.impacto === "Alto"
                                    ? "text-rose-400"
                                    : risk.impacto === "Medio"
                                      ? "text-amber-400"
                                      : "text-slate-300"
                                }`}
                              >
                                Impacto {risk.impacto}
                              </span>
                              <span aria-hidden="true" className="text-slate-600">·</span>
                              <span className="text-slate-200 font-medium">{risk.riesgo}</span>
                            </div>
                            <p className="text-xs text-slate-400">{risk.accionRecomendada}</p>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Remediation Plan */}
                  {currentReport.report.planSubsanacion.length > 0 && (
                    <section className="space-y-3 pt-4 border-t border-[#1e2633]">
                      <h3 className="text-sm font-semibold text-slate-100">Plan de subsanación</h3>
                      <div className="overflow-x-auto border border-[#1e2633] rounded-md">
                        <table className="w-full text-left border-collapse text-xs min-w-[540px]">
                          <thead>
                            <tr className="border-b border-[#1e2633] bg-[#121822] text-slate-400">
                              <th className="py-2.5 px-3">Acción</th>
                              <th className="py-2.5 px-3">Responsable</th>
                              <th className="py-2.5 px-3">Plazo</th>
                              <th className="py-2.5 px-3">Evidencia</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1e2633]">
                            {currentReport.report.planSubsanacion.map((step, idx) => (
                              <tr key={idx} className="align-top">
                                <td className="py-2.5 px-3 text-slate-200">{step.paso}</td>
                                <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                                  {step.responsable}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-slate-400 whitespace-nowrap">
                                  {step.plazoSugerido}
                                </td>
                                <td className="py-2.5 px-3 text-slate-400">
                                  {step.evidenciaRequerida}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {/* Verification Disclaimer */}
                  <section className="pt-4 border-t border-[#1e2633] text-xs text-slate-500 leading-relaxed">
                    <p className="font-medium text-slate-400 mb-1">Cláusula de verificación</p>
                    <p>{currentReport.report.clausulaVerificacion}</p>
                  </section>
                </div>
              </div>
            )}
          </div>

          {/* Local History */}
          {history.length > 0 && (
            <section className="no-print border border-[#1e2633] bg-[#0f141c] rounded-lg overflow-hidden">
              <div className="px-5 py-3 border-b border-[#1e2633] flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-300">
                  Historial local de borradores ANM ({history.length})
                </h3>
                <span className="text-[11px] text-slate-500">Guardado en este navegador</span>
              </div>
              <div className="divide-y divide-[#1e2633]">
                {history.map((item) => (
                  <div
                    key={item.id ?? item.generatedAt}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#141a24] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => setCurrentReport(item)}
                      className="flex items-start gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <FolderOpen className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-200 truncate">
                          {item.report.titulo}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {item.generatedAt.slice(0, 10)} · {item.report.estadoLegalGlobal}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      aria-label="Eliminar borrador"
                      onClick={() => deleteHistoryItem(item.id)}
                      className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </section>
      </div>
    </div>
  );
}
