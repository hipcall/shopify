import { redirect } from "react-router";
import styles from "./styles.module.css";

// Public landing page of the app server. Merchants normally never see it:
// Shopify opens the app from the admin with ?shop=..., which goes to /app.
// There is deliberately no "enter your shop domain" form (App Store apps must
// not ask merchants for their myshopify.com address).
export const loader = async ({ request }) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return null;
};

export default function App() {
  return (
    <div className={styles.index}>
      <div className={styles.content}>
        <h1 className={styles.heading}>Hipcall Live Chat for Shopify</h1>
        <p className={styles.text}>
          Add Hipcall live chat to your Shopify store and see logged-in
          customers as verified in your Hipcall inbox.
        </p>
        <ul className={styles.list}>
          <li>
            <strong>Install from your Shopify admin</strong>. Open the app from
            Apps in your Shopify admin to set it up.
          </li>
          <li>
            <strong>Verified customers</strong>. Logged-in customers&apos;
            names and emails reach your team signed and verified.
          </li>
          <li>
            <strong>No theme code</strong>. The chat is added with a theme app
            embed you can turn on and off in the theme editor.
          </li>
        </ul>
      </div>
    </div>
  );
}
