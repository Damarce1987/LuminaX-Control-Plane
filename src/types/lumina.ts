export type NavTab = "resumen" | "inventario" | "anm" | "oracle" | "evaluador" | "interprete" | "estudio";

export type RecordKind =
  | "repositorio"
  | "servicio"
  | "dominio"
  | "espejo_externo"
  | "contrato_solana"
  | "documento_anm";

export type SourceTier = "autoritativo" | "espejo_externo" | "fixture_prueba";

export type VerificationStatus = "verificado" | "pendiente" | "bloqueado";

export type RuntimeEnvironment = "produccion" | "staging" | "devnet" | "local" | "test-fixture";

export interface InventoryRecord {
  id: string;
  name: string;
  kind: RecordKind;
  phase: 1 | 2 | 3 | 4 | 5;
  sourceTier: SourceTier;
  verificationStatus: VerificationStatus;
  environment: RuntimeEnvironment;
  owner: string;
  endpointOrRef: string;
  envVarKey: string;
  notes: string;
  updatedAt: string;
}

export interface RoadmapTask {
  id: string;
  label: string;
  done: boolean;
}

export interface RoadmapPhase {
  phase: 1 | 2 | 3 | 4 | 5;
  title: string;
  objective: string;
  tasks: RoadmapTask[];
}

export interface SecretFinding {
  ruleName: string;
  severity: "critica" | "alta" | "media";
  preview: string;
  line: number;
  guidance: string;
}

export interface NoulAnswer {
  type: "noul";
  noul: number;
  confidence: number;
}

export interface ChoiceAnswer {
  type: "choice";
  choice: string;
  probabilities: Record<string, number>;
  confidence: number;
}

export interface ScoreAnswer {
  type: "score";
  score: number;
  legend: Record<string, string>;
  probabilities: Record<string, number>;
  confidence: number;
}

export type DecisionAnswer = NoulAnswer | ChoiceAnswer | ScoreAnswer;

export interface DecisionApiResponse {
  model: string;
  preset: string;
  answers: Record<string, DecisionAnswer>;
  usage?: {
    total_input_tokens?: number;
    total_output_tokens?: number;
    total_tokens?: number;
  } | null;
}

export interface HealthStatus {
  ok: boolean;
  hasGeminiKey: boolean;
  capabilities: {
    decisionsApi: string;
    anmReportGenerator?: string;
    liveTranslate: string;
    layeredSvg: string;
    interactiveWorld: string;
  };
}

export type AnmLegalStatus =
  | "En regla"
  | "Con observaciones"
  | "Requiere subsanación"
  | "Pendiente de soporte oficial";

export interface AnmReportSection {
  encabezado: string;
  contenido: string;
}

export interface AnmNormativeRow {
  norma: string;
  requisito: string;
  estado: "Cumple" | "Parcial" | "Pendiente" | "No verificado";
  observacion: string;
}

export interface AnmRiskItem {
  riesgo: string;
  impacto: "Alto" | "Medio" | "Bajo";
  accionRecomendada: string;
}

export interface AnmRemediationStep {
  paso: string;
  responsable: string;
  plazoSugerido: string;
  evidenciaRequerida: string;
}

export interface AnmGeneratedReport {
  titulo: string;
  estadoLegalGlobal: AnmLegalStatus;
  resumenEjecutivo: string;
  secciones: AnmReportSection[];
  matrizNormativa: AnmNormativeRow[];
  riesgosYAlertas: AnmRiskItem[];
  planSubsanacion: AnmRemediationStep[];
  clausulaVerificacion: string;
}

export interface AnmReportApiResponse {
  id?: string;
  generatedAt: string;
  reportModel: string;
  validationModel: string;
  operador?: string;
  tituloMinero?: string;
  departamento?: string;
  municipio?: string;
  report: AnmGeneratedReport;
  validacionCalibrada: Record<string, DecisionAnswer> | null;
  licenseVerification?: AnmLicenseVerificationResponse | null;
  usage?: {
    total_input_tokens?: number;
    total_output_tokens?: number;
    total_tokens?: number;
  } | null;
}

export interface AnmLicenseSource {
  url: string;
  title: string;
  domain: string;
  isOfficialGov: boolean;
}

export interface AnmLicenseVerificationResponse {
  checkedAt: string;
  querySummary: string;
  searchModel: string;
  validationModel: string;
  findingsSummary: string;
  sources: AnmLicenseSource[];
  officialSourcesCount: number;
  calibratedMatch: Record<string, DecisionAnswer> | null;
}

export interface AnmOfficialSlice {
  id: string;
  name: string;
  value: number;
  datasetId: string;
  datasetName: string;
  portalUrl: string;
}

export interface AnmOfficialSourceMeta {
  datasetId: string;
  name: string;
  attribution: string;
  portalUrl: string;
  recordCount: number;
}

export interface AnmOfficialStatsResponse {
  fetchedAt: string;
  entity: string;
  portalHost: string;
  verificationCategories: AnmOfficialSlice[];
  rmnModalities: AnmOfficialSlice[];
  topDepartments: AnmOfficialSlice[];
  sources: AnmOfficialSourceMeta[];
}

export interface OracleMerkleProofStep {
  position: "left" | "right";
  hash: string;
}

export interface OracleDatasetLeaf {
  id: string;
  datasetId: string;
  name: string;
  portalUrl: string;
  recordCount: number;
  canonicalPayload: string;
  leafHash: string;
  merkleProof: OracleMerkleProofStep[];
}

export interface OracleSnapshotResponse {
  snapshotId: string;
  oracleName: string;
  environment: "staging-verificable";
  fetchedAt: string;
  entity: string;
  portalHost: string;
  merkleAlgorithm: "SHA-256 (0x00 leaf / 0x01 node)";
  merkleRoot: string;
  canonicalDigest: string;
  totalOfficialRecords: number;
  leaves: OracleDatasetLeaf[];
  zkpGroupId: string;
  mainnetContractActive: false;
}

export interface ZkpVerifyApiResponse {
  valid: boolean;
  groupId: string;
  checkedAt: string;
  checks: {
    formatValid: boolean;
    subgroupValidY: boolean;
    subgroupValidT: boolean;
    challengeMatched: boolean;
    equationMatched: boolean;
  };
  message: string;
}

export interface CommitmentVerifyApiResponse {
  valid: boolean;
  checkedAt: string;
  computedCommitment: string;
  merkleVerified: boolean | null;
  message: string;
}

export interface GeoAnmRecord {
  codigoExpediente: string;
  titular: string;
  mineral: string;
  municipio: string;
  departamento: string;
  codigoDane: string;
  datasetId: string;
  portalUrl: string;
}

export interface GeoAnmResponse {
  fetchedAt: string;
  datasetKey: "titulos" | "are";
  datasetId: string;
  datasetName: string;
  entity: string;
  portalUrl: string;
  selectedDepartment: string;
  departments: Array<{ name: string; count: number }>;
  topMinerals: Array<{ name: string; count: number }>;
  records: GeoAnmRecord[];
}

export interface ModelManifestEntry {
  id: string;
  endpoint: string;
  purpose: string;
  apiVersion: string;
  guardrail: string;
  requiresPaidKey: boolean;
}

export interface EcosystemSyncResponse {
  syncedAt: string;
  manifestId: string;
  manifestDigest: string;
  anm: {
    online: boolean;
    latencyMs: number;
    entity: string;
    portalHost: string;
    totalRecords: number;
    datasetCount: number;
    error: string | null;
  };
  gemini: {
    keyConfigured: boolean;
    serverSideOnly: true;
    antiHallucinationEnforced: true;
  };
  geoVision: {
    anmLiveDataReady: true;
    googleMapsKeyConfigured: boolean;
  };
  zkpOracle: {
    groupId: string;
    algorithm: string;
    witnessLocation: "browser-memory-only";
    environment: "staging-verificable";
    mainnetContractActive: false;
  };
  models: ModelManifestEntry[];
}


