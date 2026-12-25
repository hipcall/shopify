// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The storefront script is an IIFE that runs on load; each test imports it afresh.
const WIDGET = "../../extensions/hipcall-widget/assets/hipcall-widget.js";
const WIDGET_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const SCRIPT_URL = `https://use.hipcall.com/widget/${WIDGET_ID}`;
const SESSION_KEY = `hipcall_session_${WIDGET_ID}`;
const PRECHAT_KEY = `hipcall_prechat_submitted_${WIDGET_ID}`;
const IDENTITY_KEY = `hipcall_shopify_identity_${WIDGET_ID}`;

const identity = { email: "ayse@example.com", name: "Ayşe", phone: "+905551112233", sig: "abc" };

async function load(config) {
  window.hipcallWp = config;
  vi.resetModules();
  await import(WIDGET);
}

const widgetScript = () => document.getElementById("hc");
const waitForWidget = () => vi.waitFor(() => expect(widgetScript()).not.toBeNull());
const queued = () => (window.hc?.q ?? []).map((args) => Array.from(args));

function okFetch(body = { user_hash: "hash-1" }) {
  return vi.fn().mockResolvedValue({ ok: true, json: async () => body });
}

function seedWidgetSession(previousIdentity) {
  localStorage.setItem(SESSION_KEY, "old-session");
  sessionStorage.setItem(SESSION_KEY, "old-session");
  localStorage.setItem(PRECHAT_KEY, "1");
  if (previousIdentity) localStorage.setItem(IDENTITY_KEY, previousIdentity);
}

const config = (extra = {}) => ({
  widgetId: WIDGET_ID,
  scriptUrl: SCRIPT_URL,
  identifyUrl: "/apps/hipcall/identify",
  identity: null,
  ...extra,
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  widgetScript()?.remove();
  delete window.hc;
  delete window.HipcallWidget;
  delete window.hipcallWp;
});

describe("hipcall-widget.js", () => {
  it("does nothing without a widget configuration", async () => {
    await load(undefined);
    await load({ widgetId: WIDGET_ID });
    expect(widgetScript()).toBeNull();
    expect(window.hc).toBeUndefined();
  });

  it("loads the widget for an anonymous visitor without asking the app", async () => {
    const fetch = okFetch();
    vi.stubGlobal("fetch", fetch);

    await load(config());

    expect(widgetScript().src).toBe(SCRIPT_URL);
    expect(widgetScript().async).toBe(true);
    expect(window.HipcallWidget).toBe("hc");
    expect(queued()).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("verifies a logged-in customer and passes them to the widget", async () => {
    const fetch = okFetch({ user_hash: "hash-1" });
    vi.stubGlobal("fetch", fetch);

    await load(config({ identity }));
    await waitForWidget();

    expect(fetch).toHaveBeenCalledWith("/apps/hipcall/identify", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ email: identity.email, sig: identity.sig }),
    });
    expect(queued()).toEqual([
      ["user", { email: identity.email, name: identity.name, user_hash: "hash-1", phone: identity.phone }],
    ]);
    expect(localStorage.getItem(IDENTITY_KEY)).toBe("hash-1");
    expect(sessionStorage.getItem(IDENTITY_KEY)).toBe("hash-1");
  });

  it("leaves the phone out when the shop does not send it", async () => {
    vi.stubGlobal("fetch", okFetch());
    await load(config({ identity: { ...identity, phone: null } }));
    await waitForWidget();

    expect(queued()[0][1]).not.toHaveProperty("phone");
  });

  it("keeps the chat session when the same customer comes back", async () => {
    vi.stubGlobal("fetch", okFetch({ user_hash: "hash-1" }));
    seedWidgetSession("hash-1");

    await load(config({ identity }));
    await waitForWidget();

    expect(localStorage.getItem(SESSION_KEY)).toBe("old-session");
  });

  it("clears the previous customer's chat when another customer logs in", async () => {
    vi.stubGlobal("fetch", okFetch({ user_hash: "hash-2" }));
    seedWidgetSession("hash-1");
    document.cookie = `${SESSION_KEY}=old; path=/`;

    await load(config({ identity }));
    await waitForWidget();

    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
    expect(localStorage.getItem(PRECHAT_KEY)).toBeNull();
    expect(document.cookie).not.toContain(SESSION_KEY);
    expect(localStorage.getItem(IDENTITY_KEY)).toBe("hash-2");
  });

  it("clears the chat when a verified customer has logged out", async () => {
    seedWidgetSession("hash-1");

    await load(config());

    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(localStorage.getItem(IDENTITY_KEY)).toBeNull();
    expect(widgetScript()).not.toBeNull();
  });

  it.each([
    ["the app answers with an error", () => vi.fn().mockResolvedValue({ ok: false, status: 403 })],
    ["the answer has no user_hash", () => okFetch({})],
    ["the request fails", () => vi.fn().mockRejectedValue(new TypeError("offline"))],
  ])("keeps the chat but sends no identity when %s", async (_name, makeFetch) => {
    vi.stubGlobal("fetch", makeFetch());
    seedWidgetSession("hash-1");

    await load(config({ identity }));
    await waitForWidget();

    expect(queued()).toEqual([]);
    // A failed verification is not a logout: the session and identity stay.
    expect(localStorage.getItem(SESSION_KEY)).toBe("old-session");
    expect(localStorage.getItem(IDENTITY_KEY)).toBe("hash-1");
  });

  it("gives up on verification after 4 seconds and loads the widget anyway", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));

      await load(config({ identity }));
      expect(widgetScript()).toBeNull();

      vi.advanceTimersByTime(4000);
      expect(widgetScript()).not.toBeNull();
      expect(queued()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips verification without a signature or fetch", async () => {
    vi.stubGlobal("fetch", undefined);
    await load(config({ identity }));
    expect(widgetScript()).not.toBeNull();
    widgetScript().remove();

    const fetch = okFetch();
    vi.stubGlobal("fetch", fetch);
    await load(config({ identity: { ...identity, sig: "" } }));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("still loads the widget when the browser blocks storage", async () => {
    vi.stubGlobal("fetch", okFetch({ user_hash: "hash-2" }));
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    const local = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", { configurable: true, get: blocked });
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(blocked);

    try {
      await load(config({ identity }));
      await waitForWidget();
      expect(getItem).toHaveBeenCalled();
      expect(queued()[0][0]).toBe("user");
    } finally {
      Object.defineProperty(window, "localStorage", local);
    }
  });
});
