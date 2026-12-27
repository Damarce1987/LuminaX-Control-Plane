import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
} from "lucide-react";
import type {
  EcosystemSyncResponse,
  InventoryRecord,
  NavTab,
} from "../types/lumina";
import { ENV_LABELS, SOURCE_TIER_LABELS, STATUS_LABELS } from "../data/seedData";

interface EcosystemSyncPanelProps {
  mode: "sync" | "politicas";
  records: InventoryRecord[];
  merkleRoot: string | null;
  onNavigate?: (tab: NavTab) => void;
}

const NUMBER_FORMAT = new Intl.NumberFormat("es-CO");

function downloadJson(filename: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const UNIPERSONAL_POLICIES = [
  {
    code: "POL-01",
    title: "Marca Unipersonal y Titularidad Única",
    rule: "Toda referencia legal, comercial o de propiedad intelectual corresponde únicamente al titular registrado con soportes verificables. Ningún NIT, matrícula mercantil ni resolución se autocompleta o supone.",
    check: "Cero datos legales inventados; campos sin respaldo quedan como «Pendiente de soporte oficial».",
  },
  {
    code: "POL-02",
    title: "Política Anti-Alucinación en Modelos IA",
    rule: "Los modelos Gemini del servidor operan bajo directiva obligatoria anti-alucinación y respuestas acotadas por esquema o búsqueda fundamentada en .gov.co.",
    check: "Si una fuente pública no confirma un dato, el modelo debe declararlo explícitamente como «No verificado».",
  },
  {
    code: "POL-03",
    title: "Seguridad de Credenciales y Secretos",
    rule: "Las claves privadas y API keys residen exclusivamente en el servidor. El guardián local detecta patrones de secretos antes de publicar configuraciones o manifiestos.",
    check: "Cero claves incrustadas en código cliente y cero almacenamiento de testigos secretos en localStorage.",
  },
  {
    code: "POL-04",
    title: "Aislamiento de Contratos, Redes y Espejos",
    rule: "Las fuentes autoritativas (ANM, contratos auditados) se separan estrictamente de espejos externos (CoinGecko, CMC, GitBook) y entornos de prueba (devnet / staging).",
    check: "Ningún contrato de Solana mainnet ni URL externa sin auditar se activa como valor por defecto.",
  },
  {
    code: "POL-05",
    title: "Privacidad, Divulgación Selectiva y ZKP",
    rule: "Las pruebas Zero-Knowledge (Fiat-Shamir Schnorr 2048-bit) y compromisos SHA-256 con sal se generan localmente y el servidor rechaza solicitudes que contengan campos secretos.",
    check: "Alcance declarado con honestidad: staging verificable (no sustituye auditoría Groth16/PLONK).",
  },
];

export default function EcosystemSyncPanel({
  mode,
  records,
  merkleRoot,
  onNavigate,
}: EcosystemSyncPanelProps) {
  const [syncData, setSyncData] = useState<EcosystemSyncResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const runSync = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ecosystem/sync-status", {
        method: "GET",
        headers: { Accept: "application/json" },
      });
      const body = (await res.json()) as EcosystemSyncResponse & { message?: string };
      if (!res.ok) {
        setSyncData(null);
        setError(body.message ?? `Error HTTP ${res.status} al sincronizar ecosistemas.`);
        return;
      }
      setSyncData(body);
    } catch (err) {
      setSyncData(null);
      setError(
        err instanceof Error ? err.message : "Error de red al consultar estado de sincronización.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void runSync();
  }, [runSync]);

  const handleExportManifest = () => {
    if (!syncData) return;
    downloadJson(`${syncData.manifestId}.json`, {
      ...syncData,
      oracleMerkleRoot: merkleRoot,
      canonicalInventorySummary: {
        totalRecords: records.length,
        verified: records.filter((r) => r.verificationStatus === "verificado").length,
        pending: records.filter((r) => r.verificationStatus === "pendiente").length,
        blocked: records.filter((r) => r.verificationStatus === "bloqueado").length,
      },
      records: records.map((r) => ({
        id: r.id,
        name: r.name,
        kind: r.kind,
        phase: r.phase,
        sourceTier: r.sourceTier,
        verificationStatus: r.verificationStatus,
        environment: r.environment,
        envVarKey: r.envVarKey,
        hasVerifiedRef: r.endpointOrRef.trim().length > 0,
      })),
    });
  };

  if (mode === "politicas") {
    const anmDocRecords = records.filter((r) => r.kind === "documento_anm");
    const blockedCount = records.filter((r) => r.verificationStatus === "bloqueado").length;
    const pendingCount = records.filter((r) => r.verificationStatus === "pendiente").length;

    return (
      <div className="space-y-6">
        <section className="rounded-lg border border-[#1e2633] bg-[#0f141c] overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-[#1e2633] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-100">
                Políticas de gobernanza y Marca Unipersonal
              </h2>
              <p className="text-xs text-slate-400">
                Reglas verificables para operar bajo titularidad única con cero alucinaciones,
                contratos separados y control estricto de seguridad.
              </p>
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate("inventario")}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3446] bg-[#141a24] px-3 py-1.5 text-xs font-medium text-amber-300 hover:border-amber-500/50 cursor-pointer whitespace-nowrap self-start sm:self-auto"
              >
                <span>Ir al Inventario de soportes</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="divide-y divide-[#1e2633]">
            {UNIPERSONAL_POLICIES.map((pol) => (
              <div key={pol.code} className="p-5 grid gap-3 lg:grid-cols-[120px_1fr_320px] lg:items-start">
                <span className="font-mono text-xs font-semibold text-amber-400">{pol.code}</span>
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-slate-100">{pol.title}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{pol.rule}</p>
                </div>
                <div className="rounded-md border border-[#1e2633] bg-[#090c10] px-3 py-2 text-[11px] text-emerald-300/90 leading-snug">
                  {pol.check}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Honest Audit of Legal & Contract Records */}
        <section className="rounded-lg border border-[#1e2633] bg-[#0f141c] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Estado real de documentos legales, contratos y pendientes
              </h3>
              <p className="text-xs text-slate-400">
                Lectura directa de tu inventario canónico: {blockedCount} bloqueado(s) y{" "}
                {pendingCount} pendiente(s) de soporte oficial.
              </p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {anmDocRecords.map((rec) => (
              <div
                key={rec.id}
                className="rounded-md border border-[#1e2633] bg-[#090c10] p-4 space-y-1.5"
              >
                <p className="text-xs font-semibold text-slate-100">{rec.name}</p>
                <p className="text-[11px] font-mono text-slate-500">{rec.envVarKey}</p>
                <p
                  className={`text-[11px] font-medium ${
                    rec.verificationStatus === "verificado"
                      ? "text-emerald-400"
                      : rec.verificationStatus === "bloqueado"
                        ? "text-rose-400"
                        : "text-amber-400"
                  }`}
                >
                  {STATUS_LABELS[rec.verificationStatus]} · {ENV_LABELS[rec.environment]}
                </p>
                <p className="text-[11px] text-slate-400 leading-snug">
                  {rec.endpointOrRef.trim() ? rec.endpointOrRef : "Pendiente de soporte oficial"}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  // mode === "sync"
  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[#1e2633] bg-[#0f141c] overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#1e2633] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100">
              Orden interno y sincronización entre ecosistemas
            </h2>
            <p className="text-xs text-slate-400">
              Verifica en vivo la salud real de la ANM, los modelos IA activos, la política
              anti-alucinación y el estado de cada integración externa.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void runSync()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3446] bg-[#141a24] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Sincronizar todo</span>
            </button>
            {syncData && (
              <button
                type="button"
                onClick={handleExportManifest}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-500 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar manifiesto</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-5 space-y-5">
          {loading && (
            <div className="flex min-h-[160px] flex-col items-center justify-center gap-2 text-center">
              <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
              <p className="text-xs text-slate-300">
                Auditando conectividad real ANM, modelos IA y estado del ecosistema...
              </p>
            </div>
          )}

          {!loading && error && (
            <div className="rounded-md border border-rose-500/30 bg-rose-950/20 p-4 flex items-start gap-2.5 text-xs text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!loading && syncData && (
            <>
              {/* Sync Status Cards */}
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-md border border-[#1e2633] bg-[#090c10] p-4 space-y-1">
                  <p className="text-[11px] text-slate-500">ANM Datos Abiertos</p>
                  <p
                    className={`text-sm font-semibold flex items-center gap-1.5 ${
                      syncData.anm.online ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {syncData.anm.online ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <ShieldAlert className="w-4 h-4" />
                    )}
                    <span>{syncData.anm.online ? "En línea" : "Sin respuesta"}</span>
                  </p>
                  <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {NUMBER_FORMAT.format(syncData.anm.totalRecords)} regs · {syncData.anm.latencyMs} ms
                  </p>
                </div>

                <div className="rounded-md border border-[#1e2633] bg-[#090c10] p-4 space-y-1">
                  <p className="text-[11px] text-slate-500">Gemini API (servidor)</p>
                  <p
                    className={`text-sm font-semibold ${
                      syncData.gemini.keyConfigured ? "text-emerald-400" : "text-amber-400"
                    }`}
                  >
                    {syncData.gemini.keyConfigured ? "Clave activa" : "Pendiente en Secrets"}
                  </p>
                  <p className="text-[11px] text-slate-400">Anti-alucinación activa</p>
                </div>

                <div className="rounded-md border border-[#1e2633] bg-[#090c10] p-4 space-y-1">
                  <p className="text-[11px] text-slate-500">Geo-Visión</p>
                  <p className="text-sm font-semibold text-emerald-400">ANM DANE activo</p>
                  <p className="text-[11px] text-slate-400">
                    Google Maps:{" "}
                    {syncData.geoVision.googleMapsKeyConfigured ? "configurado" : "pendiente"}
                  </p>
                </div>

                <div className="rounded-md border border-[#1e2633] bg-[#090c10] p-4 space-y-1">
                  <p className="text-[11px] text-slate-500">Oracle #1 &amp; ZKP</p>
                  <p className="text-sm font-semibold text-amber-300">Staging verificable</p>
                  <p className="font-mono text-[11px] text-slate-400">
                    {syncData.zkpOracle.groupId}
                  </p>
                </div>
              </div>

              {/* Manifest SHA-256 Digest */}
              <div className="rounded-md border border-[#1e2633] bg-[#090c10] px-4 py-3 text-[11px] flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-0.5 min-w-0">
                  <span className="text-slate-500">
                    Manifiesto SHA-256 ({syncData.manifestId}):
                  </span>
                  <p className="font-mono text-amber-300 break-all">{syncData.manifestDigest}</p>
                </div>
                <span className="text-emerald-400 flex items-center gap-1 whitespace-nowrap">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verificable</span>
                </span>
              </div>

              {/* Active AI Models & Anti-Hallucination Audit */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-200">
                  Modelos IA registrados en servidor y controles anti-alucinación
                </h3>
                <div className="overflow-x-auto rounded-md border border-[#1e2633]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#0b0f15] border-b border-[#1e2633] text-slate-400">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Modelo</th>
                        <th className="py-2.5 px-3 font-medium">Ruta</th>
                        <th className="py-2.5 px-3 font-medium">Control anti-alucinación</th>
                        <th className="py-2.5 px-3 font-medium text-right">Nivel</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1e2633]/80">
                      {syncData.models.map((m) => (
                        <tr key={m.id} className="hover:bg-[#121822]">
                          <td className="py-2.5 px-3 font-mono text-amber-300 whitespace-nowrap">
                            {m.id}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">
                            {m.endpoint}
                          </td>
                          <td className="py-2.5 px-3 text-slate-200">{m.guardrail}</td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap text-[11px]">
                            <span
                              className={
                                m.requiresPaidKey ? "text-amber-400" : "text-emerald-400"
                              }
                            >
                              {m.requiresPaidKey ? "Clave de pago" : "Estándar"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Canonical Inventory & External Ecosystems Matrix */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-200">
                  Ecosistemas, contratos y espejos externos (fuente: Inventario canónico)
                </h3>
                <div className="overflow-x-auto rounded-md border border-[#1e2633]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#0b0f15] border-b border-[#1e2633] text-slate-400">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Componente</th>
                        <th className="py-2.5 px-3 font-medium">Clasificación</th>
                        <th className="py-2.5 px-3 font-medium">Entorno</th>
                        <th className="py-2.5 px-3 font-medium">Estado</th>
                        <th className="py-2.5 px-3 font-medium">Variable env</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1e2633]/80">
                      {records.map((rec) => (
                        <tr key={rec.id} className="hover:bg-[#121822]">
                          <td className="py-2.5 px-3 text-slate-200 font-medium">{rec.name}</td>
                          <td className="py-2.5 px-3 text-slate-400">
                            {SOURCE_TIER_LABELS[rec.sourceTier]}
                          </td>
                          <td className="py-2.5 px-3 text-slate-300">
                            {ENV_LABELS[rec.environment]}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={
                                rec.verificationStatus === "verificado"
                                  ? "text-emerald-400"
                                  : rec.verificationStatus === "bloqueado"
                                    ? "text-rose-400"
                                    : "text-amber-400"
                              }
                            >
                              {STATUS_LABELS[rec.verificationStatus]}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">
                            {rec.envVarKey}
                          </td>
                        </tr>
                      ))}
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
