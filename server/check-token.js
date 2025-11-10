// Quick script to verify Google Service Account auth and obtain an access token
// Load server/.env first, then fallback to repository root .env (same behavior as index.js)
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, ".env") });
require("dotenv").config({ path: path.resolve(__dirname, "..", ".env") });
const { GoogleAuth } = require("google-auth-library");

(async () => {
  try {
    const auth = new GoogleAuth({
      scopes: "https://www.googleapis.com/auth/cloud-platform",
    });
    const client = await auth.getClient();
    const tokenResp = await client.getAccessToken();
    const token = (tokenResp && (tokenResp.token || tokenResp)) || null;
    console.log("Obtained token:", token ? "[OK]" : "[NONE]");
    console.log(
      "If OK, you can use the token as Authorization: Bearer <token>"
    );
  } catch (e) {
    console.error("Auth error:", e.message || e);
    process.exit(1);
  }
})();
