import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { login } from "../../shopify.server";

// Shopify installs and opens the app from the admin, so merchants never need
// this page. App Store rules don't allow asking merchants to type their shop
// domain, so there is no form here: a request that already carries ?shop=
// goes straight to Shopify's install/authorization flow, anything else gets
// a short pointer back to the Shopify admin.
export const loader = async ({ request }) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    // Redirects to Shopify for a valid shop domain.
    await login(request);
  }

  return null;
};

export default function Auth() {
  return (
    <AppProvider embedded={false}>
      <s-page>
        <s-section heading="Hipcall Live Chat">
          <s-paragraph>
            Open Hipcall Live Chat from Apps in your Shopify admin.
          </s-paragraph>
        </s-section>
      </s-page>
    </AppProvider>
  );
}
