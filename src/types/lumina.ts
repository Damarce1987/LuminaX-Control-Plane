export type NavTab = "resumen" | "inventario" | "evaluador" | "interprete" | "estudio";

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
    liveTranslate: string;
    layeredSvg: string;
    interactiveWorld: string;
  };
}
