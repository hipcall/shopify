import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../app/shopify.server", () => ({
  authenticate: { admin: vi.fn() },
}));
vi.mock("../../app/db.server", () => ({
  default: { hipcallConfig: { findUnique: vi.fn(), upsert: vi.fn() } },
}));

const { authenticate } = await import("../../app/shopify.server");
const { default: db } = await import("../../app/db.server");
const { decrypt } = await import("../../app/crypto.server");
const { action, loader } = await import("../../app/routes/app._index");

const SHOP = "demo.myshopify.com";
const OWNER_ID = "gid://shopify/AppInstallation/1";
const WIDGET_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const TRACKER_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

const jsonResponse = (data) => ({ json: async () => data });

// admin.graphql answers by operation name; every call is recorded.
function fakeAdmin({ settings = null, primaryHost = "shop.example.com", userErrors = [] } = {}) {
  const graphql = vi.fn(async (query) => {
    if (query.includes("query HipcallState")) {
      return jsonResponse({
        data: {
          currentAppInstallation: { id: OWNER_ID, settings: settings && { jsonValue: settings } },
          shop: { myshopifyDomain: SHOP, primaryDomain: primaryHost && { host: primaryHost } },
        },
      });
    }
    if (query.includes("mutation HipcallDeleteLegacy")) {
      return jsonResponse({ data: { metafieldsDelete: { userErrors: [] } } });
    }
    if (query.includes("mutation HipcallSave")) {
      return jsonResponse({ data: { metafieldsSet: { userErrors } } });
    }
    throw new Error(`unexpected query: ${query}`);
  });
  return { graphql };
}

function useAdmin(options) {
  const admin = fakeAdmin(options);
  authenticate.admin.mockResolvedValue({ admin, session: { shop: SHOP } });
  return admin;
}

function postForm(fields) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return new Request("https://app.test/app", { method: "POST", body: form });
}

const savedMetafields = (admin) =>
  admin.graphql.mock.calls.find(([q]) => q.includes("mutation HipcallSave"))[1].variables
    .metafields;

beforeEach(() => {
  vi.stubEnv("SHOPIFY_API_SECRET", "test-app-secret");
  vi.stubEnv("SHOPIFY_API_KEY", "api-key-1");
  db.hipcallConfig.findUnique.mockResolvedValue(null);
});

describe("settings loader", () => {
  it("returns the saved settings, never the secret itself", async () => {
    useAdmin({
      settings: { region: "tr", widget_id: WIDGET_ID, tracker_id: TRACKER_ID, send_phone: true },
    });
    db.hipcallConfig.findUnique.mockResolvedValue({ secretEnc: "v1:...", signingKey: "k" });

    const data = await loader({ request: new Request("https://app.test/app?locale=tr") });

    expect(data).toEqual({
      lang: "tr",
      settings: { region: "tr", widgetId: WIDGET_ID, trackerId: TRACKER_ID, sendPhone: true },
      hasSecret: true,
      domains: [SHOP, "shop.example.com"],
      activateUrl: `https://${SHOP}/admin/themes/current/editor?context=apps&template=index&activateAppId=api-key-1/hipcall-chat`,
    });
    expect(JSON.stringify(data)).not.toContain("v1:");
  });

  it("has defaults for a shop that has not saved anything yet", async () => {
    useAdmin({ settings: null, primaryHost: null });
    vi.stubEnv("SHOPIFY_API_KEY", "");

    const data = await loader({ request: new Request("https://app.test/app") });

    expect(data.lang).toBe("en");
    expect(data.settings).toEqual({ region: "global", widgetId: "", trackerId: "", sendPhone: false });
    expect(data.hasSecret).toBe(false);
    expect(data.domains).toEqual([SHOP]);
    expect(data.activateUrl).toContain("activateAppId=/hipcall-chat");
  });

  it("lists the shop domain once when it is also the primary domain", async () => {
    useAdmin({ primaryHost: SHOP });
    const data = await loader({ request: new Request("https://app.test/app") });
    expect(data.domains).toEqual([SHOP]);
  });
});

describe("settings action", () => {
  it("rejects a widget ID or tracker ID that is not a UUID", async () => {
    const admin = useAdmin();

    expect(await action({ request: postForm({ widgetId: "nope", trackerId: "bad" }) })).toEqual({
      ok: false,
      errors: { widgetId: "invalid_widget_id", trackerId: "invalid_tracker_id" },
    });
    expect(db.hipcallConfig.upsert).not.toHaveBeenCalled();
    expect(admin.graphql).not.toHaveBeenCalled();
  });

  it("saves a first configuration: encrypted secret, new signing key, metafields", async () => {
    const admin = useAdmin();

    const result = await action({
      request: postForm({
        region: "tr",
        widgetId: ` ${WIDGET_ID} `,
        trackerId: TRACKER_ID,
        secret: "hc-secret",
        sendPhone: "on",
      }),
    });

    expect(result).toEqual({ ok: true });

    const { create, update, where } = db.hipcallConfig.upsert.mock.calls[0][0];
    expect(where).toEqual({ shop: SHOP });
    expect(create.signingKey).toMatch(/^[0-9a-f]{64}$/);
    expect(decrypt(create.secretEnc)).toBe("hc-secret");
    expect(update).toEqual({ signingKey: create.signingKey, secretEnc: create.secretEnc });

    const [settings, signingKey] = savedMetafields(admin);
    expect(settings).toMatchObject({ ownerId: OWNER_ID, namespace: "hipcall", key: "settings", type: "json" });
    expect(JSON.parse(settings.value)).toEqual({
      region: "tr",
      widget_id: WIDGET_ID,
      tracker_id: TRACKER_ID,
      send_phone: true,
      identify: true,
    });
    expect(signingKey).toEqual({
      ownerId: OWNER_ID,
      namespace: "hipcall",
      key: "signing_key",
      type: "single_line_text_field",
      value: create.signingKey,
    });
    // The secret never goes into a metafield.
    expect(JSON.stringify(savedMetafields(admin))).not.toContain("hc-secret");
  });

  it("removes the secret metafield the first version kept", async () => {
    const admin = useAdmin();
    await action({ request: postForm({ widgetId: WIDGET_ID }) });

    const call = admin.graphql.mock.calls.find(([q]) => q.includes("mutation HipcallDeleteLegacy"));
    expect(call[1].variables.metafields).toEqual([
      { ownerId: OWNER_ID, namespace: "hipcall", key: "secret" },
    ]);
  });

  it("keeps the saved secret and signing key when the secret field is empty", async () => {
    const admin = useAdmin();
    db.hipcallConfig.findUnique.mockResolvedValue({ signingKey: "existing-key", secretEnc: "v1:saved" });

    await action({ request: postForm({ widgetId: WIDGET_ID, secret: "  " }) });

    expect(db.hipcallConfig.upsert.mock.calls[0][0].update).toEqual({
      signingKey: "existing-key",
      secretEnc: "v1:saved",
    });
    const settings = JSON.parse(savedMetafields(admin)[0].value);
    expect(settings).toMatchObject({ region: "global", tracker_id: "", send_phone: false, identify: true });
  });

  it("turns identity verification off when no secret was ever saved", async () => {
    const admin = useAdmin();
    await action({ request: postForm({ widgetId: WIDGET_ID }) });

    expect(db.hipcallConfig.upsert.mock.calls[0][0].create.secretEnc).toBeNull();
    expect(JSON.parse(savedMetafields(admin)[0].value).identify).toBe(false);
  });

  it("reports Shopify's metafield errors on the form", async () => {
    useAdmin({ userErrors: [{ message: "Value is too long." }, { message: "Try again." }] });

    expect(await action({ request: postForm({ widgetId: WIDGET_ID }) })).toEqual({
      ok: false,
      errors: { form: "Value is too long. Try again." },
    });
  });
});
