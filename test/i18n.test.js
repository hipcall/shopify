import { describe, expect, it } from "vitest";
import { getLang, getStrings } from "../app/i18n";

const request = (url, headers = {}) => new Request(url, { headers });

describe("getLang", () => {
  it("follows Shopify's ?locale= parameter", () => {
    expect(getLang(request("https://app.test/app?locale=tr"))).toBe("tr");
    expect(getLang(request("https://app.test/app?locale=tr-TR"))).toBe("tr");
    expect(getLang(request("https://app.test/app?locale=de"))).toBe("en");
  });

  it("falls back to Accept-Language, then English", () => {
    expect(
      getLang(request("https://app.test/app", { "accept-language": "TR,en;q=0.8" })),
    ).toBe("tr");
    expect(
      getLang(request("https://app.test/app", { "accept-language": "fr-FR" })),
    ).toBe("en");
    expect(getLang(request("https://app.test/app"))).toBe("en");
  });

  it("prefers ?locale= over Accept-Language", () => {
    expect(
      getLang(request("https://app.test/app?locale=en", { "accept-language": "tr" })),
    ).toBe("en");
  });
});

describe("getStrings", () => {
  // Every key path with a string value, e.g. "embed.heading".
  const keys = (obj, prefix = "") =>
    Object.entries(obj).flatMap(([k, v]) =>
      typeof v === "string" ? [prefix + k] : keys(v, `${prefix}${k}.`),
    );

  it("returns Turkish for tr and English otherwise", () => {
    expect(getStrings("tr").save).toBe("Kaydet");
    expect(getStrings("en").save).toBe("Save");
    expect(getStrings("de").save).toBe("Save");
  });

  it("has every English string in Turkish, and nothing more", () => {
    expect(keys(getStrings("tr")).sort()).toEqual(keys(getStrings("en")).sort());
  });

  it("has no empty strings", () => {
    for (const lang of ["en", "tr"]) {
      const t = getStrings(lang);
      for (const key of keys(t)) {
        const value = key.split(".").reduce((o, k) => o[k], t);
        expect(value.trim(), `${lang}: ${key}`).not.toBe("");
      }
    }
  });
});
