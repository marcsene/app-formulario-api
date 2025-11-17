// Script: analyze the latest document file in server/uploads
// Usage: node ai-analyze-upload.js [optional prompt override]

require("dotenv").config();
const fs = require("fs");
const path = require("path");

const uploadsDir = path.resolve(__dirname, "uploads");

function normalizeName(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function findLatestDocument() {
  if (!fs.existsSync(uploadsDir)) return [];
  const files = fs.readdirSync(uploadsDir).filter((f) => {
    const n = normalizeName(f);
    return n.endsWith(".pdf") || n.endsWith(".docx") || n.endsWith(".doc");
  });
  // attach mtime for sorting
  const withMtime = files
    .map((f) => {
      try {
        const s = fs.statSync(path.join(uploadsDir, f));
        return { name: f, mtime: s.mtimeMs || s.mtime.getTime() };
      } catch (e) {
        return { name: f, mtime: 0 };
      }
    })
    .sort((a, b) => b.mtime - a.mtime);
  return withMtime.map((x) => x.name);
}

async function extractTextFromFile(filePath) {
  const ext = (filePath || "").split(".").pop().toLowerCase();
  if (ext === "pdf") {
    try {
      const pdfParse = require("pdf-parse");
      const buf = fs.readFileSync(filePath);
      const data = await pdfParse(buf);
      return (data && data.text) || "";
    } catch (e) {
      console.warn(
        "pdf-parse failed, trying pdfjs fallback:",
        e && (e.message || e)
      );
      try {
        // fallback using pdfjs-dist to be more tolerant with malformed PDFs
        let pdfjs = null;
        try {
          pdfjs = require("pdfjs-dist/legacy/build/pdf.js");
        } catch (errReq) {
          // try alternate entry
          pdfjs = require("pdfjs-dist");
        }
        const raw = fs.readFileSync(filePath);
        const uint8 = new Uint8Array(raw);
        const doc = await (pdfjs.getDocument
          ? pdfjs.getDocument({ data: uint8 }).promise
          : pdfjs.getDocument({ data: uint8 }).promise);
        let full = "";
        for (let i = 1; i <= doc.numPages; i++) {
          const page = await doc.getPage(i);
          const content = await page.getTextContent();
          const pageText = content.items.map((it) => it.str).join(" ");
          full += pageText + "\n\n";
        }
        return full;
      } catch (e2) {
        console.warn("pdfjs fallback failed:", e2 && (e2.message || e2));
        throw e; // rethrow original error
      }
    }
  } else if (ext === "docx" || ext === "doc") {
    const mammoth = require("mammoth");
    const result = await mammoth.extractRawText({ path: filePath });
    return result && result.value ? result.value : "";
  } else {
    // fallback: return raw text file
    try {
      return fs.readFileSync(filePath, "utf8");
    } catch (e) {
      return "";
    }
  }
}

async function callModel(promptText) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY not set in environment");
  const { GoogleGenAI } = require("@google/genai");
  const ai = new GoogleGenAI({ apiKey: key });
  const res = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: promptText,
    temperature: 0.0,
    maxOutputTokens: 1000,
  });
  return res;
}

(async () => {
  try {
    const candidates = findLatestDocument();
    if (!candidates || candidates.length === 0) {
      console.error(
        "No se encontró ningún documento (pdf, docx, doc) en",
        uploadsDir
      );
      process.exit(1);
    }

    let usedFile = null;
    let text = "";
    for (const fname of candidates) {
      const full = path.join(uploadsDir, fname);
      console.log("Trying file:", full);
      try {
        const t = await extractTextFromFile(full);
        if (t && String(t).trim().length > 30) {
          usedFile = full;
          text = t;
          break;
        } else {
          console.log("Extraction returned empty/too-short text for", fname);
        }
      } catch (e) {
        console.warn("Extraction failed for", fname, e && (e.message || e));
      }
    }

    if (!usedFile) {
      console.error(
        "No se pudo extraer texto de ningún archivo candidato en",
        uploadsDir
      );
      process.exit(1);
    }
    console.log("Using file:", usedFile);

    const userPromptArg = process.argv.slice(2).join(" ").trim();
    const instruction =
      userPromptArg ||
      `Eres un evaluador experto de documentos técnicos y académicos. Tu rol es ser MUY ESTRICTO y crítico. Analiza la siguiente propuesta desde una perspectiva rigurosa.

      Evalúa la calidad general del documento. No asignes una evaluación positiva a menos que la propuesta realmente lo merezca y supere las expectativas. Sé muy crítico con la calidad del contenido, la estructura y la claridad.

      Proporciona un análisis cualitativo. Devuelve SOLO un JSON válido con las llaves: {"summary": "..", "strengths": [...], "weaknesses": [...], "suggestions": [...] }.`;

    const title = path.basename(usedFile || "documento");
    const promptText = `A continuación tienes el texto extraído de un documento titulado '${title}'.\n\n--- TEXTO EXTRAIDO ---\n${text.substring(
      0,
      12000
    )}\n\n--- INSTRUCCIONES AL MODELO ---\n${instruction}`;

    console.log("Calling model... (this may take a few seconds)");
    let res;
    try {
      res = await callModel(promptText);
    } catch (callErr) {
      console.error(
        "Model call failed:",
        callErr && (callErr.message || callErr)
      );
      // if callErr is an object with JSON, try to print it
      try {
        console.error("Full error:", JSON.stringify(callErr, null, 2));
      } catch (e) {}
      process.exit(1);
    }
    console.log("\nRAW RESPONSE:");
    console.log(JSON.stringify(res, null, 2));

    // Try to extract text and parse JSON
    let textOut = "";
    if (res && res.text) textOut = res.text;
    else if (
      res &&
      res.candidates &&
      Array.isArray(res.candidates) &&
      res.candidates[0] &&
      res.candidates[0].content
    ) {
      const c = res.candidates[0].content;
      if (typeof c === "string") textOut = c;
      else if (
        c.parts &&
        Array.isArray(c.parts) &&
        c.parts[0] &&
        c.parts[0].text
      )
        textOut = c.parts.map((p) => p.text).join("\n");
    } else if (
      res &&
      res.output &&
      Array.isArray(res.output) &&
      res.output[0] &&
      res.output[0].content
    ) {
      const c = res.output[0].content;
      if (typeof c === "string") textOut = c;
      else if (
        c.parts &&
        Array.isArray(c.parts) &&
        c.parts[0] &&
        c.parts[0].text
      )
        textOut = c.parts.map((p) => p.text).join("\n");
    }

    console.log("\nEXTRACTED TEXT FROM MODEL:\n", textOut);

    const m = String(textOut || "").match(/\{[\s\S]*\}/);
    if (m) {
      try {
        const parsed = JSON.parse(m[0]);
        console.log("\nPARSED JSON RESULT:\n", JSON.stringify(parsed, null, 2));
      } catch (e) {
        console.warn(
          "No se pudo parsear JSON desde la salida del modelo:",
          e.message
        );
      }
    } else {
      console.log(
        "\nNo se encontró un objeto JSON en la respuesta del modelo."
      );
    }
  } catch (err) {
    console.error("Error:", err && (err.message || err));
    process.exit(1);
  }
})();
