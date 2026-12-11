import crypto from "node:crypto";

// The encryption key is derived from the app's Shopify client secret, so no
// extra environment variable is needed. If the client secret is ever rotated,
// merchants have to re-enter their Hipcall secret key.
function encryptionKey() {
  const appSecret = process.env.SHOPIFY_API_SECRET;
  if (!appSecret) {
    throw new Error("SHOPIFY_API_SECRET is not set");
  }
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      appSecret,
      "hipcall-live-chat",
      "hipcall-secret-encryption-v1",
      32,
    ),
  );
}

export function encrypt(plainText) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv, tag, data].map((p) => (typeof p === "string" ? p : p.toString("base64"))).join(":");
}

export function decrypt(payload) {
  const [version, iv, tag, data] = payload.split(":");
  if (version !== "v1") {
    throw new Error("Unknown encryption version");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export function randomKey() {
  return crypto.randomBytes(32).toString("hex");
}

// Lowercase hex HMAC-SHA256, the same format as Liquid's hmac_sha256 filter
// and the format Hipcall expects for user_hash.
export function hmacHex(key, message) {
  return crypto.createHmac("sha256", key).update(message, "utf8").digest("hex");
}

export function safeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (!/^[0-9a-f]+$/i.test(a) || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}
