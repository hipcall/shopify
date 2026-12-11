import { authenticate } from "../shopify.server";
import db from "../db.server";

// Mandatory privacy webhooks.
// authenticate.webhook verifies Shopify's HMAC signature and answers 401 itself
// when it is missing or wrong, which is what the App Store review checks for.
//
// What this app stores:
// - Per shop: the Hipcall secret (encrypted), the signing key and Shopify
//   sessions. No customer data.
// - Customer names, emails and phone numbers are never stored or logged here.
//   They pass from the storefront straight to Hipcall, which holds the chat
//   history; requests about that data go to Hipcall.
export const action = async ({ request }) => {
  const { shop, topic } = await authenticate.webhook(request);
  const normalized = String(topic).toLowerCase().replace(/_/g, "/");

  switch (normalized) {
    case "customers/data/request":
    case "customers/data_request":
      // Nothing to export: no customer data is stored by this app.
      console.log(`customers/data_request for ${shop}: no customer data stored`);
      break;

    case "customers/redact":
      // Nothing to delete: no customer data is stored by this app.
      console.log(`customers/redact for ${shop}: no customer data stored`);
      break;

    case "shop/redact":
      // Sent 48 hours after uninstall: remove everything kept for the shop.
      await db.hipcallConfig.deleteMany({ where: { shop } });
      await db.session.deleteMany({ where: { shop } });
      console.log(`shop/redact for ${shop}: shop data deleted`);
      break;

    default:
      console.log(`Unhandled compliance topic ${topic} for ${shop}`);
  }

  return new Response(null, { status: 200 });
};
