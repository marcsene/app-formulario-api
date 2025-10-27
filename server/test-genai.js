// Small test script to query Gemini via @google/genai and print the response
// Usage: set GEMINI_API_KEY in env or in server/.env and run: node test-genai.js

require("dotenv").config();

const key = process.env.GEMINI_API_KEY;
if (!key) {
  console.error(
    "GEMINI_API_KEY is not set. Please set it in environment or in server/.env"
  );
  process.exit(1);
}

async function main() {
  try {
    const { GoogleGenAI } = require("@google/genai");
    const ai = new GoogleGenAI({ apiKey: key });

    const prompt = `Por favor responde con un JSON simple {"ok": true, "message": "..."} explicando en una frase cómo funciona la IA.`;

    console.log("Calling Gemini (gemini-2.5-flash) ...");
    const res = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      temperature: 0.0,
      maxOutputTokens: 300,
    });

    console.log("RAW RESPONSE:");
    console.log(JSON.stringify(res, null, 2));

    // Try to extract text response
    let textOut = "";
    if (res && res.text) textOut = res.text;
    else if (
      res &&
      res.candidates &&
      Array.isArray(res.candidates) &&
      res.candidates[0] &&
      res.candidates[0].content
    )
      textOut = res.candidates[0].content;
    else if (
      res &&
      res.output &&
      Array.isArray(res.output) &&
      res.output[0] &&
      res.output[0].content
    )
      textOut = res.output[0].content;
    else if (typeof res === "string") textOut = res;

    console.log("\nEXTRACTED TEXT:\n", textOut);

    // Try parse JSON inside
    const m = String(textOut || "").match(/\{[\s\S]*\}/);
    if (m) {
      try {
        const parsed = JSON.parse(m[0]);
        console.log("\nPARSED JSON:\n", parsed);
      } catch (e) {
        console.warn("Could not parse JSON from model text:", e.message);
      }
    } else {
      console.log("\nNo JSON object found in model text.");
    }
  } catch (err) {
    console.error("Error during genai call:", err && (err.message || err));
    process.exit(1);
  }
}

main();
