import { useEffect, useMemo, useState } from "react";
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
  ShieldCheck,
  ExternalLink,
  SearchCheck,
  RotateCcw,
} from "lucide-react";
import type {
  AnmLegalStatus,
  AnmLicenseVerificationResponse,
  AnmNormativeRow,
  AnmReportApiResponse,
  DecisionAnswer,
  InventoryRecord,
} from "../types/lumina";
import { isSafeHttpUrl } from "../utils/secretScanner";
import AnmStatusChart from "./AnmStatusChart";

export interface AnmReportPrefill {
  tituloMinero: string;
  operador: string;
  departamento: string;
  municipio: string;
  mineral: string;
}

interface AnmReportViewProps {
  hasGeminiKey: boolean;
  anmRecords: InventoryRecord[];
  anmPrefill?: AnmReportPrefill | null;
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

const MATCH_CHOICE_LABELS: Record<string, string> = {
  vigente_encontrado: "Coincidencia encontrada (vigente / activo)",
  con_requerimiento_o_alerta: "Coincidencia con requerimiento o alerta legal",
  no_encontrado_en_fuentes_publicas: "No encontrado en fuentes públicas consultadas",
  otro: "Resultado ambiguo (requiere revisión en AnnA Minería)",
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
    `- **Ubicación:** ${[entry.municipio, entry.departamento].filter(Boolean).join(", ") || "No especificada"}`,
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

  if (entry.licenseVerification) {
    const lv = entry.licenseVerification;
    lines.push("## Validación frente a registros públicos ANM", "");
    lines.push(`- **Fecha de consulta:** ${lv.checkedAt.slice(0, 10)}`);
    lines.push(`- **Parámetros:** ${lv.querySummary}`);
    lines.push(`- **Fuentes oficiales (.gov.co / ANM):** ${lv.officialSourcesCount}`);
    lines.push("", lv.findingsSummary, "");
    if (lv.sources.length > 0) {
      lines.push("### Fuentes citadas", "");
      for (const s of lv.sources) {
        const tag = s.isOfficialGov ? "Oficial (.gov.co)" : "Referencia externa";
        lines.push(`- [${s.title}](${s.url}) — ${tag} (${s.domain})`);
      }
      lines.push("");
    }
  }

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

export default function AnmReportView({
  hasGeminiKey,
  anmRecords,
  anmPrefill,
}: AnmReportViewProps) {
  const [reportType, setReportType] = useState(REPORT_TYPES[0]);
  const [tituloMinero, setTituloMinero] = useState(anmPrefill?.tituloMinero ?? "");
  const [operador, setOperador] = useState(
    anmPrefill?.operador ?? "LuminaX Recursos & Tecnología",
  );
  const [departamento, setDepartamento] = useState(anmPrefill?.departamento ?? "");
  const [municipio, setMunicipio] = useState(anmPrefill?.municipio ?? "");
  const [mineral, setMineral] = useState(
    anmPrefill?.mineral ?? "Oro / Cobre / Minerales metálicos",
  );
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

  // Official ANM registry verification state
  const [autoVerifyLicense, setAutoVerifyLicense] = useState(true);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [licenseVerification, setLicenseVerification] =
    useState<AnmLicenseVerificationResponse | null>(null);

  // Regulatory audit history filters
  const [filterLegalStatus, setFilterLegalStatus] = useState<AnmLegalStatus | "todos">("todos");
  const [filterDepartment, setFilterDepartment] = useState<string>("todos");
  const [filterAnmContrast, setFilterAnmContrast] = useState<string>("todos");

  const availableDepartments = useMemo(() => {
    const set = new Set<string>();
    history.forEach((item) => {
      const dept = item.departamento?.trim();
      set.add(dept && dept.length > 0 ? dept : "Sin especificar");
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "es"));
  }, [history]);

  const filteredHistory = useMemo(() => {
    return history.filter((item) => {
      if (filterLegalStatus !== "todos" && item.report.estadoLegalGlobal !== filterLegalStatus) {
        return false;
      }
      if (filterDepartment !== "todos") {
        const dept = item.departamento?.trim() || "Sin especificar";
        if (dept !== filterDepartment) return false;
      }
      if (filterAnmContrast !== "todos") {
        const contrastChoice = item.licenseVerification?.calibratedMatch?.estado_contraste_anm;
        const actual =
          contrastChoice?.type === "choice" ? contrastChoice.choice : "sin_validar";
        if (actual !== filterAnmContrast) return false;
      }
      return true;
    });
  }, [history, filterLegalStatus, filterDepartment, filterAnmContrast]);

  const hasActiveFilters =
    filterLegalStatus !== "todos" ||
    filterDepartment !== "todos" ||
    filterAnmContrast !== "todos";

  const resetHistoryFilters = () => {
    setFilterLegalStatus("todos");
    setFilterDepartment("todos");
    setFilterAnmContrast("todos");
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(history.slice(0, 12)));
    } catch {
      // ignore storage quota errors
    }
  }, [history]);

  useEffect(() => {
    if (!anmPrefill) return;
    setTituloMinero(anmPrefill.tituloMinero);
    setOperador(anmPrefill.operador);
    setDepartamento(anmPrefill.departamento);
    setMunicipio(anmPrefill.municipio);
    setMineral(anmPrefill.mineral);
  }, [anmPrefill]);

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

  const runLicenseVerification = async (): Promise<AnmLicenseVerificationResponse | null> => {
    if (!tituloMinero.trim() && !operador.trim()) {
      setVerifyError(
        "Ingresa un título minero / radicado o el titular/operador para validar frente a la ANM.",
      );
      return null;
    }

    setVerifyLoading(true);
    setVerifyError(null);
    try {
      const res = await fetch("/api/anm/verify-license", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tituloMinero,
          operador,
          departamento,
          municipio,
          mineral,
        }),
      });
      const data = (await res.json()) as AnmLicenseVerificationResponse & { message?: string };
      if (!res.ok) {
        setVerifyError(data.message ?? `Error al consultar ANM (HTTP ${res.status}).`);
        return null;
      }
      setLicenseVerification(data);
      return data;
    } catch (err) {
      setVerifyError(
        err instanceof Error
          ? err.message
          : "No fue posible conectar con el servicio de validación ANM.",
      );
      return null;
    } finally {
      setVerifyLoading(false);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const faltantes = CHECKLIST_SUPPORTS.filter((s) => !checkedSupports.includes(s));

    try {
      const reportPromise = fetch("/api/anm/report", {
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

      const verifyPromise = autoVerifyLicense
        ? runLicenseVerification()
        : Promise.resolve(licenseVerification);

      const [res, verifiedResult] = await Promise.all([reportPromise, verifyPromise]);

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
        departamento: departamento.trim(),
        municipio: municipio.trim(),
        licenseVerification: verifiedResult ?? null,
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

      <AnmStatusChart
        history={history}
        activeLegalFilter={filterLegalStatus}
        onSelectLegalStatus={(st) => setFilterLegalStatus(st)}
        onSelectDepartment={(dept) => setDepartamento(dept)}
      />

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

          <div className="pt-2 border-t border-[#1e2633] space-y-3">
            <button
              type="button"
              onClick={() => setAutoVerifyLicense((v) => !v)}
              className="w-full flex items-start gap-2 text-left py-1 rounded hover:bg-[#141a24] transition-colors cursor-pointer"
            >
              {autoVerifyLicense ? (
                <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <Square className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              )}
              <span className="text-xs text-slate-300 leading-snug">
                Validar automáticamente el estado de la licencia frente a registros oficiales de la
                ANM al generar el reporte
              </span>
            </button>

            <div className="grid sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void runLicenseVerification()}
                disabled={verifyLoading || (!tituloMinero.trim() && !operador.trim())}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-medium text-slate-200 border border-[#2a3446] bg-[#141a24] rounded-md hover:bg-[#1a2230] disabled:opacity-40 transition-colors cursor-pointer"
              >
                {verifyLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                ) : (
                  <SearchCheck className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>{verifyLoading ? "Consultando ANM..." : "Validar licencia en ANM"}</span>
              </button>

              <button
                type="submit"
                disabled={loading || !operador.trim() || !resumenTecnico.trim()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-amber-600 text-slate-950 rounded-md hover:bg-amber-500 disabled:opacity-40 transition-colors cursor-pointer"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                <span>{loading ? "Generando..." : "Generar reporte ANM"}</span>
              </button>
            </div>
          </div>
        </form>

        {/* Report Output Column */}
        <section className="lg:col-span-7 space-y-6">
          {/* Official ANM Registry Validation Panel */}
          <div className="anm-print-surface border border-[#1e2633] bg-[#0f141c] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1e2633] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                <h2 className="text-sm font-semibold text-slate-100">
                  Validación frente a registros oficiales ANM
                </h2>
              </div>
              {(() => {
                const activeVerification =
                  currentReport?.licenseVerification ?? licenseVerification;
                return activeVerification ? (
                  <span className="text-xs font-mono text-slate-400 tabular-nums">
                    {activeVerification.officialSourcesCount} fuente(s) .gov.co ·{" "}
                    {activeVerification.checkedAt.slice(0, 10)}
                  </span>
                ) : null;
              })()}
            </div>

            {verifyError && (
              <div className="p-5 flex items-start gap-2.5 text-xs text-rose-300">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <p>{verifyError}</p>
              </div>
            )}

            {verifyLoading && (
              <div className="p-6 flex items-center gap-2.5 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                <span>
                  Contrastando título minero y titular con fuentes públicas de anm.gov.co, AnnA
                  Minería y datos.gov.co...
                </span>
              </div>
            )}

            {!verifyLoading &&
              !verifyError &&
              !(currentReport?.licenseVerification ?? licenseVerification) && (
                <div className="p-5 text-xs text-slate-400 leading-relaxed">
                  Haz clic en <span className="text-slate-200 font-medium">Validar licencia en ANM</span>{" "}
                  o genera un reporte con la verificación automática activada para contrastar el
                  título o titular frente a fuentes públicas oficiales colombianas.
                </div>
              )}

            {!verifyLoading &&
              (() => {
                const lv = currentReport?.licenseVerification ?? licenseVerification;
                if (!lv) return null;
                const matchNoul = lv.calibratedMatch?.coincidencia_oficial_anm;
                const matchChoice = lv.calibratedMatch?.estado_contraste_anm;
                const matchScore = lv.calibratedMatch?.confianza_documental_publica;

                return (
                  <div className="divide-y divide-[#1e2633]">
                    {lv.calibratedMatch && (
                      <div className="grid sm:grid-cols-3 gap-4 px-5 py-4 bg-[#121822]">
                        {matchNoul?.type === "noul" && (
                          <div className="space-y-0.5">
                            <p className="text-[11px] text-slate-400">Coincidencia oficial</p>
                            <p
                              className={`text-lg font-mono font-semibold tabular-nums ${
                                matchNoul.noul >= 0.65
                                  ? "text-emerald-400"
                                  : matchNoul.noul <= 0.35
                                    ? "text-rose-400"
                                    : "text-amber-400"
                              }`}
                            >
                              {formatPct(matchNoul.noul)}
                            </p>
                          </div>
                        )}
                        {matchChoice?.type === "choice" && (
                          <div className="space-y-0.5">
                            <p className="text-[11px] text-slate-400">Estado de contraste</p>
                            <p className="text-xs font-medium text-amber-300 leading-snug">
                              {MATCH_CHOICE_LABELS[matchChoice.choice] ?? matchChoice.choice}
                            </p>
                          </div>
                        )}
                        {matchScore?.type === "score" && (
                          <div className="space-y-0.5">
                            <p className="text-[11px] text-slate-400">Confianza pública</p>
                            <p className="text-lg font-mono font-semibold text-slate-100 tabular-nums">
                              {matchScore.score.toFixed(2)}{" "}
                              <span className="text-xs font-normal text-slate-500">/ 3.00</span>
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="p-5 space-y-2">
                      <p className="text-[11px] font-mono text-slate-500">{lv.querySummary}</p>
                      <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">
                        {lv.findingsSummary}
                      </p>
                    </div>

                    {lv.sources.length > 0 && (
                      <div className="p-5 space-y-2.5">
                        <p className="text-xs font-medium text-slate-300">
                          Fuentes consultadas ({lv.sources.length})
                        </p>
                        <ul className="space-y-2">
                          {lv.sources.map((src) =>
                            isSafeHttpUrl(src.url) ? (
                              <li
                                key={src.url}
                                className="flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <a
                                  href={src.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 text-slate-200 hover:text-amber-400 min-w-0"
                                >
                                  <span className="truncate">{src.title}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                                <span
                                  className={
                                    src.isOfficialGov
                                      ? "text-emerald-400 font-medium whitespace-nowrap"
                                      : "text-slate-500 whitespace-nowrap"
                                  }
                                >
                                  {src.isOfficialGov
                                    ? `Oficial · ${src.domain}`
                                    : `Externa · ${src.domain}`}
                                </span>
                              </li>
                            ) : null,
                          )}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })()}
          </div>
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

          {/* Local History with Regulatory Audit Filters */}
          {history.length > 0 && (
            <section className="no-print border border-[#1e2633] bg-[#0f141c] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#1e2633] flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-300">
                  Auditoría de borradores ANM
                </h3>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  Mostrando {filteredHistory.length} de {history.length}
                </span>
              </div>

              <div className="px-5 py-3 border-b border-[#1e2633] bg-[#121822] flex flex-col sm:flex-row sm:items-center gap-2.5 flex-wrap">
                <select
                  aria-label="Filtrar por estado legal de licencia"
                  value={filterLegalStatus}
                  onChange={(e) => setFilterLegalStatus(e.target.value as AnmLegalStatus | "todos")}
                  className="rounded border border-[#2a3446] bg-[#090c10] px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
                >
                  <option value="todos">Estado legal: Todos</option>
                  <option value="En regla">En regla</option>
                  <option value="Con observaciones">Con observaciones</option>
                  <option value="Requiere subsanación">Requiere subsanación</option>
                  <option value="Pendiente de soporte oficial">Pendiente de soporte oficial</option>
                </select>

                <select
                  aria-label="Filtrar por departamento"
                  value={filterDepartment}
                  onChange={(e) => setFilterDepartment(e.target.value)}
                  className="rounded border border-[#2a3446] bg-[#090c10] px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
                >
                  <option value="todos">Departamento: Todos</option>
                  {availableDepartments.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filtrar por contraste en registro ANM"
                  value={filterAnmContrast}
                  onChange={(e) => setFilterAnmContrast(e.target.value)}
                  className="rounded border border-[#2a3446] bg-[#090c10] px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
                >
                  <option value="todos">Contraste ANM: Todos</option>
                  <option value="vigente_encontrado">Vigente / encontrado</option>
                  <option value="con_requerimiento_o_alerta">Con requerimiento o alerta</option>
                  <option value="no_encontrado_en_fuentes_publicas">No encontrado</option>
                  <option value="sin_validar">Sin validar</option>
                </select>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetHistoryFilters}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-amber-400 hover:text-amber-300 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Limpiar filtros</span>
                  </button>
                )}
              </div>

              {filteredHistory.length === 0 ? (
                <div className="px-5 py-8 text-center space-y-2">
                  <p className="text-xs text-slate-400">
                    Ningún borrador coincide con el estado legal o departamento seleccionado.
                  </p>
                  <button
                    type="button"
                    onClick={resetHistoryFilters}
                    className="text-xs font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
                  >
                    Restablecer filtros
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[#1e2633]">
                  {filteredHistory.map((item) => {
                    const locationLabel = [item.municipio, item.departamento]
                      .filter(Boolean)
                      .join(", ");
                    const contrastAns = item.licenseVerification?.calibratedMatch?.estado_contraste_anm;
                    const contrastLabel =
                      contrastAns?.type === "choice"
                        ? contrastAns.choice === "vigente_encontrado"
                          ? "ANM vigente"
                          : contrastAns.choice === "con_requerimiento_o_alerta"
                            ? "ANM con alerta"
                            : contrastAns.choice === "no_encontrado_en_fuentes_publicas"
                              ? "ANM sin registro público"
                              : "ANM por revisar"
                        : null;

                    return (
                      <div
                        key={item.id ?? item.generatedAt}
                        className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#141a24] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentReport(item);
                            setLicenseVerification(item.licenseVerification ?? null);
                          }}
                          className="flex items-start gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <FolderOpen className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-200 truncate">
                              {item.report.titulo}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 mt-0.5">
                              <span className="font-mono tabular-nums">
                                {item.generatedAt.slice(0, 10)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className={LEGAL_STATUS_STYLE[item.report.estadoLegalGlobal]}>
                                {item.report.estadoLegalGlobal}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{locationLabel || "Sin departamento"}</span>
                              {contrastLabel && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-slate-400">{contrastLabel}</span>
                                </>
                              )}
                            </div>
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
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </section>
      </div>
    </div>
  );
}
