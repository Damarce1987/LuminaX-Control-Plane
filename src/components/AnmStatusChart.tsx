import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  RefreshCw,
} from "lucide-react";
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import type {
  AnmLegalStatus,
  AnmOfficialStatsResponse,
  AnmReportApiResponse,
} from "../types/lumina";
import { isSafeHttpUrl } from "../utils/secretScanner";

type ChartLens = "entidad" | "modalidades" | "departamentos" | "borradores";

interface AnmStatusChartProps {
  history: AnmReportApiResponse[];
  activeLegalFilter: AnmLegalStatus | "todos";
  onSelectLegalStatus: (status: AnmLegalStatus | "todos") => void;
  onSelectDepartment?: (department: string) => void;
}

interface ChartDatum {
  id: string;
  name: string;
  value: number;
  color: string;
  subtitle?: string;
  portalUrl?: string;
  legalStatus?: AnmLegalStatus;
}

const SLICE_PALETTE = [
  "#10b981",
  "#d97706",
  "#38bdf8",
  "#818cf8",
  "#f43f5e",
  "#14b8a6",
  "#eab308",
  "#64748b",
];

const LEGAL_STATUS_COLORS: Record<AnmLegalStatus, string> = {
  "En regla": "#10b981",
  "Con observaciones": "#d97706",
  "Requiere subsanación": "#f43f5e",
  "Pendiente de soporte oficial": "#38bdf8",
};

const LEGAL_STATUS_ORDER: AnmLegalStatus[] = [
  "En regla",
  "Con observaciones",
  "Requiere subsanación",
  "Pendiente de soporte oficial",
];

const LENS_OPTIONS: Array<{ id: ChartLens; label: string }> = [
  { id: "entidad", label: "Entidad ANM" },
  { id: "modalidades", label: "Modalidades RMN" },
  { id: "departamentos", label: "Departamentos RUCOM" },
  { id: "borradores", label: "Mis borradores" },
];

const NUMBER_FORMAT = new Intl.NumberFormat("es-CO");

function formatDepartmentLabel(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\b\p{L}/gu, (ch) => ch.toUpperCase());
}

function formatPct(value: number, total: number): string {
  if (total <= 0) return "0.0%";
  return `${((value / total) * 100).toFixed(1)}%`;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: ChartDatum }>;
  total: number;
}

function ChartTooltip({ active, payload, total }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="max-w-[260px] rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2.5 shadow-xl">
      <div className="flex items-start gap-2">
        <span
          className="mt-1 h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: item.color }}
        />
        <p className="text-xs font-medium leading-snug text-slate-100">
          {item.name}
        </p>
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-4 border-t border-[#1e2633] pt-1.5">
        <span className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
          {NUMBER_FORMAT.format(item.value)}
        </span>
        <span className="font-mono text-xs text-amber-400 tabular-nums">
          {formatPct(item.value, total)}
        </span>
      </div>
      {item.subtitle && (
        <p className="mt-1 text-[11px] leading-snug text-slate-400">
          {item.subtitle}
        </p>
      )}
    </div>
  );
}

export default function AnmStatusChart({
  history,
  activeLegalFilter,
  onSelectLegalStatus,
  onSelectDepartment,
}: AnmStatusChartProps) {
  const [lens, setLens] = useState<ChartLens>("entidad");
  const [stats, setStats] = useState<AnmOfficialStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [lastSelectedDept, setLastSelectedDept] = useState<string | null>(null);

  const fetchOfficialStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/anm/official-stats", {
        method: "GET",
        headers: { Accept: "application/json" },
      });
      const body = (await res.json()) as AnmOfficialStatsResponse & {
        message?: string;
      };
      if (!res.ok) {
        setStats(null);
        setError(
          body.message ??
            `La consulta en vivo a la ANM respondió con HTTP ${res.status}.`,
        );
        return;
      }
      setStats(body);
    } catch (err) {
      setStats(null);
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible consultar en vivo los registros oficiales de la ANM en datos.gov.co.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOfficialStats();
  }, [fetchOfficialStats]);

  const draftSlices = useMemo<ChartDatum[]>(() => {
    const counts = new Map<AnmLegalStatus, number>();
    for (const status of LEGAL_STATUS_ORDER) {
      counts.set(status, 0);
    }
    for (const entry of history) {
      const st = entry.report.estadoLegalGlobal;
      counts.set(st, (counts.get(st) ?? 0) + 1);
    }
    return LEGAL_STATUS_ORDER.map((status) => ({
      id: status,
      name: status,
      value: counts.get(status) ?? 0,
      color: LEGAL_STATUS_COLORS[status],
      subtitle: "Haz clic para filtrar el historial de auditoría",
      legalStatus: status,
    })).filter((d) => d.value > 0);
  }, [history]);

  const chartData = useMemo<ChartDatum[]>(() => {
    if (lens === "borradores") return draftSlices;
    if (!stats) return [];

    if (lens === "entidad") {
      return stats.verificationCategories.map((item, idx) => ({
        id: item.id,
        name: item.name,
        value: item.value,
        color: SLICE_PALETTE[idx % SLICE_PALETTE.length],
        subtitle: `Dataset oficial ${item.datasetId} · ${item.datasetName}`,
        portalUrl: item.portalUrl,
      }));
    }

    if (lens === "modalidades") {
      return stats.rmnModalities.map((item, idx) => ({
        id: item.id,
        name: item.name,
        value: item.value,
        color: SLICE_PALETTE[idx % SLICE_PALETTE.length],
        subtitle: `Anotaciones RMN activas · dataset ${item.datasetId}`,
        portalUrl: item.portalUrl,
      }));
    }

    return stats.topDepartments.map((item, idx) => ({
      id: item.id,
      name: formatDepartmentLabel(item.name),
      value: item.value,
      color: SLICE_PALETTE[idx % SLICE_PALETTE.length],
      subtitle: onSelectDepartment
        ? `Explotadores RUCOM (${item.datasetId}) · clic para cargar en el formulario`
        : `Explotadores RUCOM (${item.datasetId})`,
      portalUrl: item.portalUrl,
    }));
  }, [lens, stats, draftSlices, onSelectDepartment]);

  const totalValue = useMemo(
    () => chartData.reduce((acc, item) => acc + item.value, 0),
    [chartData],
  );

  const lensSubtitle = useMemo(() => {
    if (lens === "entidad") {
      return "Distribución real en vivo entre anotaciones RMN activas y registros certificados RUCOM publicados por la ANM.";
    }
    if (lens === "modalidades") {
      return "Principales modalidades jurídicas con estado Activo en el Registro Minero Nacional (dataset si2v-pbq5).";
    }
    if (lens === "departamentos") {
      return "Departamentos con mayor número de explotadores mineros autorizados con título en RUCOM (dataset 42ha-fhvj).";
    }
    return "Distribución de tus borradores locales según estado legal global; selecciona un sector para cruzar filtros.";
  }, [lens]);

  const centerLabel = useMemo(() => {
    if (lens === "entidad") return "Registros ANM";
    if (lens === "modalidades") return "Top modalidades";
    if (lens === "departamentos") return "Top 8 dptos.";
    return "Borradores";
  }, [lens]);

  const handleSliceClick = (datum: ChartDatum) => {
    if (lens === "borradores" && datum.legalStatus) {
      const next =
        activeLegalFilter === datum.legalStatus ? "todos" : datum.legalStatus;
      onSelectLegalStatus(next);
      return;
    }
    if (lens === "departamentos" && onSelectDepartment) {
      onSelectDepartment(datum.name);
      setLastSelectedDept(datum.name);
    }
  };

  const isOfficialLens = lens !== "borradores";
  const showLoading = isOfficialLens && loading;
  const showError = isOfficialLens && !loading && Boolean(error);
  const showEmptyDrafts = lens === "borradores" && chartData.length === 0;
  const showChart = !showLoading && !showError && chartData.length > 0;

  return (
    <section
      aria-label="Distribución de licencias mineras y registros ANM"
      className="no-print rounded-lg border border-[#1e2633] bg-[#0f141c] overflow-hidden"
    >
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[#1e2633] px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1 min-w-0">
          <h2 className="text-base font-semibold tracking-tight text-slate-100">
            Distribución en vivo de registros mineros ANM
          </h2>
          <p className="text-xs text-slate-400">{lensSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Vista de distribución ANM"
            className="flex flex-wrap items-center rounded-md border border-[#1e2633] bg-[#090c10] p-0.5"
          >
            {LENS_OPTIONS.map((opt) => {
              const active = lens === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setLens(opt.id);
                    setActiveIndex(null);
                  }}
                  className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? "bg-[#1e2633] text-amber-400"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void fetchOfficialStats()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3446] bg-[#141a24] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Actualizar datos ANM</span>
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="px-5 py-5">
        {showLoading && (
          <div className="flex min-h-[260px] flex-col items-center justify-center gap-2.5 text-center">
            <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
            <p className="text-xs text-slate-300">
              Consultando registros oficiales en vivo desde{" "}
              <span className="font-mono text-slate-200">www.datos.gov.co</span>...
            </p>
            <p className="text-[11px] text-slate-500">
              Sin simulación ni caché estática: lectura directa de los conjuntos de datos de la ANM.
            </p>
          </div>
        )}

        {showError && (
          <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-md border border-rose-500/30 bg-rose-950/20 px-5 py-6 text-center">
            <AlertCircle className="h-5 w-5 text-rose-400" />
            <div className="space-y-1 max-w-lg">
              <p className="text-sm font-medium text-rose-200">
                No se pudo obtener respuesta en vivo de la Agencia Nacional de Minería
              </p>
              <p className="text-xs text-rose-300/80">{error}</p>
            </div>
            <button
              type="button"
              onClick={() => void fetchOfficialStats()}
              className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-xs font-medium text-rose-100 hover:bg-rose-900/40 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reintentar conexión ANM</span>
            </button>
          </div>
        )}

        {showEmptyDrafts && (
          <div className="flex min-h-[220px] flex-col items-center justify-center gap-1.5 text-center">
            <p className="text-sm font-medium text-slate-300">
              Aún no hay borradores locales para graficar
            </p>
            <p className="text-xs text-slate-500 max-w-md">
              Genera un reporte ANM para visualizar la distribución real de tus expedientes entre
              estados legales, o vuelve a <span className="text-slate-300">Entidad ANM</span> para
              inspeccionar las cifras oficiales en vivo.
            </p>
          </div>
        )}

        {showChart && (
          <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
            {/* Donut Chart */}
            <div className="relative h-[270px] w-full lg:col-span-5">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius="62%"
                    outerRadius="86%"
                    paddingAngle={chartData.length > 1 ? 2 : 0}
                    stroke="#0f141c"
                    strokeWidth={2}
                    onMouseEnter={(_, index) => setActiveIndex(index)}
                    onMouseLeave={() => setActiveIndex(null)}
                    onClick={(_, index) => {
                      const datum = chartData[index];
                      if (datum) handleSliceClick(datum);
                    }}
                  >
                    {chartData.map((entry, idx) => {
                      const isActiveDraft =
                        lens === "borradores" &&
                        activeLegalFilter !== "todos" &&
                        entry.legalStatus === activeLegalFilter;
                      const isDimmed =
                        (activeIndex !== null && activeIndex !== idx) ||
                        (lens === "borradores" &&
                          activeLegalFilter !== "todos" &&
                          !isActiveDraft);

                      return (
                        <Cell
                          key={entry.id}
                          fill={entry.color}
                          fillOpacity={isDimmed ? 0.35 : 1}
                          className={
                            lens === "borradores" ||
                            (lens === "departamentos" && onSelectDepartment)
                              ? "cursor-pointer outline-none"
                              : "outline-none"
                          }
                        />
                      );
                    })}
                  </Pie>
                  <Tooltip content={<ChartTooltip total={totalValue} />} />
                </PieChart>
              </ResponsiveContainer>

              {/* Center Metric */}
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-8">
                <span className="font-mono text-2xl font-semibold tracking-tight text-slate-100 tabular-nums">
                  {activeIndex !== null && chartData[activeIndex]
                    ? NUMBER_FORMAT.format(chartData[activeIndex].value)
                    : NUMBER_FORMAT.format(totalValue)}
                </span>
                <span className="mt-0.5 text-[11px] text-slate-400 line-clamp-1 max-w-[140px]">
                  {activeIndex !== null && chartData[activeIndex]
                    ? formatPct(chartData[activeIndex].value, totalValue)
                    : centerLabel}
                </span>
              </div>
            </div>

            {/* Tabular Interactive Legend */}
            <div className="lg:col-span-7 space-y-2">
              <div className="grid grid-cols-[1fr_auto_auto] gap-3 border-b border-[#1e2633] pb-2 text-[11px] font-medium text-slate-500">
                <span>Categoría</span>
                <span className="text-right">Registros</span>
                <span className="w-14 text-right">%</span>
              </div>

              <div className="divide-y divide-[#1e2633]/70">
                {chartData.map((entry, idx) => {
                  const isInteractive =
                    lens === "borradores" ||
                    (lens === "departamentos" && Boolean(onSelectDepartment));
                  const isSelectedDraft =
                    lens === "borradores" &&
                    activeLegalFilter !== "todos" &&
                    entry.legalStatus === activeLegalFilter;
                  const isHovered = activeIndex === idx;

                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseLeave={() => setActiveIndex(null)}
                      onClick={() => handleSliceClick(entry)}
                      className={`grid w-full grid-cols-[1fr_auto_auto] items-center gap-3 py-2 text-left transition-colors ${
                        isInteractive ? "cursor-pointer" : "cursor-default"
                      } ${
                        isHovered || isSelectedDraft
                          ? "bg-[#141a24] px-2 -mx-2 rounded"
                          : ""
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-sm"
                          style={{ backgroundColor: entry.color }}
                        />
                        <span
                          className={`truncate text-xs ${
                            isSelectedDraft
                              ? "font-semibold text-amber-300"
                              : "text-slate-200"
                          }`}
                          title={entry.name}
                        >
                          {entry.name}
                        </span>
                      </span>
                      <span className="font-mono text-xs font-medium text-slate-100 tabular-nums">
                        {NUMBER_FORMAT.format(entry.value)}
                      </span>
                      <span className="w-14 text-right font-mono text-xs text-slate-400 tabular-nums">
                        {formatPct(entry.value, totalValue)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {lens === "borradores" && activeLegalFilter !== "todos" && (
                <div className="flex items-center justify-between pt-2 text-[11px] text-amber-300">
                  <span>
                    Filtro cruzado activo en historial:{" "}
                    <strong className="font-medium">{activeLegalFilter}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectLegalStatus("todos")}
                    className="underline underline-offset-2 hover:text-amber-200 cursor-pointer"
                  >
                    Quitar filtro
                  </button>
                </div>
              )}

              {lens === "departamentos" && onSelectDepartment && lastSelectedDept && (
                <p className="pt-2 text-[11px] text-emerald-400">
                  Departamento <span className="font-medium">{lastSelectedDept}</span> cargado en
                  el formulario de expediente.
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Official Source Attribution Footer */}
      {stats && (
        <div className="flex flex-col gap-2.5 border-t border-[#1e2633] bg-[#0b0f15] px-5 py-3 text-[11px] text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <p>
              Fuente en vivo:{" "}
              <span className="font-medium text-slate-200">{stats.entity}</span>{" "}
              (<span className="font-mono text-slate-300">{stats.portalHost}</span>)
              <span className="mx-1.5 text-slate-600">·</span>
              <span className="font-mono tabular-nums">
                {formatTimestamp(stats.fetchedAt)}
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {stats.sources.map((src) => {
                if (!isSafeHttpUrl(src.portalUrl)) return null;
                return (
                  <a
                    key={src.datasetId}
                    href={src.portalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={src.name}
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-amber-400/90 hover:text-amber-300 hover:underline underline-offset-2"
                  >
                    <span>{src.datasetId}</span>
                    <span className="text-slate-500 tabular-nums">
                      ({NUMBER_FORMAT.format(src.recordCount)})
                    </span>
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
