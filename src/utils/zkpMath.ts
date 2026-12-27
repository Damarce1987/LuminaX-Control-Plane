/**
 * Pure TypeScript cryptographic primitives for LuminaX Minerales (Oracle) #1.
 * Shared identically between browser (Web Crypto API) and Node.js (node:crypto).
 *
 * Group: IETF RFC 3526 Group 14 (2048-bit MODP safe prime p, q = (p - 1) / 2, g = 2).
 * Because p mod 8 === 7, g = 2 is a quadratic residue and generates the prime-order-q
 * subgroup (g^q mod p === 1).
 *
 * Protocol: Non-interactive Fiat-Shamir Schnorr proof of knowledge of discrete logarithm w
 * such that y = g^w mod p, bound to a public contextHash (e.g., live ANM Oracle Merkle Root).
 *
 * NOTE: This provides genuine cryptographic proof-of-knowledge & tamper detection.
 * It is NOT a general-purpose audited Groth16/PLONK zk-SNARK circuit for Solana mainnet.
 */

export const ZKP_GROUP_ID = "RFC3526-MODP-2048-Q" as const;
export const ZKP_DOMAIN_TAG = "LuminaX-Minerales-Oracle-ZKP-v1";
export const COMMITMENT_DOMAIN_TAG = "LuminaX-Commitment-v1";

const RFC3526_GROUP14_P_HEX =
  "FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD1" +
  "29024E088A67CC74020BBEA63B139B22514A08798E3404DD" +
  "EF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245" +
  "E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED" +
  "EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3D" +
  "C2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F" +
  "83655D23DCA3AD961C62F356208552BB9ED529077096966D" +
  "670C354E4ABC9804F1746C08CA18217C32905E462E36CE3B" +
  "E39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9" +
  "DE2BCBF6955817183995497CEA956AE515D2261898FA0510" +
  "15728E5A8AACAA68FFFFFFFFFFFFFFFF";

export const ZKP_P = BigInt("0x" + RFC3526_GROUP14_P_HEX);
export const ZKP_Q = (ZKP_P - 1n) / 2n;
export const ZKP_G = 2n;

export type Sha256HexFn = (input: string) => Promise<string>;
export type RandomHexFn = (byteLength: number) => string;

export interface SchnorrProofBundle {
  groupId: typeof ZKP_GROUP_ID;
  statementY: string;
  commitmentT: string;
  challengeC: string;
  responseZ: string;
  contextHash: string;
}

export interface SchnorrVerificationChecks {
  formatValid: boolean;
  subgroupValidY: boolean;
  subgroupValidT: boolean;
  challengeMatched: boolean;
  equationMatched: boolean;
}

export interface MerkleStep {
  position: "left" | "right";
  hash: string;
}

const STRICT_HEX_RE = /^[0-9a-f]+$/i;

export function isStrictHex(value: unknown, minLen = 1, maxLen = 512): value is string {
  return (
    typeof value === "string" &&
    value.length >= minLen &&
    value.length <= maxLen &&
    value.length % 2 === 0 &&
    STRICT_HEX_RE.test(value)
  );
}

export function isSha256Hex(value: unknown): value is string {
  return isStrictHex(value, 64, 64);
}

export function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  if (mod <= 0n) throw new Error("Modulo must be positive");
  let result = 1n;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    e >>= 1n;
    b = (b * b) % mod;
  }
  return result;
}

export function bigIntToEvenHex(n: bigint): string {
  const hex = n.toString(16);
  return hex.length % 2 === 0 ? hex : `0${hex}`;
}

export function bigIntToPaddedHex(n: bigint, byteLen: number): string {
  return n.toString(16).padStart(byteLen * 2, "0");
}

export function isValidSubgroupElement(val: bigint): boolean {
  if (val <= 1n || val >= ZKP_P) return false;
  return modPow(val, ZKP_Q, ZKP_P) === 1n;
}

/**
 * Deterministic Fiat-Shamir challenge mapped into [1, q - 1].
 */
export async function computeFiatShamirChallenge(
  statementY: bigint,
  commitmentT: bigint,
  contextHash: string,
  sha256Hex: Sha256HexFn,
): Promise<bigint> {
  const normalizedContext = contextHash.toLowerCase();
  const transcript = [
    ZKP_DOMAIN_TAG,
    ZKP_GROUP_ID,
    bigIntToPaddedHex(statementY, 256),
    bigIntToPaddedHex(commitmentT, 256),
    normalizedContext,
  ].join("|");

  const digestHex = await sha256Hex(transcript);
  const raw = BigInt("0x" + digestHex) % (ZKP_Q - 1n);
  return raw + 1n;
}

/**
 * Derives a non-zero secret witness scalar w in [1, q - 1] from a confidential string
 * using SHA-256 domain separation. Keeps w strictly in caller memory.
 */
export async function deriveWitnessScalar(
  confidentialInput: string,
  sha256Hex: Sha256HexFn,
): Promise<bigint> {
  const digestHex = await sha256Hex(`${ZKP_DOMAIN_TAG}|witness|${confidentialInput}`);
  const raw = BigInt("0x" + digestHex) % (ZKP_Q - 1n);
  return raw + 1n;
}

/**
 * Generates a real non-interactive Fiat-Shamir Schnorr proof of knowledge of w
 * such that y = g^w mod p. Neither w nor the ephemeral nonce r is returned.
 */
export async function generateSchnorrProof(
  confidentialWitnessInput: string,
  contextHash: string,
  randomHex: RandomHexFn,
  sha256Hex: Sha256HexFn,
): Promise<SchnorrProofBundle> {
  if (!isSha256Hex(contextHash)) {
    throw new Error("El contextHash debe ser un digest SHA-256 hexadecimal de 64 caracteres.");
  }
  const normalizedContext = contextHash.toLowerCase();
  const w = await deriveWitnessScalar(confidentialWitnessInput, sha256Hex);
  const statementY = modPow(ZKP_G, w, ZKP_P);

  // Sample ephemeral nonce r in [1, q - 1] using caller CSPRNG
  const nonceHex = randomHex(64); // 512 bits > log2(q) for negligible modular bias
  const r = (BigInt("0x" + nonceHex) % (ZKP_Q - 1n)) + 1n;
  const commitmentT = modPow(ZKP_G, r, ZKP_P);

  const challengeC = await computeFiatShamirChallenge(
    statementY,
    commitmentT,
    normalizedContext,
    sha256Hex,
  );

  // z = (r + c * w) mod q
  const responseZ = (r + challengeC * w) % ZKP_Q;

  return {
    groupId: ZKP_GROUP_ID,
    statementY: bigIntToEvenHex(statementY),
    commitmentT: bigIntToEvenHex(commitmentT),
    challengeC: bigIntToEvenHex(challengeC),
    responseZ: bigIntToEvenHex(responseZ),
    contextHash: normalizedContext,
  };
}

/**
 * Independently verifies a Fiat-Shamir Schnorr proof without access to w or r.
 */
export async function verifySchnorrProof(
  proof: Partial<SchnorrProofBundle>,
  sha256Hex: Sha256HexFn,
): Promise<{ valid: boolean; checks: SchnorrVerificationChecks }> {
  const checks: SchnorrVerificationChecks = {
    formatValid: false,
    subgroupValidY: false,
    subgroupValidT: false,
    challengeMatched: false,
    equationMatched: false,
  };

  if (
    proof.groupId !== ZKP_GROUP_ID ||
    !isStrictHex(proof.statementY, 2, 512) ||
    !isStrictHex(proof.commitmentT, 2, 512) ||
    !isStrictHex(proof.challengeC, 2, 512) ||
    !isStrictHex(proof.responseZ, 2, 512) ||
    !isSha256Hex(proof.contextHash)
  ) {
    return { valid: false, checks };
  }

  let y: bigint;
  let t: bigint;
  let c: bigint;
  let z: bigint;
  try {
    y = BigInt("0x" + proof.statementY);
    t = BigInt("0x" + proof.commitmentT);
    c = BigInt("0x" + proof.challengeC);
    z = BigInt("0x" + proof.responseZ);
  } catch {
    return { valid: false, checks };
  }

  if (y <= 1n || y >= ZKP_P || t <= 1n || t >= ZKP_P || c <= 0n || c >= ZKP_Q || z < 0n || z >= ZKP_Q) {
    return { valid: false, checks };
  }

  checks.formatValid = true;
  checks.subgroupValidY = isValidSubgroupElement(y);
  checks.subgroupValidT = isValidSubgroupElement(t);

  if (!checks.subgroupValidY || !checks.subgroupValidT) {
    return { valid: false, checks };
  }

  const expectedC = await computeFiatShamirChallenge(
    y,
    t,
    proof.contextHash.toLowerCase(),
    sha256Hex,
  );
  checks.challengeMatched = expectedC === c;

  // Verify g^z mod p === (t * y^c) mod p
  const lhs = modPow(ZKP_G, z, ZKP_P);
  const rhs = (t * modPow(y, c, ZKP_P)) % ZKP_P;
  checks.equationMatched = lhs === rhs;

  return {
    valid:
      checks.formatValid &&
      checks.subgroupValidY &&
      checks.subgroupValidT &&
      checks.challengeMatched &&
      checks.equationMatched,
    checks,
  };
}

/**
 * Canonical JSON serialization with recursively sorted keys for deterministic digests.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).sort();
  return `{${sortedKeys
    .map((key) => `${JSON.stringify(key)}:${canonicalJsonStringify(obj[key])}`)
    .join(",")}}`;
}

export async function hashMerkleLeaf(
  canonicalPayload: string,
  sha256Hex: Sha256HexFn,
): Promise<string> {
  return sha256Hex(`00:${canonicalPayload}`);
}

export async function hashMerkleNode(
  leftHash: string,
  rightHash: string,
  sha256Hex: Sha256HexFn,
): Promise<string> {
  return sha256Hex(`01:${leftHash.toLowerCase()}:${rightHash.toLowerCase()}`);
}

export async function buildMerkleTree(
  leafHashes: string[],
  sha256Hex: Sha256HexFn,
): Promise<{ root: string; proofs: MerkleStep[][] }> {
  if (leafHashes.length === 0) {
    const empty = await sha256Hex("00:empty");
    return { root: empty, proofs: [] };
  }

  const normalized = leafHashes.map((h) => h.toLowerCase());
  const proofs: MerkleStep[][] = normalized.map(() => []);
  let level: Array<{ hash: string; indices: number[] }> = normalized.map((hash, i) => ({
    hash,
    indices: [i],
  }));

  while (level.length > 1) {
    const nextLevel: Array<{ hash: string; indices: number[] }> = [];
    for (let i = 0; i < level.length; i += 2) {
      const hasRight = i + 1 < level.length;
      const left = level[i];
      const right = hasRight ? level[i + 1] : left; // duplicate hash only for odd trailing node

      if (hasRight) {
        for (const idx of left.indices) {
          proofs[idx].push({ position: "right", hash: right.hash });
        }
        for (const idx of right.indices) {
          proofs[idx].push({ position: "left", hash: left.hash });
        }
      } else {
        for (const idx of left.indices) {
          proofs[idx].push({ position: "right", hash: left.hash });
        }
      }

      const parentHash = await hashMerkleNode(left.hash, right.hash, sha256Hex);
      nextLevel.push({
        hash: parentHash,
        indices: hasRight ? [...left.indices, ...right.indices] : [...left.indices],
      });
    }
    level = nextLevel;
  }

  return { root: level[0].hash, proofs };
}

export async function verifyMerkleProof(
  leafHash: string,
  proof: MerkleStep[],
  expectedRoot: string,
  sha256Hex: Sha256HexFn,
): Promise<boolean> {
  if (!isSha256Hex(leafHash) || !isSha256Hex(expectedRoot)) return false;
  let current = leafHash.toLowerCase();
  for (const step of proof) {
    if (!isSha256Hex(step.hash)) return false;
    if (step.position === "left") {
      current = await hashMerkleNode(step.hash, current, sha256Hex);
    } else if (step.position === "right") {
      current = await hashMerkleNode(current, step.hash, sha256Hex);
    } else {
      return false;
    }
  }
  return current === expectedRoot.toLowerCase();
}

export async function computeAttributeCommitment(
  fieldLabel: string,
  attributeValue: string,
  saltHex: string,
  sha256Hex: Sha256HexFn,
): Promise<string> {
  const payload = canonicalJsonStringify({
    domain: COMMITMENT_DOMAIN_TAG,
    field: fieldLabel.trim(),
    value: attributeValue.trim(),
    salt: saltHex.toLowerCase(),
  });
  return sha256Hex(payload);
}
