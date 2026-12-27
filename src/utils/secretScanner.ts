import type { SecretFinding } from "../types/lumina";

interface ScanRule {
  name: string;
  severity: SecretFinding["severity"];
  regex: RegExp;
  guidance: string;
}

const SCAN_RULES: ScanRule[] = [
  {
    name: "Google Cloud / Gemini API Key",
    severity: "critica",
    regex: /\bAIza[0-9A-Za-z_-]{30,45}\b/g,
    guidance: "Elimina o rota esta clave inmediatamente en Google Cloud Console y muévela a variables de entorno del servidor.",
  },
  {
    name: "OpenAI / Proveedor LLM Secret Key",
    severity: "critica",
    regex: /\bsk-[A-Za-z0-9_-]{20,}\b/g,
    guidance: "Revoca la clave en el panel del proveedor y usa un gestor de secretos en backend.",
  },
  {
    name: "GitHub Personal Access Token",
    severity: "critica",
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g,
    guidance: "Revoca el token en GitHub Settings > Developer settings.",
  },
  {
    name: "AWS Access Key ID",
    severity: "alta",
    regex: /\bAKIA[0-9A-Z]{16}\b/g,
    guidance: "Desactiva la llave en IAM y aplica credenciales temporales o roles.",
  },
  {
    name: "Bloque de llave privada PEM",
    severity: "critica",
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |PRIVATE )?KEY-----/g,
    guidance: "Nunca incluyas llaves privadas en repositorios, frontend ni prompts de chat.",
  },
  {
    name: "Token JWT detectado",
    severity: "alta",
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    guidance: "Evita fijar tokens de sesión en código fuente o configuraciones estáticas.",
  },
  {
    name: "Asignación de contraseña o secreto literal",
    severity: "media",
    regex: /(?:PASSWORD|SECRET|API_KEY|PRIVATE_KEY)\s*[:=]\s*["'][^"'\s]{8,}["']/gi,
    guidance: "Sustituye valores literales por placeholders vacíos en .env.example y usa Secrets.",
  },
];

function maskValue(raw: string): string {
  if (raw.length <= 10) return "••••••••";
  return `${raw.slice(0, 4)}••••${raw.slice(-4)}`;
}

export function scanTextForSecrets(text: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const lines = text.split(/\r?\n/);

  lines.forEach((lineText, idx) => {
    for (const rule of SCAN_RULES) {
      rule.regex.lastIndex = 0;
      let match = rule.regex.exec(lineText);
      while (match !== null) {
        findings.push({
          ruleName: rule.name,
          severity: rule.severity,
          preview: maskValue(match[0]),
          line: idx + 1,
          guidance: rule.guidance,
        });
        match = rule.regex.exec(lineText);
      }
    }
  });

  return findings;
}

export function isSafeHttpUrl(raw: string): boolean {
  if (!raw || typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
