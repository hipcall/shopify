import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../app/shopify.server", () => ({
  authenticate: { admin: vi.fn() },
  login: vi.fn(),
}));

const { authenticate, login } = await import("../../app/shopify.server");
const appRoute = await import("../../app/routes/app");
const indexRoute = await import("../../app/routes/_index/route");
const loginRoute = await import("../../app/routes/auth.login/route");
const authRoute = await import("../../app/routes/auth.$");
const { loginErrorMessage } = await import("../../app/routes/auth.login/error.server");
const { LoginErrorType } = await import("@shopify/shopify-app-react-router/server");

beforeEach(() => {
  authenticate.admin.mockResolvedValue({});
});

describe("/app layout loader", () => {
  it("authenticates and passes the API key and language", async () => {
    vi.stubEnv("SHOPIFY_API_KEY", "api-key-1");
    const request = new Request("https://app.test/app?locale=tr");

    expect(await appRoute.loader({ request })).toEqual({ apiKey: "api-key-1", lang: "tr" });
    expect(authenticate.admin).toHaveBeenCalledWith(request);
  });

  it("does not render when authentication redirects", async () => {
    authenticate.admin.mockRejectedValue(new Response(null, { status: 302 }));
    await expect(appRoute.loader({ request: new Request("https://app.test/app") })).rejects.toMatchObject({
      status: 302,
    });
  });
});

describe("landing page loader", () => {
  it("sends requests from the Shopify admin to /app with their query", async () => {
    const request = new Request("https://app.test/?shop=demo.myshopify.com&host=abc");
    const error = await indexRoute.loader({ request }).catch((e) => e);

    expect(error).toBeInstanceOf(Response);
    expect(error.status).toBe(302);
    expect(error.headers.get("Location")).toBe("/app?shop=demo.myshopify.com&host=abc");
  });

  it("shows the page otherwise", async () => {
    expect(await indexRoute.loader({ request: new Request("https://app.test/") })).toBeNull();
  });
});

describe("/auth/login loader", () => {
  it("starts Shopify's login only when ?shop= is present", async () => {
    const withShop = new Request("https://app.test/auth/login?shop=demo.myshopify.com");
    expect(await loginRoute.loader({ request: withShop })).toBeNull();
    expect(login).toHaveBeenCalledWith(withShop);

    login.mockClear();
    expect(await loginRoute.loader({ request: new Request("https://app.test/auth/login") })).toBeNull();
    expect(login).not.toHaveBeenCalled();
  });
});

describe("/auth/* loader", () => {
  it("hands the request to authenticate.admin", async () => {
    const request = new Request("https://app.test/auth/callback");
    expect(await authRoute.loader({ request })).toBeNull();
    expect(authenticate.admin).toHaveBeenCalledWith(request);
  });
});

describe("loginErrorMessage", () => {
  it("maps Shopify's login errors to messages", () => {
    expect(loginErrorMessage({ shop: LoginErrorType.MissingShop })).toEqual({
      shop: "Please enter your shop domain to log in",
    });
    expect(loginErrorMessage({ shop: LoginErrorType.InvalidShop })).toEqual({
      shop: "Please enter a valid shop domain to log in",
    });
    expect(loginErrorMessage({})).toEqual({});
    expect(loginErrorMessage(undefined)).toEqual({});
  });
});
