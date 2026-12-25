import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../app/shopify.server", () => ({
  authenticate: { public: { appProxy: vi.fn() } },
}));
vi.mock("../../app/db.server", () => ({
  default: { hipcallConfig: { findUnique: vi.fn() } },
}));

const { authenticate } = await import("../../app/shopify.server");
const { default: db } = await import("../../app/db.server");
const { encrypt, hmacHex } = await import("../../app/crypto.server");
const { action, loader } = await import("../../app/routes/proxy.identify");

const SIGNING_KEY = "a".repeat(64);
const HIPCALL_SECRET = "hipcall-identity-secret";
const EMAIL = "ayse@example.com";
const CUSTOMER_ID = "7001";

// The request Shopify's app proxy forwards for a logged-in customer.
function proxyRequest(body, { customerId = CUSTOMER_ID, shop = "demo.myshopify.com" } = {}) {
  const url = new URL("https://app.test/proxy/identify");
  if (shop) url.searchParams.set("shop", shop);
  if (customerId) url.searchParams.set("logged_in_customer_id", customerId);
  return new Request(url, {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const signed = (email = EMAIL, customerId = CUSTOMER_ID) => ({
  email,
  sig: hmacHex(SIGNING_KEY, `${customerId}:${email}`),
});

async function call(request) {
  const response = await action({ request });
  return { status: response.status, body: await response.json(), response };
}

beforeEach(() => {
  vi.stubEnv("SHOPIFY_API_SECRET", "test-app-secret");
  authenticate.public.appProxy.mockResolvedValue({});
  db.hipcallConfig.findUnique.mockResolvedValue({
    shop: "demo.myshopify.com",
    signingKey: SIGNING_KEY,
    secretEnc: encrypt(HIPCALL_SECRET),
  });
});

describe("proxy.identify action", () => {
  it("returns the Hipcall user_hash for a correctly signed customer", async () => {
    const { status, body, response } = await call(proxyRequest(signed()));

    expect(status).toBe(200);
    expect(body).toEqual({ user_hash: hmacHex(HIPCALL_SECRET, EMAIL) });
    expect(response.headers.get("Cache-Control")).toBe("no-store, private");
    expect(db.hipcallConfig.findUnique).toHaveBeenCalledWith({
      where: { shop: "demo.myshopify.com" },
    });
  });

  it("checks Shopify's proxy signature first", async () => {
    authenticate.public.appProxy.mockRejectedValue(new Response(null, { status: 400 }));
    await expect(action({ request: proxyRequest(signed()) })).rejects.toBeInstanceOf(Response);
    expect(db.hipcallConfig.findUnique).not.toHaveBeenCalled();
  });

  it("rejects visitors who are not logged in", async () => {
    expect(await call(proxyRequest(signed(), { customerId: null }))).toMatchObject({
      status: 401,
      body: { error: "not_logged_in" },
    });
    expect(await call(proxyRequest(signed(), { shop: null }))).toMatchObject({ status: 401 });
  });

  it.each([
    ["invalid JSON", "{not json"],
    ["no email", { sig: "ab" }],
    ["no signature", { email: EMAIL }],
    ["a non-string email", { email: 42, sig: "ab" }],
    ["an over-long email", { email: `${"a".repeat(320)}@x.co`, sig: "ab" }],
  ])("rejects %s", async (_name, body) => {
    expect(await call(proxyRequest(body))).toMatchObject({
      status: 400,
      body: { error: "bad_request" },
    });
  });

  it("answers 404 when the shop has no Hipcall secret", async () => {
    db.hipcallConfig.findUnique.mockResolvedValue({ signingKey: SIGNING_KEY, secretEnc: null });
    expect(await call(proxyRequest(signed()))).toMatchObject({
      status: 404,
      body: { error: "not_configured" },
    });

    db.hipcallConfig.findUnique.mockResolvedValue(null);
    expect(await call(proxyRequest(signed()))).toMatchObject({ status: 404 });
  });

  it("refuses an email signed for another customer", async () => {
    // Signed for customer 7002, sent by logged-in customer 7001.
    expect(await call(proxyRequest(signed(EMAIL, "7002")))).toMatchObject({
      status: 403,
      body: { error: "invalid_signature" },
    });
  });

  it("refuses an email the signature does not cover", async () => {
    const body = { ...signed(), email: "someone-else@example.com" };
    expect(await call(proxyRequest(body))).toMatchObject({ status: 403 });
  });
});

describe("proxy.identify loader", () => {
  it("answers 405 to anything but POST", async () => {
    const response = loader();
    expect(response.status).toBe(405);
    expect(await response.json()).toEqual({ error: "method_not_allowed" });
  });
});
