import { describe, it, expect } from "vitest";
import {
  encryptMockExamPayload,
  decryptMockExamPayload,
} from "../src/lib/mockexam-embed";

describe("mockexam-embed AES-256-GCM helpers", () => {
  const secret = "test-shared-secret-key-for-mockexam-pro";

  it("roundtrips JSON payloads cleanly", () => {
    const payload = {
      user_email: "student@example.com",
      session_type: "note_embed",
      time_spent_seconds: 42,
      answers: [
        { question_id: "q1", selected_option_key: "B" },
        { question_id: "q2", selected_option_key: null },
      ],
    };

    const envelope = encryptMockExamPayload(payload, secret);
    expect(envelope.alg).toBe("A256GCM");
    expect(envelope.iv).toBeTruthy();
    expect(envelope.tag).toBeTruthy();
    expect(envelope.ciphertext).toBeTruthy();
    expect(envelope.issued_at).toBeTruthy();

    const decrypted = decryptMockExamPayload<typeof payload>(envelope, secret);
    expect(decrypted).toEqual(payload);
  });

  it("rejects tampered ciphertext or auth tag", () => {
    const envelope = encryptMockExamPayload({ ok: true }, secret);
    const tampered = {
      ...envelope,
      tag: Buffer.from("0000000000000000").toString("base64url"),
    };
    expect(() => decryptMockExamPayload(tampered, secret)).toThrow();
  });

  it("rejects wrong decryption secret", () => {
    const envelope = encryptMockExamPayload({ ok: true }, secret);
    expect(() =>
      decryptMockExamPayload(envelope, "wrong-secret-key")
    ).toThrow();
  });

  it("rejects unsupported algorithm", () => {
    const envelope = encryptMockExamPayload({ ok: true }, secret);
    const badAlg = { ...envelope, alg: "A128GCM" as "A256GCM" };
    expect(() => decryptMockExamPayload(badAlg, secret)).toThrow(
      /Unsupported algorithm/
    );
  });
});
