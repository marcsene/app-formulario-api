require("dotenv").config({ path: require("path").resolve(__dirname, ".env") });
require("dotenv").config({
  path: require("path").resolve(__dirname, "..", ".env"),
});
const { GoogleAuth } = require("google-auth-library");
const fetch = require("node-fetch");

(async function () {
  const url = process.env.GEMINI_API_URL;
  if (!url) {
    console.error("GEMINI_API_URL not set in .env");
    process.exit(1);
  }

  // Get token via GoogleAuth
  let headers = { "Content-Type": "application/json" };
  try {
    const auth = new GoogleAuth({
      scopes: "https://www.googleapis.com/auth/cloud-platform",
    });
    const client = await auth.getClient();
    const tokenResp = await client.getAccessToken();
    const token = (tokenResp && (tokenResp.token || tokenResp)) || null;
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch (e) {
    console.warn("Could not obtain token via GoogleAuth:", e.message || e);
  }

  const promptText =
    'Evaluar: Breve prueba de formato. Responde con JSON {"score":90,"summary":"ok"}';

  const shapes = [
    {
      name: "instances.contents.parts",
      body: {
        instances: [
          { contents: { role: "user", parts: [{ text: promptText }] } },
        ],
        parameters: { temperature: 0.0, maxOutputTokens: 200 },
      },
    },
    {
      name: "instances.input",
      body: {
        instances: [{ input: promptText }],
        parameters: { temperature: 0.0, maxOutputTokens: 200 },
      },
    },
    {
      name: "instances.text",
      body: {
        instances: [{ text: promptText }],
        parameters: { temperature: 0.0, maxOutputTokens: 200 },
      },
    },
    {
      name: "generativelanguage.prompt",
      body: {
        prompt: { text: promptText },
        temperature: 0.0,
        maxOutputTokens: 200,
      },
    },
  ];

  for (const s of shapes) {
    try {
      console.log("\nTrying shape:", s.name);
      const r = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(s.body),
      });
      const status = r.status;
      let body = null;
      try {
        body = await r.json();
      } catch (e) {
        body = await r.text().catch(() => null);
      }
      console.log("Status:", status);
      // Print a small safe summary of the response
      if (status >= 200 && status < 300) {
        console.log(
          "Success response snippet:",
          JSON.stringify(body).substring(0, 800)
        );
        console.log("Detected working shape:", s.name);
        process.exit(0);
      } else {
        const msg =
          (body && (body.error?.message || JSON.stringify(body))) ||
          String(body);
        console.warn(
          "Non-2xx response. Message snippet:",
          String(msg).substring(0, 800)
        );
      }
    } catch (err) {
      console.error(
        "Request error for shape",
        s.name,
        err && (err.message || err)
      );
    }
  }

  console.error(
    "All shapes tried; none returned success (2xx). Check logs and model docs."
  );
  process.exit(2);
})();
