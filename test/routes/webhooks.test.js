import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../app/shopify.server", () => ({
  authenticate: { webhook: vi.fn() },
}));
vi.mock("../../app/db.server", () => ({
  default: {
    session: { update: vi.fn(), deleteMany: vi.fn() },
    hipcallConfig: { deleteMany: vi.fn() },
  },
}));

const { authenticate } = await import("../../app/shopify.server");
const { default: db } = await import("../../app/db.server");
const uninstalled = await import("../../app/routes/webhooks.app.uninstalled");
const scopesUpdate = await import("../../app/routes/webhooks.app.scopes_update");
const compliance = await import("../../app/routes/webhooks.compliance");

const SHOP = "demo.myshopify.com";
const request = () => new Request("https://app.test/webhooks", { method: "POST" });

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("app/uninstalled", () => {
  it("deletes the shop's sessions and Hipcall config", async () => {
    authenticate.webhook.mockResolvedValue({ shop: SHOP, session: { id: "s1" }, topic: "APP_UNINSTALLED" });

    const response = await uninstalled.action({ request: request() });

    expect(response.status).toBe(200);
    expect(db.session.deleteMany).toHaveBeenCalledWith({ where: { shop: SHOP } });
    expect(db.hipcallConfig.deleteMany).toHaveBeenCalledWith({ where: { shop: SHOP } });
  });

  it("still deletes the config when the session is already gone", async () => {
    authenticate.webhook.mockResolvedValue({ shop: SHOP, session: undefined, topic: "APP_UNINSTALLED" });

    await uninstalled.action({ request: request() });

    expect(db.session.deleteMany).not.toHaveBeenCalled();
    expect(db.hipcallConfig.deleteMany).toHaveBeenCalledWith({ where: { shop: SHOP } });
  });
});

describe("app/scopes_update", () => {
  it("stores the new scopes on the session", async () => {
    authenticate.webhook.mockResolvedValue({
      shop: SHOP,
      session: { id: "s1" },
      topic: "APP_SCOPES_UPDATE",
      payload: { current: ["read_products", "write_metafields"] },
    });

    const response = await scopesUpdate.action({ request: request() });

    expect(response.status).toBe(200);
    expect(db.session.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { scope: "read_products,write_metafields" },
    });
  });

  it("does nothing without a session", async () => {
    authenticate.webhook.mockResolvedValue({
      shop: SHOP,
      session: null,
      topic: "APP_SCOPES_UPDATE",
      payload: { current: [] },
    });

    await scopesUpdate.action({ request: request() });
    expect(db.session.update).not.toHaveBeenCalled();
  });
});

describe("compliance webhooks", () => {
  it.each(["CUSTOMERS_DATA_REQUEST", "customers/data_request", "CUSTOMERS_REDACT", "customers/redact"])(
    "%s: answers 200 and deletes nothing (no customer data is stored)",
    async (topic) => {
      authenticate.webhook.mockResolvedValue({ shop: SHOP, topic });

      const response = await compliance.action({ request: request() });

      expect(response.status).toBe(200);
      expect(db.session.deleteMany).not.toHaveBeenCalled();
      expect(db.hipcallConfig.deleteMany).not.toHaveBeenCalled();
    },
  );

  it.each(["SHOP_REDACT", "shop/redact"])("%s: deletes everything kept for the shop", async (topic) => {
    authenticate.webhook.mockResolvedValue({ shop: SHOP, topic });

    const response = await compliance.action({ request: request() });

    expect(response.status).toBe(200);
    expect(db.hipcallConfig.deleteMany).toHaveBeenCalledWith({ where: { shop: SHOP } });
    expect(db.session.deleteMany).toHaveBeenCalledWith({ where: { shop: SHOP } });
  });

  it("answers 200 to an unknown topic", async () => {
    authenticate.webhook.mockResolvedValue({ shop: SHOP, topic: "SOMETHING_NEW" });

    const response = await compliance.action({ request: request() });

    expect(response.status).toBe(200);
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("Unhandled compliance topic"));
  });

  it("lets authenticate.webhook reject an unsigned request", async () => {
    authenticate.webhook.mockRejectedValue(new Response(null, { status: 401 }));
    await expect(compliance.action({ request: request() })).rejects.toMatchObject({ status: 401 });
  });
});
