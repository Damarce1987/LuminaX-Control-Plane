import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type {
  CommitmentVerifyApiResponse,
  InventoryRecord,
  NavTab,
  OracleDatasetLeaf,
  OracleSnapshotResponse,
  ZkpVerifyApiResponse,
} from "../types/lumina";
import { isSafeHttpUrl, scanTextForSecrets } from "../utils/secretScanner";
import {
  ZKP_GROUP_ID,
  computeAttributeCommitment,
  generateSchnorrProof,
  hashMerkleLeaf,
  verifyMerkleProof,
  type SchnorrProofBundle,
} from "../utils/zkpMath";
import GeoVisionAnmPanel from "./GeoVisionAnmPanel";
import EcosystemSyncPanel from "./EcosystemSyncPanel";
import IdentityZkpPanel from "./IdentityZkpPanel";

type OracleSubTab = "identidad" | "oracle" | "geovision" | "sync" | "politicas";

interface OracleZkpViewProps {
  records: InventoryRecord[];
  onNavigate?: (tab: NavTab) => void;
  onSendToAnmReport?: (prefill: {
    tituloMinero: string;
    operador: string;
    departamento: string;
    municipio: string;
    mineral: string;
  }) => void;
}

const NUMBER_FORMAT = new Intl.NumberFormat("es-CO");

async function browserSha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function browserRandomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function truncateHex(hex: string, head = 12, tail = 10): string {
  if (hex.length <= head + tail + 3) return hex;
  return `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(date);
}

function flipLastHexChar(hex: string): string {
  if (!hex) return "0";
  const last = hex.slice(-1).toLowerCase();
  const replacement = last === "a" ? "b" : "a";
  return hex.slice(0, -1) + replacement;
}

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function OracleZkpView({
  records,
  onNavigate,
  onSendToAnmReport,
}: OracleZkpViewProps) {
  const [subTab, setSubTab] = useState<OracleSubTab>("identidad");
  // Live ANM Oracle Snapshot state
  const [snapshot, setSnapshot] = useState<OracleSnapshotResponse | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(true);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [selectedLeaf, setSelectedLeaf] = useState<OracleDatasetLeaf | null>(null);
  const [merkleClientCheck, setMerkleClientCheck] = useState<{
    checked: boolean;
    allValid: boolean;
    checkedAt: string;
  } | null>(null);
  const [verifyingMerkle, setVerifyingMerkle] = useState(false);

  // ZKP Fiat-Shamir Schnorr Prover / Verifier state (witness stays ONLY in RAM)
  const [witnessInput, setWitnessInput] = useState("");
  const [showWitness, setShowWitness] = useState(false);
  const [lotReference, setLotReference] = useState("");
  const [contextHash, setContextHash] = useState("");
  const [generatingZkp, setGeneratingZkp] = useState(false);
  const [zkpProof, setZkpProof] = useState<SchnorrProofBundle | null>(null);
  const [zkpError, setZkpError] = useState<string | null>(null);
  const [verifyingZkp, setVerifyingZkp] = useState(false);
  const [zkpVerifyResult, setZkpVerifyResult] = useState<ZkpVerifyApiResponse | null>(null);
  const [tamperActive, setTamperActive] = useState(false);

  // Selective Disclosure Commitment state (plaintext + salt ephemeral in RAM)
  const [attrField, setAttrField] = useState("Ley certificada de mineral / Lote");
  const [attrValue, setAttrValue] = useState("");
  const [attrSaltHex, setAttrSaltHex] = useState("");
  const [attrCommitmentHex, setAttrCommitmentHex] = useState("");
  const [creatingCommitment, setCreatingCommitment] = useState(false);
  const [verifyingCommitment, setVerifyingCommitment] = useState(false);
  const [commitmentResult, setCommitmentResult] = useState<CommitmentVerifyApiResponse | null>(
    null,
  );
  const [commitmentError, setCommitmentError] = useState<string | null>(null);

  // Quick Secret Hygiene Scanner state
  const [scanInput, setScanInput] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const solanaMainnetRecords = useMemo(
    () =>
      records.filter(
        (r) => r.kind === "contrato_solana" && r.environment === "produccion",
      ),
    [records],
  );
  const hasVerifiedMainnet = solanaMainnetRecords.some(
    (r) => r.verificationStatus === "verificado" && r.endpointOrRef.trim().length > 0,
  );

  const scanFindings = useMemo(
    () => (scanInput.trim().length > 0 ? scanTextForSecrets(scanInput) : []),
    [scanInput],
  );

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const fetchSnapshot = useCallback(async () => {
    setSnapshotLoading(true);
    setSnapshotError(null);
    setMerkleClientCheck(null);
    try {
      const res = await fetch("/api/oracle/snapshot", {
        method: "GET",
        headers: { Accept: "application/json" },
      });
      const body = (await res.json()) as OracleSnapshotResponse & { message?: string };
      if (!res.ok) {
        setSnapshot(null);
        setSelectedLeaf(null);
        setSnapshotError(
          body.message ?? `No se pudo obtener snapshot de la ANM (HTTP ${res.status}).`,
        );
        return;
      }
      setSnapshot(body);
      setSelectedLeaf(body.leaves[0] ?? null);
    } catch (err) {
      setSnapshot(null);
      setSelectedLeaf(null);
      setSnapshotError(
        err instanceof Error
          ? err.message
          : "Error de conexión al construir snapshot oficial ANM.",
      );
    } finally {
      setSnapshotLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot]);

  const handleVerifyMerkleLocally = async () => {
    if (!snapshot) return;
    setVerifyingMerkle(true);
    try {
      let allOk = true;
      for (const leaf of snapshot.leaves) {
        const recomputedLeaf = await hashMerkleLeaf(leaf.canonicalPayload, browserSha256Hex);
        if (recomputedLeaf !== leaf.leafHash) {
          allOk = false;
          break;
        }
        const ok = await verifyMerkleProof(
          recomputedLeaf,
          leaf.merkleProof,
          snapshot.merkleRoot,
          browserSha256Hex,
        );
        if (!ok) {
          allOk = false;
          break;
        }
      }
      setMerkleClientCheck({
        checked: true,
        allValid: allOk,
        checkedAt: new Date().toISOString(),
      });
    } finally {
      setVerifyingMerkle(false);
    }
  };

  const handleGenerateRandomWitness = () => {
    const entropy = browserRandomHex(24);
    setWitnessInput(`lmx-secret-${entropy}`);
    setZkpError(null);
    setZkpVerifyResult(null);
    setTamperActive(false);
  };

  const handleGenerateZkp = async (e: React.FormEvent) => {
    e.preventDefault();
    setZkpError(null);
    setZkpVerifyResult(null);
    setTamperActive(false);

    const secret = witnessInput.trim();
    if (secret.length < 8) {
      setZkpError(
        "Ingresa un testigo secreto de al menos 8 caracteres (o genera entropía CSPRNG).",
      );
      return;
    }

    setGeneratingZkp(true);
    try {
      const baseRoot = snapshot?.merkleRoot ?? "luminax-oracle-no-snapshot";
      const lotPart = lotReference.trim();
      const computedContext = await browserSha256Hex(
        lotPart ? `${baseRoot}|lot:${lotPart}` : baseRoot,
      );

      const proof = await generateSchnorrProof(
        secret,
        computedContext,
        browserRandomHex,
        browserSha256Hex,
      );
      setContextHash(computedContext);
      setZkpProof(proof);
    } catch (err) {
      setZkpError(
        err instanceof Error ? err.message : "No se pudo generar la prueba ZKP local.",
      );
    } finally {
      setGeneratingZkp(false);
    }
  };

  const verifyProofOnServer = async (bundle: SchnorrProofBundle, tampered: boolean) => {
    setVerifyingZkp(true);
    setZkpError(null);
    setTamperActive(tampered);
    try {
      // Strictly send ONLY public proof components — witnessInput never leaves browser
      const res = await fetch("/api/oracle/verify-zkp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: bundle.groupId,
          statementY: bundle.statementY,
          commitmentT: bundle.commitmentT,
          challengeC: bundle.challengeC,
          responseZ: bundle.responseZ,
          contextHash: bundle.contextHash,
        }),
      });
      const body = (await res.json()) as ZkpVerifyApiResponse & { message?: string };
      if (!res.ok) {
        setZkpVerifyResult(null);
        setZkpError(body.message ?? `Verificador respondió HTTP ${res.status}.`);
        return;
      }
      setZkpVerifyResult(body);
    } catch (err) {
      setZkpError(
        err instanceof Error ? err.message : "Error de red al verificar la prueba ZKP.",
      );
    } finally {
      setVerifyingZkp(false);
    }
  };

  const handleTamperTest = async () => {
    if (!zkpProof) return;
    const tamperedBundle: SchnorrProofBundle = {
      ...zkpProof,
      responseZ: flipLastHexChar(zkpProof.responseZ),
    };
    await verifyProofOnServer(tamperedBundle, true);
  };

  const handleCreateCommitment = async (e: React.FormEvent) => {
    e.preventDefault();
    setCommitmentError(null);
    setCommitmentResult(null);

    if (!attrField.trim() || !attrValue.trim()) {
      setCommitmentError("Completa el nombre del atributo y su valor confidencial.");
      return;
    }

    setCreatingCommitment(true);
    try {
      const salt = browserRandomHex(32);
      const commitment = await computeAttributeCommitment(
        attrField,
        attrValue,
        salt,
        browserSha256Hex,
      );
      setAttrSaltHex(salt);
      setAttrCommitmentHex(commitment);
    } catch (err) {
      setCommitmentError(
        err instanceof Error ? err.message : "Error al crear compromiso SHA-256.",
      );
    } finally {
      setCreatingCommitment(false);
    }
  };

  const handleVerifyCommitment = async (tamperValue = false) => {
    if (!attrCommitmentHex || !attrSaltHex) return;
    setVerifyingCommitment(true);
    setCommitmentError(null);
    try {
      const res = await fetch("/api/oracle/verify-commitment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fieldLabel: attrField.trim(),
          attributeValue: tamperValue ? `${attrValue.trim()}-ALTERADO` : attrValue.trim(),
          saltHex: attrSaltHex,
          commitmentHex: attrCommitmentHex,
        }),
      });
      const body = (await res.json()) as CommitmentVerifyApiResponse & { message?: string };
      if (!res.ok) {
        setCommitmentResult(null);
        setCommitmentError(body.message ?? `Error HTTP ${res.status}.`);
        return;
      }
      setCommitmentResult(body);
    } catch (err) {
      setCommitmentError(
        err instanceof Error ? err.message : "Error de red al verificar el compromiso.",
      );
    } finally {
      setVerifyingCommitment(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">
            LuminaX Minerales (Oracle) #1
          </h1>
          <p className="text-sm text-slate-400 max-w-3xl">
            Núcleo unificado de integridad ANM, pruebas criptográficas Zero-Knowledge (Fiat-Shamir
            Schnorr 2048-bit), divulgación selectiva con sal SHA-256 y control de higiene de
            secretos.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchSnapshot()}
          disabled={snapshotLoading}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3446] bg-[#141a24] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-60 cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${snapshotLoading ? "animate-spin" : ""}`} />
          <span>Actualizar snapshot ANM</span>
        </button>
      </div>

      {/* Synchronized Sub-Navigation inside Oracle #1 */}
      <div
        role="tablist"
        aria-label="Módulos integrados de LuminaX Minerales Oracle #1"
        className="flex flex-wrap items-center gap-1 rounded-lg border border-[#1e2633] bg-[#0f141c] p-1"
      >
        {(
          [
            { id: "identidad", label: "Identidad ZKP & Exportar" },
            { id: "oracle", label: "Oracle & ZKP" },
            { id: "geovision", label: "Geo-Visión ANM" },
            { id: "sync", label: "Orden Interno & Sync" },
            { id: "politicas", label: "Políticas & Marca Unipersonal" },
          ] as Array<{ id: OracleSubTab; label: string }>
        ).map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(tab.id)}
              className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? "bg-[#1e2633] text-amber-400"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {subTab === "identidad" && (
        <IdentityZkpPanel
          records={records}
          snapshot={snapshot}
          onRefreshSnapshot={() => void fetchSnapshot()}
        />
      )}

      {subTab === "geovision" && (
        <GeoVisionAnmPanel onSendToAnmReport={onSendToAnmReport} />
      )}

      {subTab === "sync" && (
        <EcosystemSyncPanel
          mode="sync"
          records={records}
          merkleRoot={snapshot?.merkleRoot ?? null}
          onNavigate={onNavigate}
        />
      )}

      {subTab === "politicas" && (
        <EcosystemSyncPanel
          mode="politicas"
          records={records}
          merkleRoot={snapshot?.merkleRoot ?? null}
          onNavigate={onNavigate}
        />
      )}

      {subTab === "oracle" && (
      <div className="space-y-6">
      {/* 4-column Architectural & Security Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 rounded-lg border border-[#1e2633] bg-[#0f141c] divide-y lg:divide-y-0 lg:divide-x divide-[#1e2633]">
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Registros oficiales ANM</p>
          <p className="font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {snapshot ? NUMBER_FORMAT.format(snapshot.totalOfficialRecords) : "—"}
          </p>
          <p className="text-[11px] text-slate-500">
            {snapshot ? `${snapshot.leaves.length} conjuntos en vivo` : "Consultando entidad..."}
          </p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Merkle Root (SHA-256)</p>
          <p className="font-mono text-sm font-semibold text-amber-400 truncate">
            {snapshot ? truncateHex(snapshot.merkleRoot, 10, 8) : "Pendiente"}
          </p>
          <p className="text-[11px] text-slate-500">Dominio 0x00 hoja / 0x01 nodo</p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Grupo ZKP activo</p>
          <p className="font-mono text-sm font-semibold text-slate-100">RFC 3526 · 2048-bit</p>
          <p className="text-[11px] text-slate-500">Testigo confinado en memoria</p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Contrato Solana Mainnet</p>
          <p
            className={`font-mono text-sm font-semibold ${
              hasVerifiedMainnet ? "text-emerald-400" : "text-amber-300"
            }`}
          >
            {hasVerifiedMainnet ? "Referencia verificada" : "Aislado (Staging)"}
          </p>
          <p className="text-[11px] text-slate-500">
            {hasVerifiedMainnet
              ? "Registrado en Inventario Fase 5"
              : "Sin dirección por defecto activa"}
          </p>
        </div>
      </section>

      {/* Honest Security & Phase 5 Boundary Notice */}
      <div className="rounded-lg border border-amber-500/25 bg-[#12161e] px-5 py-3.5 flex items-start gap-3">
        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <p className="text-xs text-slate-300 leading-relaxed">
          <strong className="font-semibold text-amber-300">Alcance verificable y honestidad Fase 5:</strong>{" "}
          los hashes Merkle se calculan sobre datos reales en vivo de{" "}
          <span className="font-mono text-slate-200">www.datos.gov.co</span> (ANM) y la prueba ZKP
          usa criptografía real <span className="font-mono text-slate-200">Fiat-Shamir Schnorr</span>{" "}
          sobre el grupo seguro RFC 3526 (2048-bit). Este módulo{" "}
          <strong className="font-medium text-slate-100">no</strong> sustituye una auditoría formal
          de circuitos Groth16/PLONK ni custodia mainnet de Solana antes de lanzar activos RWA.
        </p>
      </div>

      {/* SECTION 1: Live Official ANM Oracle Snapshot & Merkle Tree */}
      <section className="rounded-lg border border-[#1e2633] bg-[#0f141c] overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#1e2633] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              1. Snapshot oficial ANM y árbol de Merkle (SHA-256)
            </h2>
            <p className="text-xs text-slate-400">
              Cada conjunto público de la ANM se serializa en JSON canónico y se ancla a una raíz
              criptográfica verificable de forma independiente.
            </p>
          </div>
          {snapshot && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleVerifyMerkleLocally()}
                disabled={verifyingMerkle}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-950/30 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-900/30 cursor-pointer whitespace-nowrap"
              >
                {verifyingMerkle ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span>Re-verificar árbol en navegador</span>
              </button>
              <button
                type="button"
                onClick={() => downloadJson(`${snapshot.snapshotId}.json`, snapshot)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3446] bg-[#141a24] px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-amber-300 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar JSON</span>
              </button>
            </div>
          )}
        </div>

        <div className="p-5 space-y-4">
          {snapshotLoading && (
            <div className="flex min-h-[160px] flex-col items-center justify-center gap-2 text-center">
              <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
              <p className="text-xs text-slate-300">
                Obteniendo registros en vivo desde la ANM y calculando hashes SHA-256...
              </p>
            </div>
          )}

          {!snapshotLoading && snapshotError && (
            <div className="rounded-md border border-rose-500/30 bg-rose-950/20 p-4 flex items-start gap-3">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-2 text-xs">
                <p className="font-medium text-rose-200">Error al consultar fuente real ANM</p>
                <p className="text-rose-300/80">{snapshotError}</p>
                <button
                  type="button"
                  onClick={() => void fetchSnapshot()}
                  className="text-amber-300 underline underline-offset-2 cursor-pointer"
                >
                  Reintentar snapshot
                </button>
              </div>
            </div>
          )}

          {!snapshotLoading && snapshot && (
            <>
              <div className="rounded-md border border-[#1e2633] bg-[#090c10] p-4 grid gap-3 lg:grid-cols-[1fr_auto] lg:items-center">
                <div className="space-y-1 min-w-0">
                  <p className="text-[11px] text-slate-500">
                    Raíz Merkle canónica · {snapshot.snapshotId} ·{" "}
                    <span className="font-mono tabular-nums">
                      {formatDateTime(snapshot.fetchedAt)}
                    </span>
                  </p>
                  <p className="font-mono text-xs text-amber-300 break-all">
                    {snapshot.merkleRoot}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyValue("root", snapshot.merkleRoot)}
                  className="inline-flex items-center gap-1.5 rounded border border-[#2a3446] bg-[#141a24] px-3 py-1.5 text-xs text-slate-200 hover:text-amber-300 cursor-pointer self-start lg:self-auto"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedKey === "root" ? "Copiado" : "Copiar root"}</span>
                </button>
              </div>

              {merkleClientCheck && (
                <div
                  className={`rounded-md border px-4 py-2.5 flex items-center gap-2 text-xs ${
                    merkleClientCheck.allValid
                      ? "border-emerald-500/30 bg-emerald-950/20 text-emerald-300"
                      : "border-rose-500/30 bg-rose-950/20 text-rose-300"
                  }`}
                >
                  {merkleClientCheck.allValid ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {merkleClientCheck.allValid
                      ? `Verificación local exitosa: las ${snapshot.leaves.length} hojas y sus rutas de inclusión recomponen exactamente el Merkle Root del servidor.`
                      : "Discrepancia detectada al recalcular el árbol de Merkle en el navegador."}
                  </span>
                </div>
              )}

              <div className="overflow-x-auto border border-[#1e2633] rounded-md">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0b0f15] border-b border-[#1e2633] text-slate-400">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Dataset oficial ANM</th>
                      <th className="py-2.5 px-3 font-medium text-right">Registros</th>
                      <th className="py-2.5 px-3 font-medium">Hash hoja (SHA-256)</th>
                      <th className="py-2.5 px-3 font-medium text-right">Prueba</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1e2633]/80">
                    {snapshot.leaves.map((leaf) => {
                      const active = selectedLeaf?.id === leaf.id;
                      return (
                        <tr
                          key={leaf.id}
                          className={`transition-colors ${
                            active ? "bg-[#141a24]" : "hover:bg-[#121822]"
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <div className="space-y-0.5">
                              <p className="font-medium text-slate-200">{leaf.name}</p>
                              {isSafeHttpUrl(leaf.portalUrl) && (
                                <a
                                  href={leaf.portalUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-mono text-[11px] text-amber-400/90 hover:text-amber-300"
                                >
                                  <span>{leaf.datasetId}</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-100 tabular-nums">
                            {NUMBER_FORMAT.format(leaf.recordCount)}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">
                            {truncateHex(leaf.leafHash, 10, 8)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedLeaf(leaf)}
                              className={`text-xs font-medium cursor-pointer ${
                                active
                                  ? "text-amber-400"
                                  : "text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              {active ? "Inspeccionando" : "Ver ruta"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {selectedLeaf && (
                <div className="rounded-md border border-[#1e2633] bg-[#090c10] p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-slate-200">
                      Ruta de inclusión Merkle ·{" "}
                      <span className="font-mono text-amber-400">{selectedLeaf.datasetId}</span>
                    </p>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {selectedLeaf.merkleProof.length} pasos
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {selectedLeaf.merkleProof.map((step, idx) => (
                      <div
                        key={`${selectedLeaf.id}-${idx}`}
                        className="flex items-center gap-2 font-mono text-[11px] text-slate-400"
                      >
                        <span className="w-12 text-slate-500">#{idx + 1}</span>
                        <span className="w-14 text-sky-400">{step.position}</span>
                        <span className="break-all text-slate-300">{step.hash}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* SECTION 2: Zero-Knowledge Proof (Fiat-Shamir Schnorr 2048-bit) */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={(e) => void handleGenerateZkp(e)}
          className="lg:col-span-5 rounded-lg border border-[#1e2633] bg-[#0f141c] p-5 space-y-4"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-400" />
              <span>2. Generador ZKP local</span>
            </h2>
            <p className="text-xs text-slate-400">
              Demuestra posesión de un secreto o credencial de lote vinculada al snapshot ANM sin
              enviar nunca el secreto al servidor ni guardarlo en disco.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="zkp-witness" className="text-xs text-slate-300">
                Testigo confidencial (solo memoria local)
              </label>
              <button
                type="button"
                onClick={handleGenerateRandomWitness}
                className="text-[11px] font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
              >
                Generar CSPRNG
              </button>
            </div>
            <div className="relative">
              <input
                id="zkp-witness"
                type={showWitness ? "text" : "password"}
                value={witnessInput}
                onChange={(e) => setWitnessInput(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder="Clave de lote, sal privada o credencial interna"
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] pl-3 pr-10 py-2 font-mono text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowWitness((v) => !v)}
                aria-label={showWitness ? "Ocultar testigo" : "Mostrar testigo"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 cursor-pointer"
              >
                {showWitness ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="zkp-lot" className="block text-xs text-slate-300">
              Identificador público de lote o expediente (opcional)
            </label>
            <input
              id="zkp-lot"
              type="text"
              value={lotReference}
              onChange={(e) => setLotReference(e.target.value)}
              placeholder="Ej: LOTE-ORO-2026-01 (público en contexto)"
              className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="rounded-md border border-[#1e2633] bg-[#090c10] px-3 py-2.5 space-y-1 text-[11px] text-slate-400">
            <p className="flex items-center gap-1.5 text-slate-300 font-medium">
              <Lock className="w-3.5 h-3.5 text-emerald-400" />
              <span>Anclaje de contexto criptográfico</span>
            </p>
            <p className="font-mono break-all text-slate-500">
              {snapshot
                ? `Merkle Root ANM: ${truncateHex(snapshot.merkleRoot, 14, 12)}`
                : "Sin snapshot activo aún (se vinculará al contexto local)"}
            </p>
          </div>

          {zkpError && (
            <div className="rounded-md border border-rose-500/30 bg-rose-950/20 px-3 py-2 text-xs text-rose-300">
              {zkpError}
            </div>
          )}

          <button
            type="submit"
            disabled={generatingZkp}
            className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-amber-600 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
          >
            {generatingZkp ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            <span>Generar prueba ZKP en navegador</span>
          </button>
        </form>

        {/* Public Proof Output + Server Verifier */}
        <section className="lg:col-span-7 rounded-lg border border-[#1e2633] bg-[#0f141c] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Verificador independiente (Servidor Node.js)
              </h2>
              <p className="text-xs text-slate-400">
                Recibe únicamente parámetros públicos ({ZKP_GROUP_ID}). Rechaza cualquier petición
                que incluya campos secretos.
              </p>
            </div>
            {zkpProof && (
              <button
                type="button"
                onClick={() => downloadJson("luminax-oracle-zkp-public.json", zkpProof)}
                className="inline-flex items-center gap-1.5 rounded border border-[#2a3446] bg-[#141a24] px-2.5 py-1.5 text-xs text-slate-200 hover:text-amber-300 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar prueba pública</span>
              </button>
            )}
          </div>

          {!zkpProof ? (
            <div className="min-h-[210px] rounded-md border border-dashed border-[#2a3446] bg-[#090c10]/60 flex flex-col items-center justify-center text-center px-6 py-8 space-y-1.5">
              <p className="text-sm font-medium text-slate-300">
                Genera una prueba ZKP para inspeccionarla
              </p>
              <p className="text-xs text-slate-500 max-w-sm">
                Se calcularán <span className="font-mono">y = g^w</span>, compromiso{" "}
                <span className="font-mono">t = g^r</span>, reto{" "}
                <span className="font-mono">c</span> y respuesta{" "}
                <span className="font-mono">z = r + c·w</span> sin exponer <span className="font-mono">w</span>.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-3 rounded-md border border-[#1e2633] bg-[#090c10] p-4 font-mono text-[11px]">
                <div className="space-y-1 min-w-0">
                  <p className="text-slate-500">Llave pública / statement (y)</p>
                  <p className="text-slate-200 truncate" title={zkpProof.statementY}>
                    {truncateHex(zkpProof.statementY, 16, 12)}
                  </p>
                </div>
                <div className="space-y-1 min-w-0">
                  <p className="text-slate-500">Compromiso efímero (t)</p>
                  <p className="text-slate-200 truncate" title={zkpProof.commitmentT}>
                    {truncateHex(zkpProof.commitmentT, 16, 12)}
                  </p>
                </div>
                <div className="space-y-1 min-w-0">
                  <p className="text-slate-500">Reto Fiat-Shamir (c)</p>
                  <p className="text-amber-300 truncate" title={zkpProof.challengeC}>
                    {truncateHex(zkpProof.challengeC, 16, 12)}
                  </p>
                </div>
                <div className="space-y-1 min-w-0">
                  <p className="text-slate-500">Respuesta (z)</p>
                  <p className="text-slate-200 truncate" title={zkpProof.responseZ}>
                    {truncateHex(zkpProof.responseZ, 16, 12)}
                  </p>
                </div>
                <div className="sm:col-span-2 pt-2 border-t border-[#1e2633] space-y-1 min-w-0">
                  <p className="text-slate-500">Contexto vinculado (SHA-256)</p>
                  <p className="text-emerald-400 break-all">{contextHash}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void verifyProofOnServer(zkpProof, false)}
                  disabled={verifyingZkp}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-500 disabled:opacity-60 cursor-pointer"
                >
                  {verifyingZkp && !tamperActive ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>Verificar prueba en servidor</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleTamperTest()}
                  disabled={verifyingZkp}
                  className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-950/25 px-3.5 py-2 text-xs font-medium text-rose-200 hover:bg-rose-900/35 disabled:opacity-60 cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Probar alteración (1 bit)</span>
                </button>
              </div>

              {zkpVerifyResult && (
                <div
                  className={`rounded-md border p-4 space-y-3 ${
                    zkpVerifyResult.valid
                      ? "border-emerald-500/35 bg-emerald-950/20"
                      : "border-rose-500/35 bg-rose-950/20"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {zkpVerifyResult.valid ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-0.5 text-xs">
                      <p
                        className={`font-semibold ${
                          zkpVerifyResult.valid ? "text-emerald-300" : "text-rose-200"
                        }`}
                      >
                        {zkpVerifyResult.valid
                          ? "Verificación matemática APROBADA"
                          : tamperActive
                            ? "Alteración detectada — prueba RECHAZADA"
                            : "Verificación RECHAZADA"}
                      </p>
                      <p className="text-slate-300">{zkpVerifyResult.message}</p>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-[#1e2633]/60 text-[11px]">
                    {[
                      ["Formato y rangos", zkpVerifyResult.checks.formatValid],
                      ["Subgrupo primo (y)", zkpVerifyResult.checks.subgroupValidY],
                      ["Subgrupo primo (t)", zkpVerifyResult.checks.subgroupValidT],
                      ["Reto Fiat-Shamir", zkpVerifyResult.checks.challengeMatched],
                      ["Ecuación g^z ≡ t·y^c", zkpVerifyResult.checks.equationMatched],
                    ].map(([label, ok]) => (
                      <div
                        key={String(label)}
                        className="flex items-center justify-between gap-2 rounded bg-[#090c10]/70 px-2.5 py-1.5"
                      >
                        <span className="text-slate-300">{label}</span>
                        <span
                          className={`font-mono font-medium ${
                            ok ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {ok ? "OK" : "FALLO"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* SECTION 3: Selective Disclosure Commitment & Secret Hygiene Scanner */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 rounded-lg border border-[#1e2633] bg-[#0f141c] p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100">
              3. Divulgación selectiva (Compromiso SHA-256 con sal)
            </h2>
            <p className="text-xs text-slate-400">
              Publica solo el compromiso hash de un atributo sensible (ej. ley de mineral o peso
              certificado). La verificación en servidor usa comparación en tiempo constante.
            </p>
          </div>

          <form onSubmit={(e) => void handleCreateCommitment(e)} className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="commit-field" className="block text-xs text-slate-300">
                Nombre del atributo
              </label>
              <input
                id="commit-field"
                type="text"
                value={attrField}
                onChange={(e) => setAttrField(e.target.value)}
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="commit-value" className="block text-xs text-slate-300">
                Valor confidencial (ej. 14.2 g/t Au)
              </label>
              <input
                id="commit-value"
                type="text"
                value={attrValue}
                onChange={(e) => setAttrValue(e.target.value)}
                placeholder="Dato a comprometer sin publicar"
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2 flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={creatingCommitment}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-500 cursor-pointer"
              >
                {creatingCommitment ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>Generar compromiso con sal (256-bit)</span>
              </button>

              {attrCommitmentHex && (
                <>
                  <button
                    type="button"
                    disabled={verifyingCommitment}
                    onClick={() => void handleVerifyCommitment(false)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-900/35 cursor-pointer"
                  >
                    <span>Verificar apertura</span>
                  </button>
                  <button
                    type="button"
                    disabled={verifyingCommitment}
                    onClick={() => void handleVerifyCommitment(true)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-950/25 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-900/35 cursor-pointer"
                  >
                    <span>Probar valor alterado</span>
                  </button>
                </>
              )}
            </div>
          </form>

          {commitmentError && (
            <p className="text-xs text-rose-300">{commitmentError}</p>
          )}

          {attrCommitmentHex && (
            <div className="rounded-md border border-[#1e2633] bg-[#090c10] p-3.5 space-y-2 text-[11px] font-mono">
              <div>
                <span className="text-slate-500 block">Compromiso público SHA-256:</span>
                <span className="text-amber-300 break-all">{attrCommitmentHex}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Sal aleatoria (privada hasta apertura):</span>
                <span className="text-slate-400 break-all">{attrSaltHex}</span>
              </div>
            </div>
          )}

          {commitmentResult && (
            <div
              className={`rounded-md border px-3.5 py-2.5 flex items-start gap-2 text-xs ${
                commitmentResult.valid
                  ? "border-emerald-500/35 bg-emerald-950/20 text-emerald-300"
                  : "border-rose-500/35 bg-rose-950/20 text-rose-200"
              }`}
            >
              {commitmentResult.valid ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{commitmentResult.message}</span>
            </div>
          )}
        </section>

        {/* Local Secret Hygiene Guard */}
        <section className="lg:col-span-5 rounded-lg border border-[#1e2633] bg-[#0f141c] p-5 space-y-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100">
              4. Guardián local de secretos
            </h2>
            <p className="text-xs text-slate-400">
              Revisión 100% en navegador antes de publicar JSON, contratos o payloads del oráculo.
              Nunca se envía este texto a ningún servidor.
            </p>
          </div>

          <textarea
            rows={5}
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            placeholder="Pega aquí un payload, .env o prueba pública para detectar posibles claves o tokens filtrados..."
            className="w-full rounded-md border border-[#2a3446] bg-[#090c10] p-3 font-mono text-xs text-slate-200 focus:border-amber-500 focus:outline-none resize-y"
          />

          {scanInput.trim().length > 0 && (
            scanFindings.length === 0 ? (
              <div className="rounded-md border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 flex items-center gap-2 text-xs text-emerald-300">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Sin patrones de credenciales o claves expuestas detectados.</span>
              </div>
            ) : (
              <div className="rounded-md border border-rose-500/35 bg-rose-950/25 p-3 space-y-2">
                <p className="text-xs font-semibold text-rose-200 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-rose-400" />
                  <span>
                    {scanFindings.length} hallazgo(s) de seguridad — NO publiques este texto
                  </span>
                </p>
                <div className="space-y-1.5">
                  {scanFindings.map((f, idx) => (
                    <div
                      key={`${f.ruleName}-${idx}`}
                      className="text-[11px] text-rose-200/90 border-t border-rose-500/20 pt-1.5"
                    >
                      <span className="font-semibold">{f.ruleName}</span> (línea {f.line}) ·{" "}
                      <span className="font-mono text-rose-300">{f.preview}</span>
                      <p className="text-slate-400 mt-0.5">{f.guidance}</p>
                    </div>
                  ))}
                </div>
              </div>
            )
          )}
        </section>
      </div>
      </div>
      )}
    </div>
  );
}
