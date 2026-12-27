import { useMemo, useState } from "react";
import {
  Search,
  Download,
  ShieldCheck,
  ShieldAlert,
  ExternalLink,
  Trash2,
  Pencil,
  KeyRound,
  RotateCcw,
} from "lucide-react";
import {
  ENV_LABELS,
  RECORD_KIND_LABELS,
  SOURCE_TIER_LABELS,
  STATUS_LABELS,
} from "../data/seedData";
import type { InventoryRecord, SecretFinding, VerificationStatus } from "../types/lumina";
import { isSafeHttpUrl, scanTextForSecrets } from "../utils/secretScanner";

interface InventoryViewProps {
  records: InventoryRecord[];
  initialPhaseFilter?: number;
  initialStatusFilter?: VerificationStatus | "todos";
  onEdit: (record: InventoryRecord) => void;
  onDelete: (id: string) => void;
  onCycleStatus: (id: string) => void;
  onSendToEvaluator: (record: InventoryRecord) => void;
  onResetDefaults: () => void;
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

const STATUS_STYLE: Record<VerificationStatus, string> = {
  verificado: "text-emerald-400",
  pendiente: "text-amber-400",
  bloqueado: "text-rose-400",
};

const STATUS_PREFIX: Record<VerificationStatus, string> = {
  verificado: "✓",
  pendiente: "▲",
  bloqueado: "✕",
};

export default function InventoryView({
  records,
  initialPhaseFilter,
  initialStatusFilter = "todos",
  onEdit,
  onDelete,
  onCycleStatus,
  onSendToEvaluator,
  onResetDefaults,
}: InventoryViewProps) {
  const [search, setSearch] = useState("");
  const [phaseFilter, setPhaseFilter] = useState<string>(
    initialPhaseFilter ? String(initialPhaseFilter) : "todas",
  );
  const [statusFilter, setStatusFilter] = useState<VerificationStatus | "todos">(initialStatusFilter);
  const [envFilter, setEnvFilter] = useState<string>("todos");

  // Local client-only secret scanner state (never sent to server or saved)
  const [showScanner, setShowScanner] = useState(false);
  const [scanInput, setScanInput] = useState("");
  const [findings, setFindings] = useState<SecretFinding[] | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((rec) => {
      if (phaseFilter !== "todas" && String(rec.phase) !== phaseFilter) return false;
      if (statusFilter !== "todos" && rec.verificationStatus !== statusFilter) return false;
      if (envFilter !== "todos" && rec.environment !== envFilter) return false;
      if (!q) return true;
      return (
        rec.name.toLowerCase().includes(q) ||
        rec.owner.toLowerCase().includes(q) ||
        rec.envVarKey.toLowerCase().includes(q) ||
        rec.endpointOrRef.toLowerCase().includes(q) ||
        rec.notes.toLowerCase().includes(q)
      );
    });
  }, [records, search, phaseFilter, statusFilter, envFilter]);

  const handleExportEnv = () => {
    const uniqueVars = Array.from(new Set(records.map((r) => r.envVarKey).filter(Boolean))).sort();
    const lines = [
      "# LuminaX Control Plane — Plantilla de configuración por entorno",
      "# NO escribas secretos ni URLs sin verificar directamente en el código.",
      "",
      ...uniqueVars.map((key) => `${key}=""`),
      "",
    ];
    downloadFile("luminax.env.example", lines.join("\n"), "text/plain;charset=utf-8");
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      schema: "luminax-control-plane-v1",
      records,
    };
    downloadFile("luminax-inventory.json", JSON.stringify(payload, null, 2), "application/json");
  };

  const handleRunScan = () => {
    setFindings(scanTextForSecrets(scanInput));
  };

  const handleClearScanner = () => {
    setScanInput("");
    setFindings(null);
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header & Exports */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            Inventario canónico del ecosistema
          </h1>
          <p className="text-sm text-slate-400">
            Separa fuentes autoritativas de espejos externos y mantiene bloqueados los enlaces o
            contratos pendientes de verificación.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowScanner((v) => !v)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 border border-[#2a3446] bg-[#141a24] rounded-md hover:bg-[#1a2230] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5 text-amber-400" />
            <span>{showScanner ? "Ocultar escáner" : "Escáner de secretos"}</span>
          </button>
          <button
            type="button"
            onClick={handleExportEnv}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 border border-[#2a3446] bg-[#141a24] rounded-md hover:bg-[#1a2230] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar .env.example</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 border border-[#2a3446] bg-[#141a24] rounded-md hover:bg-[#1a2230] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar JSON</span>
          </button>
        </div>
      </div>

      {/* Local Secret Scanner Panel (Phase 4) */}
      {showScanner && (
        <section className="border border-[#1e2633] bg-[#0f141c] rounded-lg p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-100">
                Escáner local de secretos y credenciales
              </h2>
              <p className="text-xs text-slate-400">
                Todo el análisis ocurre únicamente en memoria dentro de tu navegador. Ningún texto
                pegado aquí se envía al servidor ni se guarda.
              </p>
            </div>
            <button
              type="button"
              onClick={handleClearScanner}
              className="text-xs text-slate-400 hover:text-slate-200 whitespace-nowrap cursor-pointer"
            >
              Limpiar
            </button>
          </div>

          <textarea
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            placeholder="Pega un archivo .env, snippet de configuración o documento antes de publicarlo para detectar posibles llaves expuestas..."
            rows={4}
            className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3.5 py-2.5 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
          />

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleRunScan}
              disabled={!scanInput.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-amber-600 text-slate-950 rounded-md hover:bg-amber-500 disabled:opacity-40 transition-colors cursor-pointer"
            >
              <span>Analizar texto</span>
            </button>
          </div>

          {findings !== null && (
            <div className="pt-2 border-t border-[#1e2633]">
              {findings.length === 0 ? (
                <div className="flex items-center gap-2 text-sm text-emerald-400">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>No se detectaron patrones de credenciales expuestas en el fragmento.</span>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-sm text-rose-400">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>
                      Se encontraron {findings.length}{" "}
                      {findings.length === 1 ? "posible credencial" : "posibles credenciales"} que
                      debes rotar o retirar.
                    </span>
                  </div>
                  <div className="divide-y divide-[#1e2633] border border-[#1e2633] rounded-md bg-[#090c10]">
                    {findings.map((f, idx) => (
                      <div key={`${f.ruleName}-${f.line}-${idx}`} className="p-3.5 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-rose-400">
                            {f.severity === "critica" ? "Crítica" : f.severity === "alta" ? "Alta" : "Media"}
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="text-slate-200 font-medium">{f.ruleName}</span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="font-mono text-slate-400 tabular-nums">Línea {f.line}</span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="font-mono text-slate-300">{f.preview}</span>
                        </div>
                        <p className="text-xs text-slate-400">{f.guidance}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, responsable, variable o referencia..."
            className="w-full rounded-md border border-[#1e2633] bg-[#0f141c] pl-9 pr-3 py-2 text-sm text-slate-200 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#0f141c] border border-[#1e2633] rounded-md">
            {(["todos", "verificado", "pendiente", "bloqueado"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === st
                    ? "bg-[#1e2633] text-slate-100"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {st === "todos" ? "Todos" : st === "verificado" ? "Verificados" : st === "pendiente" ? "Pendientes" : "Bloqueados"}
              </button>
            ))}
          </div>

          <select
            aria-label="Filtrar por fase"
            value={phaseFilter}
            onChange={(e) => setPhaseFilter(e.target.value)}
            className="rounded-md border border-[#1e2633] bg-[#0f141c] px-3 py-1.5 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
          >
            <option value="todas">Todas las fases</option>
            <option value="1">Fase 1: Control plane</option>
            <option value="2">Fase 2: Repositorios</option>
            <option value="3">Fase 3: Plataforma</option>
            <option value="4">Fase 4: Integraciones</option>
            <option value="5">Fase 5: Blockchain &amp; RWA</option>
          </select>

          <select
            aria-label="Filtrar por entorno"
            value={envFilter}
            onChange={(e) => setEnvFilter(e.target.value)}
            className="rounded-md border border-[#1e2633] bg-[#0f141c] px-3 py-1.5 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
          >
            <option value="todos">Todos los entornos</option>
            <option value="produccion">Producción</option>
            <option value="staging">Staging</option>
            <option value="devnet">Devnet</option>
            <option value="local">Local</option>
            <option value="test-fixture">Test fixture</option>
          </select>
        </div>
      </div>

      {/* Data Table */}
      <div className="border border-[#1e2633] bg-[#0f141c] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[860px]">
            <thead>
              <tr className="border-b border-[#1e2633] text-xs text-slate-400 font-medium bg-[#121822]">
                <th className="py-3 px-4">Registro</th>
                <th className="py-3 px-4">Tipo / Fuente</th>
                <th className="py-3 px-4">Fase</th>
                <th className="py-3 px-4">Entorno</th>
                <th className="py-3 px-4">Variable / Referencia</th>
                <th className="py-3 px-4">Estado</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e2633] text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-slate-400">
                    No hay registros que coincidan con el filtro actual.
                  </td>
                </tr>
              ) : (
                filtered.map((rec) => {
                  const hasValidUrl = isSafeHttpUrl(rec.endpointOrRef);
                  return (
                    <tr key={rec.id} className="hover:bg-[#141a24] transition-colors align-top">
                      <td className="py-3.5 px-4 max-w-[260px]">
                        <p className="font-medium text-slate-100">{rec.name}</p>
                        <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">{rec.notes}</p>
                        <p className="text-xs text-slate-500 mt-1">Responsable: {rec.owner}</p>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <p className="text-xs text-slate-200">{RECORD_KIND_LABELS[rec.kind]}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {SOURCE_TIER_LABELS[rec.sourceTier]}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap font-mono text-xs text-slate-300 tabular-nums">
                        Fase {rec.phase}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-xs text-slate-300">
                        {ENV_LABELS[rec.environment]}
                      </td>
                      <td className="py-3.5 px-4 max-w-[220px]">
                        <p className="font-mono text-xs text-amber-300/90 break-all">
                          {rec.envVarKey || "—"}
                        </p>
                        {rec.endpointOrRef ? (
                          hasValidUrl ? (
                            <a
                              href={rec.endpointOrRef}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-amber-400 mt-0.5 break-all"
                            >
                              <span>{rec.endpointOrRef}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          ) : (
                            <p className="font-mono text-xs text-slate-400 mt-0.5 break-all">
                              {rec.endpointOrRef}
                            </p>
                          )
                        ) : (
                          <p className="text-xs text-slate-500 italic mt-0.5">
                            No registrado (sin default)
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onCycleStatus(rec.id)}
                          title="Clic para cambiar estado de verificación"
                          className={`text-xs font-medium cursor-pointer hover:underline ${
                            STATUS_STYLE[rec.verificationStatus]
                          }`}
                        >
                          <span aria-hidden="true" className="mr-1.5">
                            {STATUS_PREFIX[rec.verificationStatus]}
                          </span>
                          <span>{STATUS_LABELS[rec.verificationStatus]}</span>
                        </button>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSendToEvaluator(rec)}
                            className="px-2.5 py-1 text-xs text-slate-300 border border-[#2a3446] rounded hover:bg-[#1e2633] transition-colors cursor-pointer"
                          >
                            Evaluar
                          </button>
                          <button
                            type="button"
                            aria-label={`Editar ${rec.name}`}
                            onClick={() => onEdit(rec)}
                            className="p-1.5 text-slate-400 hover:text-slate-100 rounded hover:bg-[#1e2633] transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Eliminar ${rec.name}`}
                            onClick={() => onDelete(rec.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 rounded hover:bg-[#1e2633] transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span className="tabular-nums">
          Mostrando {filtered.length} de {records.length} registros · Guardado localmente en tu
          navegador
        </span>
        <button
          type="button"
          onClick={onResetDefaults}
          className="inline-flex items-center gap-1.5 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Restaurar plantilla inicial</span>
        </button>
      </div>
    </div>
  );
}
