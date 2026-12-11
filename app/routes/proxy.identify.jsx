import { authenticate } from "../shopify.server";
import db from "../db.server";
import { decrypt, hmacHex, safeEqualHex } from "../crypto.server";

// Storefront: POST /apps/hipcall/identify  ->  here, via the Shopify app proxy.
//
// Trust chain:
// 1. authenticate.public.appProxy checks Shopify's signature, so `shop` and
//    `logged_in_customer_id` in the query string are genuine.
// 2. The theme extension signed "<customer id>:<email>" with this shop's
//    signing key while rendering the page on Shopify's servers. Checking that
//    signature against the logged-in customer id proves the email belongs to
//    the customer who is making this request.
// 3. Only then is the Hipcall secret (kept on this server) used to compute
//    user_hash. The secret never leaves this server.

const json = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store, private" },
  });

export const action = async ({ request }) => {
  await authenticate.public.appProxy(request);

  const url = new URL(request.url);
  const shop = url.searchParams.get("shop");
  const customerId = url.searchParams.get("logged_in_customer_id");

  if (!shop || !customerId) {
    return json({ error: "not_logged_in" }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }

  const email = typeof body?.email === "string" ? body.email : "";
  const sig = typeof body?.sig === "string" ? body.sig : "";
  if (!email || !sig || email.length > 320) {
    return json({ error: "bad_request" }, 400);
  }

  const config = await db.hipcallConfig.findUnique({ where: { shop } });
  if (!config?.secretEnc) {
    return json({ error: "not_configured" }, 404);
  }

  const expected = hmacHex(config.signingKey, `${customerId}:${email}`);
  if (!safeEqualHex(sig, expected)) {
    return json({ error: "invalid_signature" }, 403);
  }

  const userHash = hmacHex(decrypt(config.secretEnc), email);
  return json({ user_hash: userHash });
};

// Anything other than POST is not part of this endpoint.
export const loader = () => json({ error: "method_not_allowed" }, 405);
