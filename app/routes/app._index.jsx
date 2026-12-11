import { useCallback, useEffect, useState } from "react";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { encrypt, randomKey } from "../crypto.server";
import { getLang, getStrings } from "../i18n";

// Non-secret settings and the storefront signing key are app-data metafields:
// they live on the app installation, only this app can read or write them, and
// the theme app extension reads them through `app.metafields.hipcall.*`.
// The Hipcall secret is stored encrypted in this app's database only.
const NAMESPACE = "hipcall";
const EMBED_HANDLE = "hipcall-chat"; // blocks/hipcall-chat.liquid

// Asks App Bridge whether our app embed is turned on in the store's theme.
// Returns "active" | "inactive" | "unknown".
// The embed is looked up by its own handle across all theme app extensions,
// because Shopify doesn't report the extension under our folder name.
// "unknown" when Shopify doesn't report the embed at all, so we never show a
// false "not turned on" warning.
async function readEmbedStatus(shopify) {
  if (typeof shopify?.app?.extensions !== "function") return "unknown";
  const extensions = await shopify.app.extensions();
  const embed = extensions
    .filter((ext) => ext.type === "theme_app_extension")
    .flatMap((ext) => ext.activations ?? [])
    .find((activation) => activation.handle === EMBED_HANDLE);
  if (!embed) return "unknown";
  return embed.status === "active" ? "active" : "inactive";
}
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATE_QUERY = `#graphql
  query HipcallState {
    currentAppInstallation {
      id
      settings: metafield(namespace: "hipcall", key: "settings") {
        jsonValue
      }
    }
    shop {
      myshopifyDomain
      primaryDomain {
        host
      }
    }
  }`;

const DELETE_MUTATION = `#graphql
  mutation HipcallDeleteLegacy($metafields: [MetafieldIdentifierInput!]!) {
    metafieldsDelete(metafields: $metafields) {
      userErrors {
        field
        message
      }
    }
  }`;

const SAVE_MUTATION = `#graphql
  mutation HipcallSave($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      userErrors {
        field
        message
      }
    }
  }`;

async function readState(admin) {
  const response = await admin.graphql(STATE_QUERY);
  const { data } = await response.json();
  return data;
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const data = await readState(admin);
  const config = await db.hipcallConfig.findUnique({
    where: { shop: session.shop },
  });

  const saved = data.currentAppInstallation.settings?.jsonValue ?? {};
  const shopDomain = data.shop.myshopifyDomain;
  const primaryHost = data.shop.primaryDomain?.host;
  const apiKey = process.env.SHOPIFY_API_KEY || "";

  return {
    lang: getLang(request),
    settings: {
      region: saved.region === "tr" ? "tr" : "global",
      widgetId: saved.widget_id ?? "",
      trackerId: saved.tracker_id ?? "",
      sendPhone: Boolean(saved.send_phone),
    },
    // The secret itself is never sent to the browser, only whether it is set.
    hasSecret: Boolean(config?.secretEnc),
    domains: [...new Set([shopDomain, primaryHost].filter(Boolean))],
    activateUrl: `https://${shopDomain}/admin/themes/current/editor?context=apps&template=index&activateAppId=${apiKey}/${EMBED_HANDLE}`,
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();

  const region = form.get("region") === "tr" ? "tr" : "global";
  const widgetId = String(form.get("widgetId") ?? "").trim();
  const trackerId = String(form.get("trackerId") ?? "").trim();
  const secret = String(form.get("secret") ?? "").trim();
  const sendPhone = form.get("sendPhone") !== null;

  const errors = {};
  if (!UUID_RE.test(widgetId)) {
    errors.widgetId = "invalid_widget_id";
  }
  if (trackerId && !UUID_RE.test(trackerId)) {
    errors.trackerId = "invalid_tracker_id";
  }
  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  // 1. The secret goes to our database, encrypted. Empty field = keep it.
  const existing = await db.hipcallConfig.findUnique({
    where: { shop: session.shop },
  });
  const signingKey = existing?.signingKey ?? randomKey();
  const secretEnc = secret ? encrypt(secret) : (existing?.secretEnc ?? null);

  await db.hipcallConfig.upsert({
    where: { shop: session.shop },
    create: { shop: session.shop, signingKey, secretEnc },
    update: { signingKey, secretEnc },
  });

  // 2. Non-secret settings and the signing key go to app-data metafields.
  const { currentAppInstallation } = await readState(admin);
  const ownerId = currentAppInstallation.id;

  const metafields = [
    {
      ownerId,
      namespace: NAMESPACE,
      key: "settings",
      type: "json",
      value: JSON.stringify({
        region,
        widget_id: widgetId,
        tracker_id: trackerId,
        send_phone: sendPhone,
        identify: Boolean(secretEnc),
      }),
    },
    {
      ownerId,
      namespace: NAMESPACE,
      key: "signing_key",
      type: "single_line_text_field",
      value: signingKey,
    },
  ];

  // 3. Remove the Hipcall secret that the first version kept in a metafield.
  await admin.graphql(DELETE_MUTATION, {
    variables: {
      metafields: [{ ownerId, namespace: NAMESPACE, key: "secret" }],
    },
  });

  const response = await admin.graphql(SAVE_MUTATION, {
    variables: { metafields },
  });
  const json = await response.json();
  const userErrors = json.data?.metafieldsSet?.userErrors ?? [];

  if (userErrors.length > 0) {
    return {
      ok: false,
      errors: { form: userErrors.map((e) => e.message).join(" ") },
    };
  }

  return { ok: true };
};

export default function Index() {
  const { lang, settings, hasSecret, domains, activateUrl } = useLoaderData();
  const t = getStrings(lang);
  const fetcher = useFetcher();
  const shopify = useAppBridge();

  const saving = fetcher.state !== "idle";
  const [embedStatus, setEmbedStatus] = useState("checking");
  // A saved secret is not shown as an input until the merchant asks to replace
  // it, so the browser can't autofill a saved password into it by accident.
  const [editingSecret, setEditingSecret] = useState(false);
  const showSecretField = !hasSecret || editingSecret;

  const checkEmbed = useCallback(async () => {
    setEmbedStatus("checking");
    try {
      setEmbedStatus(await readEmbedStatus(shopify));
    } catch {
      setEmbedStatus("unknown");
    }
  }, [shopify]);

  // Check on load, and again when the merchant comes back from the theme
  // editor tab.
  useEffect(() => {
    checkEmbed();
    window.addEventListener("focus", checkEmbed);
    return () => window.removeEventListener("focus", checkEmbed);
  }, [checkEmbed]);
  const errors = fetcher.data?.errors ?? {};

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) {
      shopify.toast.show(t.saved);
      setEditingSecret(false);
    }
  }, [fetcher.state, fetcher.data, shopify, t]);

  const handleSubmit = (event) => {
    event.preventDefault();
    fetcher.submit(new FormData(event.currentTarget), { method: "post" });
  };

  return (
    <s-page heading="Hipcall Live Chat">
      {!settings.widgetId && (
        <s-banner tone="info" heading={t.welcome.heading}>
          {t.welcome.body}
        </s-banner>
      )}

      <form onSubmit={handleSubmit}>
        <s-section heading={t.widget.heading}>
          <s-stack gap="base">
            {errors.form && (
              <s-banner tone="critical" heading={t.saveFailed}>
                {errors.form}
              </s-banner>
            )}

            <s-select label={t.widget.region} name="region" value={settings.region}>
              <s-option value="global">{t.widget.regionGlobal}</s-option>
              <s-option value="tr">{t.widget.regionTr}</s-option>
            </s-select>

            <s-text-field
              label={t.widget.widgetId}
              name="widgetId"
              value={settings.widgetId}
              details={t.widget.widgetIdHelp}
              autocomplete="off"
              {...(errors.widgetId ? { error: t.errors[errors.widgetId] } : {})}
            />

            <s-text-field
              label={t.widget.trackerId}
              name="trackerId"
              value={settings.trackerId}
              autocomplete="off"
              {...(errors.trackerId ? { error: t.errors[errors.trackerId] } : {})}
            />
          </s-stack>
        </s-section>

        <s-section heading={t.identity.heading}>
          <s-stack gap="base">
            <s-paragraph>{t.identity.intro}</s-paragraph>

            <s-stack direction="inline" gap="small-200" alignItems="center">
              <s-text>{t.identity.secretLabel}</s-text>
              {hasSecret ? (
                <s-badge tone="success">{t.identity.saved}</s-badge>
              ) : (
                <s-badge>{t.identity.notSet}</s-badge>
              )}
            </s-stack>

            {showSecretField && (
              <s-password-field
                label={hasSecret ? t.identity.replaceSecret : t.identity.secret}
                name="secret"
                autocomplete="new-password"
                details={
                  hasSecret ? t.identity.keepSecretHelp : t.identity.secretHelp
                }
              />
            )}

            {hasSecret && (
              <s-stack direction="inline">
                <s-button
                  type="button"
                  variant="tertiary"
                  onClick={() => setEditingSecret((value) => !value)}
                >
                  {editingSecret
                    ? t.identity.cancelReplace
                    : t.identity.replaceSecret}
                </s-button>
              </s-stack>
            )}

            <s-checkbox
              label={t.identity.sendPhone}
              name="sendPhone"
              {...(settings.sendPhone ? { checked: true } : {})}
            />
          </s-stack>
        </s-section>

        <s-stack direction="inline" justifyContent="end">
          <s-button
            type="submit"
            variant="primary"
            {...(saving ? { loading: true } : {})}
          >
            {t.save}
          </s-button>
        </s-stack>
      </form>

      <s-section heading={t.embed.heading}>
        <s-stack gap="base">
          {embedStatus === "checking" && (
            <s-stack direction="inline" gap="small-200" alignItems="center">
              <s-spinner accessibilityLabel={t.embed.checking} size="base" />
              <s-text>{t.embed.checking}</s-text>
            </s-stack>
          )}

          {embedStatus === "active" && (
            <s-banner tone="success" heading={t.embed.activeHeading}>
              {t.embed.activeBody}
            </s-banner>
          )}

          {embedStatus === "inactive" && (
            <s-banner tone="warning" heading={t.embed.inactiveHeading}>
              {t.embed.inactiveBody}
            </s-banner>
          )}

          {embedStatus === "unknown" && (
            <s-paragraph>{t.embed.unknownBody}</s-paragraph>
          )}

          {(embedStatus === "inactive" || embedStatus === "unknown") && (
            <s-text color="subdued">{t.embed.canvasNote}</s-text>
          )}

          <s-stack direction="inline" gap="base">
            <s-button
              href={activateUrl}
              target="_blank"
              {...(embedStatus === "inactive" ? { variant: "primary" } : {})}
            >
              {t.embed.openEditor}
            </s-button>
            <s-button onClick={checkEmbed} variant="tertiary">
              {t.embed.checkAgain}
            </s-button>
          </s-stack>
        </s-stack>
      </s-section>

      <s-section heading={t.domains.heading}>
        <s-paragraph>{t.domains.body}</s-paragraph>
        <s-unordered-list>
          {domains.map((domain) => (
            <s-list-item key={domain}>{domain}</s-list-item>
          ))}
        </s-unordered-list>
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
