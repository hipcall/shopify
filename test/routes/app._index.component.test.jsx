// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ loaderData: null, fetcher: null }));
const bridge = vi.hoisted(() => ({ shopify: null }));

vi.mock("react-router", () => ({
  useLoaderData: () => router.loaderData,
  useFetcher: () => router.fetcher,
}));
vi.mock("@shopify/app-bridge-react", () => ({ useAppBridge: () => bridge.shopify }));
vi.mock("../../app/shopify.server", () => ({ authenticate: {} }));
vi.mock("../../app/db.server", () => ({ default: {} }));

const { default: Index } = await import("../../app/routes/app._index");

const WIDGET_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

function loaderData(overrides = {}) {
  return {
    lang: "en",
    settings: { region: "global", widgetId: WIDGET_ID, trackerId: "", sendPhone: false },
    hasSecret: false,
    domains: ["demo.myshopify.com", "shop.example.com"],
    activateUrl: "https://demo.myshopify.com/admin/themes/current/editor?activateAppId=k/hipcall-chat",
    ...overrides,
  };
}

// App Bridge's app.extensions() result with our embed in the given state.
const extensionsWith = (status) => [
  { type: "ui_extension", activations: [{ handle: "hipcall-chat", status: "active" }] },
  { type: "theme_app_extension", activations: [{ handle: "other-embed", status: "active" }] },
  { type: "theme_app_extension", activations: [{ handle: "hipcall-chat", status }] },
];

function setup({ data = {}, fetcher = {}, extensions = extensionsWith("active") } = {}) {
  router.loaderData = loaderData(data);
  router.fetcher = { state: "idle", data: undefined, submit: vi.fn(), ...fetcher };
  bridge.shopify = {
    toast: { show: vi.fn() },
    app: { extensions: vi.fn().mockResolvedValue(extensions) },
  };
  return render(<Index />);
}

const byName = (container, name) => container.querySelector(`[name="${name}"]`);

// Polaris banners carry their heading as an attribute, not as text.
const banner = (heading) => document.querySelector(`s-banner[heading="${heading}"]`);
const findBanner = (heading) => waitFor(() => expect(banner(heading)).not.toBeNull());
const ON = "Chat is turned on in your theme";
const OFF = "Chat is not turned on in your theme yet";

beforeEach(() => {
  router.loaderData = null;
});

afterEach(cleanup);

describe("settings page", () => {
  it("shows the saved settings and the domains to allow", async () => {
    const { container } = setup();

    expect(byName(container, "widgetId").getAttribute("value")).toBe(WIDGET_ID);
    expect(byName(container, "region").getAttribute("value")).toBe("global");
    expect(screen.getByText("demo.myshopify.com")).toBeTruthy();
    expect(screen.getByText("shop.example.com")).toBeTruthy();
    expect(screen.queryByText(/Welcome!/)).toBeNull();
    await screen.findByText("Customers can see the chat on your store.");
  });

  it("welcomes a shop that has no widget ID yet, in Turkish when the admin is", async () => {
    setup({ data: { lang: "tr", settings: { ...loaderData().settings, widgetId: "" } } });

    expect(banner("Hoş geldiniz! Canlı desteğinizi yayına alalım")).not.toBeNull();
    expect(screen.getByText("Kaydet")).toBeTruthy();
    await screen.findByText("Müşterileriniz sohbeti mağazanızda görebilir.");
  });

  it("asks for the secret when none is saved", async () => {
    const { container } = setup({ data: { hasSecret: false } });

    expect(byName(container, "secret").getAttribute("label")).toBe("Secret key");
    expect(screen.getByText("Not set")).toBeTruthy();
    expect(screen.queryByText("Replace secret key")).toBeNull();
    await findBanner(ON);
  });

  it("hides a saved secret until the merchant asks to replace it", async () => {
    const { container } = setup({ data: { hasSecret: true } });

    expect(byName(container, "secret")).toBeNull();
    expect(screen.getByText("Saved")).toBeTruthy();

    fireEvent.click(screen.getByText("Replace secret key"));
    expect(byName(container, "secret").getAttribute("label")).toBe("Replace secret key");

    fireEvent.click(screen.getByText("Keep the saved key"));
    expect(byName(container, "secret")).toBeNull();
    await findBanner(ON);
  });

  it("submits the form through the fetcher", async () => {
    const { container } = setup();

    fireEvent.submit(container.querySelector("form"));

    expect(router.fetcher.submit).toHaveBeenCalledWith(expect.any(FormData), { method: "post" });
    await findBanner(ON);
  });

  it("shows field and form errors from the action", async () => {
    const { container } = setup({
      fetcher: {
        data: {
          ok: false,
          errors: { widgetId: "invalid_widget_id", trackerId: "invalid_tracker_id", form: "Value is too long." },
        },
      },
    });

    expect(byName(container, "widgetId").getAttribute("error")).toBe(
      "Enter the widget ID from your Hipcall panel.",
    );
    expect(byName(container, "trackerId").getAttribute("error")).toBe(
      "Enter a valid tracker ID or leave this empty.",
    );
    expect(banner("Settings could not be saved").textContent).toBe(
      "Value is too long.",
    );
    expect(bridge.shopify.toast.show).not.toHaveBeenCalled();
    await findBanner(ON);
  });

  it("shows a toast once saved and marks the button while saving", async () => {
    const saving = setup({ fetcher: { state: "submitting" } });
    expect(screen.getByText("Save").getAttribute("loading")).not.toBeNull();
    expect(bridge.shopify.toast.show).not.toHaveBeenCalled();
    await findBanner(ON);
    saving.unmount();

    setup({ fetcher: { state: "idle", data: { ok: true } } });
    expect(screen.getByText("Save").getAttribute("loading")).toBeNull();
    expect(bridge.shopify.toast.show).toHaveBeenCalledWith("Settings saved");
    await findBanner(ON);
  });
});

describe("theme embed status", () => {
  it("warns when the embed is off and makes the editor button primary", async () => {
    setup({ extensions: extensionsWith("inactive") });

    await findBanner(OFF);
    expect(screen.getByText(/Canvas themes/)).toBeTruthy();
    expect(screen.getByText("Open theme editor").getAttribute("variant")).toBe("primary");
    expect(screen.getByText("Open theme editor").getAttribute("href")).toBe(router.loaderData.activateUrl);
  });

  it.each([
    ["Shopify does not report the embed", () => vi.fn().mockResolvedValue([])],
    ["the lookup fails", () => vi.fn().mockRejectedValue(new Error("boom"))],
  ])("gives plain instructions when %s", async (_name, makeExtensions) => {
    setup();
    bridge.shopify.app.extensions = makeExtensions();
    fireEvent.click(screen.getByText("Check again"));

    await screen.findByText(/^Open the theme editor, turn on Hipcall Live Chat under App embeds and click Save\.$/);
    expect(banner(OFF)).toBeNull();
  });

  it("gives plain instructions when App Bridge cannot list extensions", async () => {
    router.loaderData = loaderData();
    router.fetcher = { state: "idle", submit: vi.fn() };
    bridge.shopify = { toast: { show: vi.fn() }, app: {} };
    render(<Index />);

    await screen.findByText(/^Open the theme editor, turn on Hipcall Live Chat under App embeds/);
  });

  it("shows a spinner while checking and checks again when the tab regains focus", async () => {
    setup({ extensions: extensionsWith("inactive") });
    expect(screen.getByText("Checking your theme…")).toBeTruthy();
    await findBanner(OFF);

    bridge.shopify.app.extensions.mockResolvedValue(extensionsWith("active"));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    await findBanner(ON);
    await waitFor(() => expect(bridge.shopify.app.extensions).toHaveBeenCalledTimes(2));
  });

  it("stops listening for focus after the page is closed", async () => {
    const { unmount } = setup();
    await findBanner(ON);
    unmount();

    window.dispatchEvent(new Event("focus"));
    expect(bridge.shopify.app.extensions).toHaveBeenCalledTimes(1);
  });
});
