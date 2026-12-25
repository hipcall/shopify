import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  decrypt,
  encrypt,
  hmacHex,
  randomKey,
  safeEqualHex,
} from "../app/crypto.server";

beforeEach(() => {
  vi.stubEnv("SHOPIFY_API_SECRET", "test-app-secret");
});

describe("encrypt / decrypt", () => {
  it("round-trips a secret", () => {
    const payload = encrypt("hipcall-secret-ş");
    expect(payload).toMatch(/^v1:[^:]+:[^:]+:[^:]+$/);
    expect(payload).not.toContain("hipcall-secret");
    expect(decrypt(payload)).toBe("hipcall-secret-ş");
  });

  it("uses a fresh IV every time", () => {
    expect(encrypt("same")).not.toBe(encrypt("same"));
  });

  it("rejects a tampered payload", () => {
    const [version, iv, tag, data] = encrypt("secret").split(":");
    const flipped = Buffer.from(data, "base64");
    flipped[0] ^= 0xff;
    const tampered = [version, iv, tag, flipped.toString("base64")].join(":");
    expect(() => decrypt(tampered)).toThrow();
  });

  it("rejects an unknown version", () => {
    const payload = encrypt("secret").replace(/^v1:/, "v2:");
    expect(() => decrypt(payload)).toThrow("Unknown encryption version");
  });

  it("cannot decrypt after the app secret changes", () => {
    const payload = encrypt("secret");
    vi.stubEnv("SHOPIFY_API_SECRET", "rotated");
    expect(() => decrypt(payload)).toThrow();
  });

  it("fails loudly without SHOPIFY_API_SECRET", () => {
    vi.stubEnv("SHOPIFY_API_SECRET", "");
    expect(() => encrypt("secret")).toThrow("SHOPIFY_API_SECRET is not set");
  });
});

describe("hmacHex", () => {
  it("is lowercase hex HMAC-SHA256, the format of Liquid's hmac_sha256", () => {
    // RFC 4231 test case 2.
    expect(hmacHex("Jefe", "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });
});

describe("randomKey", () => {
  it("returns 32 random bytes as hex", () => {
    const key = randomKey();
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(randomKey()).not.toBe(key);
  });
});

describe("safeEqualHex", () => {
  const sig = crypto.createHash("sha256").update("x").digest("hex");

  it("accepts equal hex strings, in any case", () => {
    expect(safeEqualHex(sig, sig)).toBe(true);
    expect(safeEqualHex(sig.toUpperCase(), sig)).toBe(true);
  });

  it("rejects different, malformed or missing values", () => {
    const other = crypto.createHash("sha256").update("y").digest("hex");
    expect(safeEqualHex(sig, other)).toBe(false);
    expect(safeEqualHex(sig.slice(2), sig)).toBe(false);
    expect(safeEqualHex("zz", "zz")).toBe(false);
    expect(safeEqualHex("", "")).toBe(false);
    expect(safeEqualHex(undefined, sig)).toBe(false);
    expect(safeEqualHex(sig, null)).toBe(false);
  });
});
