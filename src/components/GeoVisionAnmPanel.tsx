import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  ExternalLink,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
} from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { GeoAnmRecord, GeoAnmResponse } from "../types/lumina";
import { isSafeHttpUrl } from "../utils/secretScanner";

interface GeoVisionAnmPanelProps {
  onSendToAnmReport?: (prefill: {
    tituloMinero: string;
    operador: string;
    departamento: string;
    municipio: string;
    mineral: string;
  }) => void;
}

const NUMBER_FORMAT = new Intl.NumberFormat("es-CO");

function formatTitleCase(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\b\p{L}/gu, (ch) => ch.toUpperCase());
}

interface BarTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: { name: string; count: number } }>;
}

function DeptTooltip({ active, payload }: BarTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 shadow-xl text-xs">
      <p className="font-medium text-slate-100">{formatTitleCase(item.name)}</p>
      <p className="mt-1 font-mono text-amber-400 tabular-nums">
        {NUMBER_FORMAT.format(item.count)} registros
      </p>
    </div>
  );
}

export default function GeoVisionAnmPanel({ onSendToAnmReport }: GeoVisionAnmPanelProps) {
  const [datasetKey, setDatasetKey] = useState<"titulos" | "are">("titulos");
  const [selectedDept, setSelectedDept] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [data, setData] = useState<GeoAnmResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadGeoData = useCallback(
    async (ds: "titulos" | "are", dept: string) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ dataset: ds, limit: "30" });
        if (dept) params.set("departamento", dept);
        const res = await fetch(`/api/oracle/geo-anm?${params.toString()}`, {
          method: "GET",
          headers: { Accept: "application/json" },
        });
        const body = (await res.json()) as GeoAnmResponse & { message?: string };
        if (!res.ok) {
          setData(null);
          setError(body.message ?? `Error HTTP ${res.status} al consultar Geo-Visión ANM.`);
          return;
        }
        setData(body);
      } catch (err) {
        setData(null);
        setError(
          err instanceof Error
            ? err.message
            : "No fue posible consultar los datos territoriales de la ANM.",
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadGeoData(datasetKey, selectedDept);
  }, [datasetKey, selectedDept, loadGeoData]);

  const filteredRecords = useMemo<GeoAnmRecord[]>(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data.records;
    return data.records.filter(
      (r) =>
        r.codigoExpediente.toLowerCase().includes(q) ||
        r.titular.toLowerCase().includes(q) ||
        r.municipio.toLowerCase().includes(q) ||
        r.departamento.toLowerCase().includes(q) ||
        r.mineral.toLowerCase().includes(q) ||
        r.codigoDane.toLowerCase().includes(q),
    );
  }, [data, searchQuery]);

  const chartDepts = useMemo(
    () =>
      (data?.departments ?? []).slice(0, 10).map((d) => ({
        ...d,
        shortLabel:
          d.name.length > 14 ? `${formatTitleCase(d.name).slice(0, 13)}…` : formatTitleCase(d.name),
      })),
    [data],
  );

  return (
    <div className="space-y-6">
      {/* Controls & Dataset Switcher */}
      <section className="rounded-lg border border-[#1e2633] bg-[#0f141c] overflow-hidden">
        <div className="flex flex-col gap-4 border-b border-[#1e2633] px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-amber-400" />
              <span>Geo-Visión ANM (datos territoriales reales)</span>
            </h2>
            <p className="text-xs text-slate-400">
              Departamentos, municipios, códigos DANE, minerales y expedientes oficiales leídos en
              vivo desde <span className="font-mono text-slate-300">www.datos.gov.co</span>. Sin
              coordenadas inventadas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Fuente territorial ANM"
              className="flex rounded-md border border-[#1e2633] bg-[#090c10] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={datasetKey === "titulos"}
                onClick={() => {
                  setDatasetKey("titulos");
                  setSelectedDept("");
                }}
                className={`rounded px-2.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  datasetKey === "titulos"
                    ? "bg-[#1e2633] text-amber-400"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                RUCOM Títulos (42ha-fhvj)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={datasetKey === "are"}
                onClick={() => {
                  setDatasetKey("are");
                  setSelectedDept("");
                }}
                className={`rounded px-2.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  datasetKey === "are"
                    ? "bg-[#1e2633] text-amber-400"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Áreas Reserva (f385-sqmw)
              </button>
            </div>

            <button
              type="button"
              onClick={() => void loadGeoData(datasetKey, selectedDept)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3446] bg-[#141a24] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Sincronizar</span>
            </button>
          </div>
        </div>

        {/* Honest Map Layer Boundary */}
        <div className="border-b border-[#1e2633] bg-[#12161e] px-5 py-2.5 text-[11px] text-slate-300">
          La capa satelital interactiva de Google Maps permanecerá inactiva hasta que confirmes la
          configuración de clave en el cuadro de diálogo de Google Maps. Mientras tanto, toda la
          auditoría territorial opera con códigos DANE y municipios oficiales de la ANM.
        </div>

        <div className="p-5 space-y-5">
          {loading && (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 text-center">
              <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
              <p className="text-xs text-slate-300">
                Consultando municipios, DANE y expedientes en vivo desde la ANM...
              </p>
            </div>
          )}

          {!loading && error && (
            <div className="rounded-md border border-rose-500/30 bg-rose-950/20 p-4 flex items-start gap-3">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1.5 text-xs">
                <p className="font-medium text-rose-200">
                  No fue posible cargar los datos territoriales ANM
                </p>
                <p className="text-rose-300/80">{error}</p>
              </div>
            </div>
          )}

          {!loading && data && (
            <>
              <div className="grid gap-6 lg:grid-cols-12">
                {/* Department Concentration Chart */}
                <div className="lg:col-span-7 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-200">
                      Concentración por departamento (clic para filtrar)
                    </h3>
                    {selectedDept && (
                      <button
                        type="button"
                        onClick={() => setSelectedDept("")}
                        className="text-[11px] text-amber-400 hover:text-amber-300 cursor-pointer"
                      >
                        Ver todos
                      </button>
                    )}
                  </div>

                  <div className="h-[260px] w-full rounded-md border border-[#1e2633] bg-[#090c10] p-3">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={chartDepts}
                        layout="vertical"
                        margin={{ top: 4, right: 18, left: 6, bottom: 4 }}
                      >
                        <XAxis
                          type="number"
                          tick={{ fill: "#64748b", fontSize: 10 }}
                          axisLine={{ stroke: "#1e2633" }}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="shortLabel"
                          width={108}
                          tick={{ fill: "#cbd5e1", fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip content={<DeptTooltip />} />
                        <Bar
                          dataKey="count"
                          radius={[0, 3, 3, 0]}
                          onClick={(entry) => {
                            const name = (entry as unknown as { name?: string })?.name;
                            if (name) {
                              setSelectedDept((prev) => (prev === name ? "" : name));
                            }
                          }}
                        >
                          {chartDepts.map((dept) => {
                            const isSelected = selectedDept === dept.name;
                            const dimmed = selectedDept !== "" && !isSelected;
                            return (
                              <Cell
                                key={dept.name}
                                fill={isSelected ? "#10b981" : "#d97706"}
                                fillOpacity={dimmed ? 0.35 : 0.95}
                                className="cursor-pointer"
                              />
                            );
                          })}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Top Minerals Breakdown */}
                <div className="lg:col-span-5 space-y-2">
                  <h3 className="text-xs font-semibold text-slate-200">
                    Principales minerales{" "}
                    {selectedDept ? `en ${formatTitleCase(selectedDept)}` : "en Colombia"}
                  </h3>
                  <div className="rounded-md border border-[#1e2633] bg-[#090c10] divide-y divide-[#1e2633]/70">
                    {data.topMinerals.map((m) => (
                      <div
                        key={m.name}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <span className="truncate text-slate-200" title={m.name}>
                          {formatTitleCase(m.name)}
                        </span>
                        <span className="font-mono font-medium text-amber-400 tabular-nums shrink-0">
                          {NUMBER_FORMAT.format(m.count)}
                        </span>
                      </div>
                    ))}
                  </div>
                  {isSafeHttpUrl(data.portalUrl) && (
                    <a
                      href={data.portalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-[11px] font-mono text-amber-400 hover:text-amber-300"
                    >
                      <span>Fuente oficial {data.datasetId}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>

              {/* Searchable Municipal Records Table */}
              <div className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs font-medium text-slate-200">
                    Expedientes oficiales sincronizados ({filteredRecords.length} mostrados)
                  </p>
                  <div className="relative w-full sm:w-80">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar expediente, titular, DANE o municipio..."
                      className="w-full rounded-md border border-[#2a3446] bg-[#090c10] pl-8 pr-3 py-1.5 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto rounded-md border border-[#1e2633]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#0b0f15] border-b border-[#1e2633] text-slate-400">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Expediente</th>
                        <th className="py-2.5 px-3 font-medium">Titular / Persona</th>
                        <th className="py-2.5 px-3 font-medium">Municipio / Dpto.</th>
                        <th className="py-2.5 px-3 font-medium">DANE</th>
                        <th className="py-2.5 px-3 font-medium">Mineral</th>
                        {onSendToAnmReport && (
                          <th className="py-2.5 px-3 font-medium text-right">Acción</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1e2633]/80">
                      {filteredRecords.map((rec, idx) => (
                        <tr
                          key={`${rec.codigoExpediente}-${rec.codigoDane}-${idx}`}
                          className="hover:bg-[#121822] transition-colors"
                        >
                          <td className="py-2.5 px-3 font-mono text-amber-300 whitespace-nowrap">
                            {rec.codigoExpediente}
                          </td>
                          <td className="py-2.5 px-3 text-slate-200 max-w-[210px] truncate" title={rec.titular}>
                            {rec.titular}
                          </td>
                          <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                            {formatTitleCase(rec.municipio)}, {formatTitleCase(rec.departamento)}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-400 tabular-nums">
                            {rec.codigoDane}
                          </td>
                          <td className="py-2.5 px-3 text-slate-300 max-w-[190px] truncate" title={rec.mineral}>
                            {formatTitleCase(rec.mineral)}
                          </td>
                          {onSendToAnmReport && (
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  onSendToAnmReport({
                                    tituloMinero: rec.codigoExpediente,
                                    operador: rec.titular,
                                    departamento: formatTitleCase(rec.departamento),
                                    municipio: formatTitleCase(rec.municipio),
                                    mineral: formatTitleCase(rec.mineral),
                                  })
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
                              >
                                <span>Auditar en ANM</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                      {filteredRecords.length === 0 && (
                        <tr>
                          <td
                            colSpan={onSendToAnmReport ? 6 : 5}
                            className="py-6 text-center text-slate-500"
                          >
                            No hay expedientes que coincidan con la búsqueda actual.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
