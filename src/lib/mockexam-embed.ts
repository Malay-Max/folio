import crypto from "node:crypto";

export interface EncryptedEnvelope {
  alg: "A256GCM";
  iv: string;
  tag: string;
  ciphertext: string;
  issued_at: string;
}

function deriveKey(secret: string): Buffer {
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

export function encryptMockExamPayload(
  data: unknown,
  secret: string
): EncryptedEnvelope {
  const key = deriveKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(Buffer.from(JSON.stringify(data), "utf8")),
    cipher.final(),
  ]);
  return {
    alg: "A256GCM",
    iv: iv.toString("base64url"),
    tag: cipher.getAuthTag().toString("base64url"),
    ciphertext: encrypted.toString("base64url"),
    issued_at: new Date().toISOString(),
  };
}

export function decryptMockExamPayload<T = unknown>(
  envelope: EncryptedEnvelope,
  secret: string
): T {
  if (envelope.alg !== "A256GCM") {
    throw new Error(`Unsupported algorithm: ${envelope.alg}`);
  }
  const key = deriveKey(secret);
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(envelope.iv, "base64url")
  );
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64url"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, "base64url")),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString("utf8")) as T;
}

export function getMockExamConfig() {
  const apiUrl = (process.env.MOCKEXAM_API_URL || "").replace(/\/+$/, "");
  const token = process.env.MOCKEXAM_EMBED_TOKEN || "";
  const secret = process.env.MOCKEXAM_EMBED_SECRET || "";
  if (!apiUrl || !token || !secret) {
    return null;
  }
  return { apiUrl, token, secret };
}
