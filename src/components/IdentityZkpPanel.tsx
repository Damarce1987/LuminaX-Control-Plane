import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react";
import type {
  EcosystemSyncResponse,
  InventoryRecord,
  OracleSnapshotResponse,
  ZkpVerifyApiResponse,
} from "../types/lumina";
import { ENV_LABELS, SOURCE_TIER_LABELS, STATUS_LABELS } from "../data/seedData";
import { scanTextForSecrets } from "../utils/secretScanner";
import {
  ZKP_GROUP_ID,
  computeAttributeCommitment,
  generateSchnorrProof,
  type SchnorrProofBundle,
} from "../utils/zkpMath";

interface IdentityZkpPanelProps {
  records: InventoryRecord[];
  snapshot: OracleSnapshotResponse | null;
  onRefreshSnapshot: () => void;
}

const IDENTITY_ROLES = [
  "Titular / Marca Unipersonal",
  "Apoderado legal / Abogado minero",
  "Geólogo / Ingeniero de Minas",
  "Auditor externo (TEST ANM)",
] as const;

type IdentityRole = (typeof IDENTITY_ROLES)[number];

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

function flipLastHexChar(hex: string): string {
  if (!hex) return "0";
  const last = hex.slice(-1).toLowerCase();
  return hex.slice(0, -1) + (last === "a" ? "b" : "a");
}

function downloadText(filename: string, content: string, mimeType: string) {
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

function buildOrderedExportData(params: {
  snapshot: OracleSnapshotResponse | null;
  sync: EcosystemSyncResponse | null;
  records: InventoryRecord[];
  role: IdentityRole;
  isTestFixture: boolean;
  identityCommitment: string | null;
  zkpProof: SchnorrProofBundle | null;
  verifyResult: ZkpVerifyApiResponse | null;
  verifyMode: "valida" | "suplantacion" | null;
}) {
  const {
    snapshot,
    sync,
    records,
    role,
    isTestFixture,
    identityCommitment,
    zkpProof,
    verifyResult,
    verifyMode,
  } = params;

  const exportedAt = new Date().toISOString();
  const packageId = `lmx-test-anm-${exportedAt.slice(0, 10).replace(/-/g, "")}-${Math.floor(
    1000 + Math.random() * 9000,
  )}`;

  const payload = {
    "01_metadata_proyecto": {
      paqueteId: packageId,
      proyecto: "LuminaX Minerales (Oracle) #1 — Plano de Control TEST ANM",
      exportadoEn: exportedAt,
      entorno: "TEST ANM / Staging verificable (NO mainnet)",
      alcance: "Verificación criptográfica de identidad ZKP, datos reales ANM y orden interno.",
      politicaAntiAlucinacion:
        "Ningún NIT, resolución, radicado, contrato Solana ni coordenada se inventa. Lo no soportado aparece como 'Pendiente de soporte oficial'.",
    },
    "02_guia_explicacion_en_orden": {
      comoLeerEsteArchivo:
        "Sigue los bloques numerados del 01 al 07 para auditar el proyecto en orden de confianza.",
      "03_datos_reales_anm":
        "Conteos reales leídos en vivo desde los 5 conjuntos oficiales de la Agencia Nacional de Minería (ANM) en www.datos.gov.co, anclados a un Merkle Root SHA-256.",
      "04_identidad_zkp_publica":
        "Demostración criptográfica real (Fiat-Shamir Schnorr sobre RFC 3526 de 2048 bits) de que el titular conoce su secreto y coincide con el compromiso SHA-256 de identidad, SIN incluir jamás el documento, la sal, el testigo privado w ni el nonce r.",
      "05_estado_ecosistema_y_modelos":
        "Estado real del servidor, latencia ANM, modelos IA activos, reglas anti-alucinación y separación de entornos.",
      "06_inventario_canonico":
        "Lista ordenada de repositorios, servicios, contratos Solana, espejos externos y documentos ANM con su estado real (sin claves privadas).",
      "07_auditoria_geovision_profunda_y_plan":
        "Hallazgos verificados del repositorio Damarce1987/GeoVisi-n-Profunda y plan paso a paso recomendado para TEST ANM.",
    },
    "03_datos_reales_anm": snapshot
      ? {
          fuente: snapshot.entity,
          portal: snapshot.portalHost,
          snapshotId: snapshot.snapshotId,
          consultadoEn: snapshot.fetchedAt,
          totalRegistrosReales: snapshot.totalOfficialRecords,
          algoritmoMerkle: snapshot.merkleAlgorithm,
          merkleRoot: snapshot.merkleRoot,
          canonicalDigest: snapshot.canonicalDigest,
          conjuntosOficiales: snapshot.leaves.map((leaf) => ({
            id: leaf.id,
            datasetId: leaf.datasetId,
            nombre: leaf.name,
            registrosReales: leaf.recordCount,
            urlOficial: leaf.portalUrl,
            leafHashSha256: leaf.leafHash,
            rutaInclusionMerkle: leaf.merkleProof,
          })),
        }
      : {
          estado: "Pendiente: no se había cargado un snapshot ANM al exportar.",
        },
    "04_identidad_zkp_publica": zkpProof
      ? {
          tipoPrueba: "Fiat-Shamir Schnorr NIZKP (Prueba de conocimiento cero)",
          grupoCriptografico: zkpProof.groupId,
          rolDeclarado: role,
          origenCredencial: isTestFixture
            ? "TEST-ANM-FIXTURE (identidad sintética para simulación)"
            : "Credencial privada ingresada en memoria local (NO exportada)",
          datosPrivadosExcluidosExplicitamente: [
            "Identificador / documento confidencial",
            "Sal aleatoria de 256 bits",
            "Testigo secreto (w)",
            "Nonce efímero (r)",
          ],
          compromisoIdentidadSha256: identityCommitment,
          pruebaPublica: {
            groupId: zkpProof.groupId,
            statementY: zkpProof.statementY,
            commitmentT: zkpProof.commitmentT,
            challengeC: zkpProof.challengeC,
            responseZ: zkpProof.responseZ,
            contextHash: zkpProof.contextHash,
          },
          verificacionServidor: verifyResult
            ? {
                modoEvaluado: verifyMode,
                aprobada: verifyResult.valid,
                verificadoEn: verifyResult.checkedAt,
                mensaje: verifyResult.message,
                controlesMatematicos: verifyResult.checks,
              }
            : { estado: "Pendiente de ejecutar verificación en servidor." },
        }
      : {
          estado: "Pendiente: genera una prueba ZKP antes de exportar para incluirla.",
        },
    "05_estado_ecosistema_y_modelos": sync
      ? {
          manifiestoId: sync.manifestId,
          manifestDigestSha256: sync.manifestDigest,
          sincronizadoEn: sync.syncedAt,
          anmEnLinea: sync.anm.online,
          latenciaAnmMs: sync.anm.latencyMs,
          geminiClaveEnServidor: sync.gemini.keyConfigured,
          antiAlucinacionActiva: sync.gemini.antiHallucinationEnforced,
          googleMapsClaveConfigurada: sync.geoVision.googleMapsKeyConfigured,
          contratoSolanaMainnetActivo: sync.zkpOracle.mainnetContractActive,
          modelosActivos: sync.models,
        }
      : {
          estado: "No se obtuvo respuesta en vivo de /api/ecosystem/sync-status al exportar.",
        },
    "06_inventario_canonico": records.map((r, idx) => ({
      orden: idx + 1,
      id: r.id,
      nombre: r.name,
      faseRoadmap: r.phase,
      clasificacion: SOURCE_TIER_LABELS[r.sourceTier],
      entorno: ENV_LABELS[r.environment],
      estado: STATUS_LABELS[r.verificationStatus],
      responsable: r.owner,
      variableEntorno: r.envVarKey,
      referenciaPublica: r.endpointOrRef.trim() || "Pendiente de soporte oficial",
      actualizado: r.updatedAt,
    })),
    "07_auditoria_geovision_profunda_y_plan": {
      repositorioAuditado: "https://github.com/Damarce1987/GeoVisi-n-Profunda",
      visibilidadObservada: "Público (se recomienda revisar paso a privado)",
      hallazgosVerificados: [
        "No contiene archivos de NDA / Contrato de Confidencialidad, LICENSE ni control de contratos/prórrogas.",
        "SECURITY.md mantiene la plantilla genérica de GitHub.",
        "Archivo public/assets/aistudio/luminax_trazabilidad_logs_1798350770960_8c04f41b.json (225 logs con userId) expuesto en carpeta pública.",
        "Conecta a ANM vía búsqueda web en gemini-helium, pero aún no consulta datos abiertos Socrata (www.datos.gov.co) directamente.",
        "metadata.json describe hidrocarburos (competencia ANH), mientras MiningOraclePanel consulta minerales sólidos (ANM/RUCOM/SGC/ANLA).",
      ],
      planOrdenadoTestAnm: [
        "Paso 1: Proteger confidencialidad (pasar repo a privado si aplica, retirar JSON de logs, redactar NDA, objetivo oficial y SECURITY.md real).",
        "Paso 2: Separar marco ANM (minerales) de ANH (hidrocarburos) y crear tabla de Contratos + alertas de Prórrogas (Ley 685 de 2001).",
        "Paso 3: Conectar GeoVisión directamente a Oracle #1 (datos.gov.co + Merkle SHA-256 + anti-alucinación).",
        "Paso 4: Completar pruebas ZKP y mapa satelital en TEST ANM antes de revisión jurídica humana.",
        "Paso 5: Solo tras firma y auditoría formal evaluar producción o contratos RWA en Solana mainnet.",
      ],
    },
  };

  return { packageId, payload };
}

function buildOrderedMarkdown(data: ReturnType<typeof buildOrderedExportData>["payload"]): string {
  const m = data["01_metadata_proyecto"];
  const anm = data["03_datos_reales_anm"];
  const zkp = data["04_identidad_zkp_publica"];
  const eco = data["05_estado_ecosistema_y_modelos"];
  const inv = data["06_inventario_canonico"];
  const geo = data["07_auditoria_geovision_profunda_y_plan"];

  const lines: string[] = [
    `# ${m.proyecto}`,
    "",
    `- **ID de paquete:** \`${m.paqueteId}\``,
    `- **Fecha de exportación:** ${m.exportadoEn}`,
    `- **Entorno:** ${m.entorno}`,
    `- **Política anti-alucinación:** ${m.politicaAntiAlucinacion}`,
    "",
    "---",
    "",
    "## 1. Datos reales en vivo de la ANM (Colombia)",
    "",
  ];

  if ("totalRegistrosReales" in anm && anm.conjuntosOficiales) {
    lines.push(
      `- **Entidad:** ${anm.fuente} (\`${anm.portal}\`)`,
      `- **Snapshot ID:** \`${anm.snapshotId}\``,
      `- **Consultado en:** ${anm.consultadoEn}`,
      `- **Total de registros oficiales reales:** ${NUMBER_FORMAT.format(anm.totalRegistrosReales)}`,
      `- **Algoritmo Merkle:** ${anm.algoritmoMerkle}`,
      `- **Merkle Root:** \`${anm.merkleRoot}\``,
      "",
      "| Dataset ID | Nombre oficial | Registros reales | Hash hoja (SHA-256) |",
      "| :--- | :--- | ---: | :--- |",
    );
    for (const ds of anm.conjuntosOficiales) {
      lines.push(
        `| [\`${ds.datasetId}\`](${ds.urlOficial}) | ${ds.nombre} | ${NUMBER_FORMAT.format(ds.registrosReales)} | \`${truncateHex(ds.leafHashSha256, 10, 8)}\` |`,
      );
    }
  } else {
    lines.push("- Pendiente de cargar snapshot ANM en vivo.");
  }

  lines.push("", "---", "", "## 2. Validación criptográfica de identidad (ZKP)", "");

  if ("pruebaPublica" in zkp && zkp.pruebaPublica) {
    lines.push(
      `- **Protocolo:** ${zkp.tipoPrueba}`,
      `- **Grupo:** \`${zkp.grupoCriptografico}\``,
      `- **Rol declarado:** ${zkp.rolDeclarado}`,
      `- **Origen:** ${zkp.origenCredencial}`,
      `- **Compromiso de identidad (SHA-256):** \`${zkp.compromisoIdentidadSha256}\``,
      `- **Contexto vinculado (ANM Merkle Root + rol + compromiso):** \`${zkp.pruebaPublica.contextHash}\``,
      `- **Llave pública / statement (y):** \`${truncateHex(zkp.pruebaPublica.statementY, 14, 12)}\``,
      `- **Datos privados excluidos:** documento/ID, sal de 256 bits, testigo \`w\` y nonce \`r\`.`,
    );
    if ("aprobada" in zkp.verificacionServidor) {
      lines.push(
        `- **Resultado de verificación en servidor:** **${zkp.verificacionServidor.aprobada ? "APROBADA" : "RECHAZADA"}** (${zkp.verificacionServidor.modoEvaluado ?? "estándar"}) — ${zkp.verificacionServidor.mensaje}`,
      );
    } else {
      lines.push("- **Resultado de verificación en servidor:** Pendiente.");
    }
  } else {
    lines.push("- Pendiente de generar prueba ZKP.");
  }

  lines.push("", "---", "", "## 3. Estado del ecosistema y modelos IA", "");
  if ("manifiestoId" in eco && eco.modelosActivos) {
    lines.push(
      `- **Manifiesto SHA-256:** \`${eco.manifestDigestSha256}\``,
      `- **ANM en línea:** ${eco.anmEnLinea ? "Sí" : "No"} (${eco.latenciaAnmMs} ms)`,
      `- **Clave Gemini en servidor:** ${eco.geminiClaveEnServidor ? "Configurada" : "Pendiente"}`,
      `- **Directiva anti-alucinación:** ${eco.antiAlucinacionActiva ? "Activa" : "Inactiva"}`,
      `- **Google Maps (Geo-Visión satelital):** ${eco.googleMapsClaveConfigurada ? "Configurada" : "Pendiente de confirmación"}`,
      `- **Solana Mainnet activo por defecto:** No (aislado en staging/devnet)`,
      "",
      "| Modelo | Ruta | Control anti-alucinación |",
      "| :--- | :--- | :--- |",
    );
    for (const model of eco.modelosActivos) {
      lines.push(`| \`${model.id}\` | \`${model.endpoint}\` | ${model.guardrail} |`);
    }
  } else {
    lines.push("- Estado del ecosistema pendiente de sincronizar.");
  }

  lines.push("", "---", "", "## 4. Inventario canónico (ordenado por prioridad)", "");
  lines.push("| # | Componente | Fase | Clasificación | Entorno | Estado | Referencia |");
  lines.push("| ---: | :--- | :---: | :--- | :--- | :--- | :--- |");
  for (const item of inv) {
    lines.push(
      `| ${item.orden} | ${item.nombre} | F${item.faseRoadmap} | ${item.clasificacion} | ${item.entorno} | ${item.estado} | ${item.referenciaPublica} |`,
    );
  }

  lines.push(
    "",
    "---",
    "",
    "## 5. Auditoría de `Damarce1987/GeoVisi-n-Profunda` y plan TEST ANM",
    "",
    `- **Repositorio:** ${geo.repositorioAuditado}`,
    `- **Visibilidad:** ${geo.visibilidadObservada}`,
    "",
    "### Hallazgos verificados",
    ...geo.hallazgosVerificados.map((h) => `- ${h}`),
    "",
    "### Plan paso a paso (TEST ANM)",
    ...geo.planOrdenadoTestAnm.map((p) => `- ${p}`),
    "",
    "---",
    "_Aviso: Este documento técnico no sustituye asesoría jurídica, firma de apoderado ni auditoría formal de circuitos Groth16/PLONK._",
  );

  return lines.join("\n");
}

export default function IdentityZkpPanel({
  records,
  snapshot,
  onRefreshSnapshot,
}: IdentityZkpPanelProps) {
  // Step 1: Confidential identity attributes (RAM only — never persisted, never exported)
  const [role, setRole] = useState<IdentityRole>(IDENTITY_ROLES[0]);
  const [privateId, setPrivateId] = useState("");
  const [showPrivateId, setShowPrivateId] = useState(false);
  const [witnessSecret, setWitnessSecret] = useState("");
  const [showWitness, setShowWitness] = useState(false);
  const [isTestFixture, setIsTestFixture] = useState(false);

  // Step 2: Public Commitment + Schnorr ZKP Proof
  const [generating, setGenerating] = useState(false);
  const [identityCommitment, setIdentityCommitment] = useState<string | null>(null);
  const [zkpProof, setZkpProof] = useState<SchnorrProofBundle | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Step 3: Independent server verification
  const [verifying, setVerifying] = useState(false);
  const [verifyMode, setVerifyMode] = useState<"valida" | "suplantacion" | null>(null);
  const [verifyResult, setVerifyResult] = useState<ZkpVerifyApiResponse | null>(null);

  // Step 4: Real Export + Pre-export secret hygiene check
  const [exporting, setExporting] = useState(false);
  const [lastExportInfo, setLastExportInfo] = useState<{
    filename: string;
    packageId: string;
    secretsFound: number;
    anmRecords: number;
  } | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const handleLoadTestFixture = () => {
    setRole("Auditor externo (TEST ANM)");
    setPrivateId(`TEST-ANM-FIXTURE-${browserRandomHex(4).toUpperCase()}`);
    setWitnessSecret(`zkp-test-secret-${browserRandomHex(16)}`);
    setIsTestFixture(true);
    setIdentityCommitment(null);
    setZkpProof(null);
    setVerifyResult(null);
    setVerifyMode(null);
    setError(null);
  };

  const handleGenerateProof = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setVerifyResult(null);
    setVerifyMode(null);

    if (privateId.trim().length < 4) {
      setError(
        "Ingresa un identificador privado (mínimo 4 caracteres) o usa el botón de fixture TEST ANM.",
      );
      return;
    }
    if (witnessSecret.trim().length < 8) {
      setError(
        "Ingresa un testigo secreto de al menos 8 caracteres o genera una identidad de prueba TEST ANM.",
      );
      return;
    }

    setGenerating(true);
    try {
      const salt = browserRandomHex(32); // Ephemeral CSPRNG salt (never sent or exported)
      const commitment = await computeAttributeCommitment(
        role,
        privateId.trim(),
        salt,
        browserSha256Hex,
      );

      // Cryptographically bind ZKP proof to live ANM Merkle Root + role + identity commitment
      const anchorRoot = snapshot?.merkleRoot ?? "luminax-test-anm-pending-snapshot";
      const contextHash = await browserSha256Hex(
        `LuminaX-Identity-ZKP-v1|${anchorRoot}|${role}|${commitment}`,
      );

      const proof = await generateSchnorrProof(
        witnessSecret.trim(),
        contextHash,
        browserRandomHex,
        browserSha256Hex,
      );

      setIdentityCommitment(commitment);
      setZkpProof(proof);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo emitir la prueba de identidad ZKP.",
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleVerify = async (mode: "valida" | "suplantacion") => {
    if (!zkpProof) return;
    setVerifying(true);
    setVerifyMode(mode);
    setError(null);

    const candidate: SchnorrProofBundle =
      mode === "suplantacion"
        ? {
            ...zkpProof,
            responseZ: flipLastHexChar(zkpProof.responseZ),
          }
        : zkpProof;

    try {
      const res = await fetch("/api/oracle/verify-zkp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: candidate.groupId,
          statementY: candidate.statementY,
          commitmentT: candidate.commitmentT,
          challengeC: candidate.challengeC,
          responseZ: candidate.responseZ,
          contextHash: candidate.contextHash,
        }),
      });
      const body = (await res.json()) as ZkpVerifyApiResponse & { message?: string };
      if (!res.ok) {
        setVerifyResult(null);
        setError(body.message ?? `El verificador respondió HTTP ${res.status}.`);
        return;
      }
      setVerifyResult(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error de red al verificar la identidad.");
    } finally {
      setVerifying(false);
    }
  };

  const handleExport = async (format: "json" | "md") => {
    setExporting(true);
    setError(null);
    try {
      let liveSync: EcosystemSyncResponse | null = null;
      try {
        const res = await fetch("/api/ecosystem/sync-status");
        if (res.ok) liveSync = (await res.json()) as EcosystemSyncResponse;
      } catch {
        // Export proceeds honestly noting sync endpoint was unreachable
      }

      const { packageId, payload } = buildOrderedExportData({
        snapshot,
        sync: liveSync,
        records,
        role,
        isTestFixture,
        identityCommitment,
        zkpProof,
        verifyResult,
        verifyMode,
      });

      const content =
        format === "json" ? JSON.stringify(payload, null, 2) : buildOrderedMarkdown(payload);
      const findings = scanTextForSecrets(content);
      const filename =
        format === "json" ? `${packageId}.json` : `${packageId}-guia.md`;

      // Block accidental secret leakage before triggering download
      if (findings.length > 0) {
        setError(
          `Exportación detenida por seguridad: se detectaron ${findings.length} patrón(es) de secreto en el paquete.`,
        );
        return;
      }

      downloadText(
        filename,
        content,
        format === "json" ? "application/json;charset=utf-8" : "text/markdown;charset=utf-8",
      );

      setLastExportInfo({
        filename,
        packageId,
        secretsFound: 0,
        anmRecords: snapshot?.totalOfficialRecords ?? 0,
      });
    } finally {
      setExporting(false);
    }
  };

  const handleCopySummary = async () => {
    const summaryLines = [
      `LuminaX Minerales (Oracle) #1 — TEST ANM`,
      `ANM en vivo: ${snapshot ? `${NUMBER_FORMAT.format(snapshot.totalOfficialRecords)} registros reales` : "pendiente"}`,
      `Merkle Root: ${snapshot?.merkleRoot ?? "pendiente"}`,
      `Rol ZKP: ${role} (${isTestFixture ? "fixture TEST ANM" : "credencial local no expuesta"})`,
      `Compromiso ID: ${identityCommitment ?? "sin generar"}`,
      `Estado verificación servidor: ${
        verifyResult ? (verifyResult.valid ? "APROBADA" : "RECHAZADA") : "pendiente"
      }`,
      `Repo auditado: https://github.com/Damarce1987/GeoVisi-n-Profunda`,
    ].join("\n");

    try {
      await navigator.clipboard.writeText(summaryLines);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Explanation Bar */}
      <section className="rounded-lg border border-[#1e2633] bg-[#0f141c] p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1 max-w-3xl">
          <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-amber-400" />
            <span>Simulación criptográfica de identidad ZKP y exportación ordenada (TEST ANM)</span>
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Demuestra que un titular, apoderado o auditor conoce su credencial vinculada al
            snapshot oficial de la ANM (<span className="font-mono text-slate-300">www.datos.gov.co</span>)
            <strong className="text-slate-200 font-medium"> sin revelar su documento ni su clave</strong>.
            Al exportar se incluyen los datos reales en orden y se excluye todo dato privado.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleLoadTestFixture}
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-950/25 px-3 py-2 text-xs font-medium text-amber-300 hover:bg-amber-900/35 cursor-pointer whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Cargar fixture TEST ANM</span>
          </button>
          <button
            type="button"
            onClick={onRefreshSnapshot}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3446] bg-[#141a24] px-3 py-2 text-xs text-slate-200 hover:text-amber-300 cursor-pointer whitespace-nowrap"
          >
            <span>Refrescar ANM</span>
          </button>
        </div>
      </section>

      {/* 3-Step Interactive Identity ZKP Flow */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* STEP 1: Private Prover Input */}
        <form
          onSubmit={(e) => void handleGenerateProof(e)}
          className="lg:col-span-5 rounded-lg border border-[#1e2633] bg-[#0f141c] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">
              Paso 1 · Credencial privada (local)
            </h3>
            <span className="font-mono text-[11px] text-emerald-400">Solo RAM</span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="id-role" className="block text-xs text-slate-300">
              Rol de identidad a validar
            </label>
            <select
              id="id-role"
              value={role}
              onChange={(e) => {
                setRole(e.target.value as IdentityRole);
                setVerifyResult(null);
              }}
              className="w-full rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
            >
              {IDENTITY_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="id-private" className="block text-xs text-slate-300">
              Identificador confidencial (oculto en la prueba)
            </label>
            <div className="relative">
              <input
                id="id-private"
                type={showPrivateId ? "text" : "password"}
                value={privateId}
                onChange={(e) => {
                  setPrivateId(e.target.value);
                  setIsTestFixture(false);
                }}
                autoComplete="off"
                spellCheck={false}
                placeholder="Ej. matrícula, radicado interno o fixture TEST"
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] pl-3 pr-10 py-2 font-mono text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                aria-label={showPrivateId ? "Ocultar identificador" : "Mostrar identificador"}
                onClick={() => setShowPrivateId((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 cursor-pointer"
              >
                {showPrivateId ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="id-witness" className="block text-xs text-slate-300">
              Testigo secreto ZKP (clave privada efímera)
            </label>
            <div className="relative">
              <input
                id="id-witness"
                type={showWitness ? "text" : "password"}
                value={witnessSecret}
                onChange={(e) => {
                  setWitnessSecret(e.target.value);
                  setIsTestFixture(false);
                }}
                autoComplete="off"
                spellCheck={false}
                placeholder="Mínimo 8 caracteres o genera fixture CSPRNG"
                className="w-full rounded-md border border-[#2a3446] bg-[#090c10] pl-3 pr-10 py-2 font-mono text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                aria-label={showWitness ? "Ocultar testigo" : "Mostrar testigo"}
                onClick={() => setShowWitness((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 cursor-pointer"
              >
                {showWitness ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="rounded-md border border-[#1e2633] bg-[#090c10] px-3 py-2 text-[11px] text-slate-400 space-y-1">
            <p className="flex items-center gap-1.5 text-slate-200 font-medium">
              <Lock className="w-3.5 h-3.5 text-emerald-400" />
              <span>Anclaje al snapshot real ANM</span>
            </p>
            <p className="font-mono text-slate-500 break-all">
              {snapshot
                ? `${NUMBER_FORMAT.format(snapshot.totalOfficialRecords)} regs · ${truncateHex(snapshot.merkleRoot, 12, 10)}`
                : "Sin snapshot cargado aún (puedes pulsar Refrescar ANM)"}
            </p>
          </div>

          {error && (
            <div className="rounded-md border border-rose-500/35 bg-rose-950/25 px-3 py-2 flex items-start gap-2 text-xs text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={generating}
            className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-amber-600 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
          >
            {generating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            <span>Paso 2 · Emitir prueba pública de identidad</span>
          </button>
        </form>

        {/* STEP 2 & 3: Public Proof + Independent Verification */}
        <section className="lg:col-span-7 rounded-lg border border-[#1e2633] bg-[#0f141c] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Paso 3 · Prueba pública y verificación ANM-TEST
              </h3>
              <p className="text-xs text-slate-400">
                El servidor recibe únicamente el compromiso y parámetros públicos ({ZKP_GROUP_ID}).
              </p>
            </div>
            {isTestFixture && zkpProof && (
              <span className="font-mono text-[11px] text-amber-300">FIXTURE TEST</span>
            )}
          </div>

          {!zkpProof ? (
            <div className="min-h-[220px] rounded-md border border-dashed border-[#2a3446] bg-[#090c10]/60 flex flex-col items-center justify-center text-center px-6 py-8 space-y-1.5">
              <p className="text-sm font-medium text-slate-300">
                Emite una identidad en el Paso 1 para verificarla
              </p>
              <p className="text-xs text-slate-500 max-w-md">
                Puedes pulsar <span className="text-amber-300">Cargar fixture TEST ANM</span> arriba
                para simular con seguridad usando una credencial sintética antes de probar datos
                reales.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* What is Hidden vs What is Shared */}
              <div className="grid sm:grid-cols-2 gap-3 text-[11px]">
                <div className="rounded-md border border-emerald-500/25 bg-emerald-950/15 p-3 space-y-1">
                  <p className="font-semibold text-emerald-300">Público (compartido al verificador)</p>
                  <p className="text-slate-300">Rol: {role}</p>
                  <p className="font-mono text-slate-400 truncate" title={identityCommitment ?? ""}>
                    Compromiso: {identityCommitment ? truncateHex(identityCommitment, 10, 8) : "—"}
                  </p>
                  <p className="font-mono text-slate-400 truncate" title={zkpProof.contextHash}>
                    Contexto ANM: {truncateHex(zkpProof.contextHash, 10, 8)}
                  </p>
                </div>
                <div className="rounded-md border border-[#2a3446] bg-[#090c10] p-3 space-y-1">
                  <p className="font-semibold text-slate-200">Privado (bloqueado en tu navegador)</p>
                  <p className="text-slate-400">Documento / ID confidencial: ••••••••••</p>
                  <p className="text-slate-400">Sal 256-bit y nonce r: ••••••••••</p>
                  <p className="text-slate-400">Testigo secreto w: ••••••••••</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => void handleVerify("valida")}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-500 disabled:opacity-60 cursor-pointer"
                >
                  {verifying && verifyMode === "valida" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>Verificar identidad válida</span>
                </button>

                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => void handleVerify("suplantacion")}
                  className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-950/25 px-3.5 py-2 text-xs font-medium text-rose-200 hover:bg-rose-900/35 disabled:opacity-60 cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Simular suplantación / alteración</span>
                </button>
              </div>

              {verifyResult && (
                <div
                  className={`rounded-md border p-4 space-y-3 ${
                    verifyResult.valid
                      ? "border-emerald-500/35 bg-emerald-950/20"
                      : "border-rose-500/35 bg-rose-950/20"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {verifyResult.valid ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-0.5 text-xs">
                      <p
                        className={`font-semibold ${
                          verifyResult.valid ? "text-emerald-300" : "text-rose-200"
                        }`}
                      >
                        {verifyResult.valid
                          ? "Identidad validada sin revelar secretos"
                          : "Suplantación / alteración detectada — RECHAZADA"}
                      </p>
                      <p className="text-slate-300">{verifyResult.message}</p>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-[#1e2633]/60 text-[11px]">
                    {[
                      ["Formato y rangos", verifyResult.checks.formatValid],
                      ["Subgrupo primo (y)", verifyResult.checks.subgroupValidY],
                      ["Subgrupo primo (t)", verifyResult.checks.subgroupValidT],
                      ["Reto Fiat-Shamir", verifyResult.checks.challengeMatched],
                      ["Ecuación g^z ≡ t·y^c", verifyResult.checks.equationMatched],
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

      {/* STEP 4: Export Complete Real Data Package in Order */}
      <section className="rounded-lg border border-[#1e2633] bg-[#0f141c] p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1 max-w-2xl">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Download className="w-4 h-4 text-amber-400" />
              <span>Paso 4 · Exportar expediente completo con datos reales y guía en orden</span>
            </h3>
            <p className="text-xs text-slate-400">
              Reúne en orden del 01 al 07: datos en vivo de la ANM y su raíz Merkle, prueba pública
              de identidad ZKP, estado real de los modelos IA, inventario canónico y hallazgos de{" "}
              <span className="font-mono text-slate-300">Damarce1987/GeoVisi-n-Profunda</span>. Se
              ejecuta escaneo automático de secretos antes de descargar.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExport("json")}
              className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-500 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {exporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileJson className="w-3.5 h-3.5" />
              )}
              <span>Exportar JSON ordenado</span>
            </button>

            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExport("md")}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3446] bg-[#141a24] px-3.5 py-2 text-xs font-medium text-slate-100 hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Exportar guía Markdown</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2a3446] bg-[#090c10] px-3 py-2 text-xs text-slate-300 hover:text-slate-100 cursor-pointer whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedId ? "Copiado" : "Copiar resumen"}</span>
            </button>
          </div>
        </div>

        {/* Ordered preview list */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px]">
          {[
            ["01 · Metadata", "Entorno TEST ANM y anti-alucinación"],
            ["02–03 · ANM Real", snapshot ? `${NUMBER_FORMAT.format(snapshot.totalOfficialRecords)} regs + Merkle Root` : "Pendiente snapshot"],
            ["04 · Identidad ZKP", zkpProof ? "Prueba pública lista (sin secretos)" : "Pendiente emitir prueba"],
            ["05–07 · Proyecto", "Modelos, inventario, Repo GeoVisión y plan"],
          ].map(([title, desc]) => (
            <div key={title} className="rounded-md border border-[#1e2633] bg-[#090c10] px-3 py-2.5 space-y-0.5">
              <p className="font-mono font-medium text-amber-400">{title}</p>
              <p className="text-slate-400">{desc}</p>
            </div>
          ))}
        </div>

        {lastExportInfo && (
          <div className="rounded-md border border-emerald-500/30 bg-emerald-950/20 px-4 py-2.5 flex items-center gap-2 text-xs text-emerald-300">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              Exportado <span className="font-mono text-slate-100">{lastExportInfo.filename}</span>{" "}
              ({NUMBER_FORMAT.format(lastExportInfo.anmRecords)} registros ANM reales ·{" "}
              {lastExportInfo.secretsFound} secretos detectados antes de la descarga).
            </span>
          </div>
        )}
      </section>
    </div>
  );
}
