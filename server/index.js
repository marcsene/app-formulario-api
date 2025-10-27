const path = require("path");
// Buscar .env primero en server/, luego en raíz
require("dotenv").config({ path: path.resolve(__dirname, ".env") });
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

const User = require("./models/User");
const Course = require("./models/Course");
const multer = require("multer");
const fs = require("fs");

const app = express();
app.use(cors());
app.use(express.json());

const MONGO_URI =
  process.env.MONGO_URI ||
  process.env.MONGO_DB_URI ||
  "mongodb://localhost:27017/coevia";

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

function maskUri(uri) {
  // hide credentials between // and @ if present
  return uri.replace(/(\/\/)(.*?)(@)/, (m, p1, p2, p3) => p1 + "****" + p3);
}

if (MONGO_URI.includes("localhost:27017")) {
  console.warn(
    "Warning: using default MongoDB URI (localhost:27017). If you intended to use Atlas, set MONGO_URI in server/config.env"
  );
} else {
  console.log("Using MongoDB URI:", maskUri(MONGO_URI));
}
console.log("=== DEBUG INFO ===");
console.log("MONGO_URI:", process.env.MONGO_URI);
console.log("==================");
mongoose
  .connect(MONGO_URI)
  .then(() => console.log("MongoDB connected"))
  .catch((err) => {
    console.error("MongoDB connection error:", err.message || err);
    process.exit(1);
  });

// --- Validation helpers ---
function validateRut(input) {
  // Basic RUT validation (Chile): remove dots/hyphens and check check-digit
  const rut = String(input)
    .replace(/[^0-9kK]/g, "")
    .toUpperCase();
  if (!/^[0-9]+[0-9K]$/.test(rut)) return false;
  const body = rut.slice(0, -1);
  const dv = rut.slice(-1);
  let sum = 0;
  let multiplier = 2;
  for (let i = body.length - 1; i >= 0; i--) {
    sum += parseInt(body[i], 10) * multiplier;
    multiplier = multiplier === 7 ? 2 : multiplier + 1;
  }
  const expected = 11 - (sum % 11);
  const expectedDv =
    expected === 11 ? "0" : expected === 10 ? "K" : String(expected);
  return dv === expectedDv;
}

// Simple template renderer for prompts. Replaces {{varName}} with provided vars[varName].
function renderTemplate(tpl, vars) {
  if (!tpl || typeof tpl !== "string") return "";
  return String(tpl).replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (m, k) => {
    if (Object.prototype.hasOwnProperty.call(vars, k) && vars[k] != null)
      return String(vars[k]);
    return "";
  });
}

// Normalize text before sending to the AI to reduce nondeterministic differences
function normalizeForAI(s) {
  if (!s || typeof s !== "string") return "";
  // Normalize line endings, collapse multiple newlines, collapse whitespace, trim
  return String(s)
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+\n/g, "\n")
    .trim();
}

function validatePassword(pw) {
  // Basic rules for testing: min 8 chars, at least one letter and one number
  if (typeof pw !== "string" || pw.length < 8) return false;
  if (!/[A-Za-z]/.test(pw)) return false;
  if (!/[0-9]/.test(pw)) return false;
  return true;
}

// escape user input for use in RegExp queries
function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

app.post("/api/register", async (req, res) => {
  try {
    const { nombre, apellido, rut, correo, perfil, password, ramos } = req.body;

    if (!nombre || !apellido || !rut || !correo || !password) {
      return res.status(400).json({ message: "Faltan datos requeridos" });
    }

    // Validaciones básicas
    if (!validateRut(rut)) {
      return res.status(400).json({ message: "RUT inválido" });
    }
    if (!validatePassword(password)) {
      return res.status(400).json({
        message:
          "La contraseña debe tener al menos 8 caracteres, incluir letras y números",
      });
    }

    const existing = await User.findOne({ correo });
    if (existing)
      return res.status(409).json({ message: "Correo ya registrado" });

    const hashed = await bcrypt.hash(password, 10);

    // Only allow ramos for Docente
    let finalRamos = [];
    if (perfil === "Docente" && Array.isArray(ramos)) {
      finalRamos = ramos.filter(
        (r) => typeof r === "string" && r.trim().length > 0
      );
    }

    const user = new User({
      nombre,
      apellido,
      rut,
      correo,
      perfil,
      password: hashed,
      ramos: finalRamos,
    });
    await user.save();

    // If the new user is a Docente, create Course documents for their ramos
    // so they show up in /api/courses?teacher=<id>. This is best-effort and
    // won't fail the registration if course creation encounters an error.
    if (
      perfil === "Docente" &&
      Array.isArray(finalRamos) &&
      finalRamos.length > 0
    ) {
      (async () => {
        try {
          for (const rawTitle of finalRamos) {
            const title = String(rawTitle).trim();
            if (!title) continue;
            // Try to find an existing course with the same title (case-insensitive)
            const existingCourse = await Course.findOne({
              title: new RegExp("^" + escapeRegex(title) + "$", "i"),
            });
            if (existingCourse) {
              // ensure this docente is listed in teachers
              const teachers = existingCourse.teachers || [];
              const already = teachers.some(
                (t) => String(t) === String(user._id)
              );
              if (!already) {
                existingCourse.teachers = Array.from(
                  new Set([...teachers, user._id])
                );
                await existingCourse.save();
              }
            } else {
              const course = new Course({ title, teachers: [user._id] });
              await course.save();
            }
          }
        } catch (err) {
          // log but don't break registration flow
          console.error("Error creating courses for new docente:", err);
        }
      })();
    }

    return res.status(201).json({ message: "Usuario creado" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// --- Authentication ---
app.post("/api/login", async (req, res) => {
  try {
    const { correo, password } = req.body;
    if (!correo || !password)
      return res.status(400).json({ message: "Credenciales incompletas" });
    const user = await User.findOne({ correo });
    if (!user)
      return res.status(401).json({ message: "Credenciales inválidas" });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(401).json({ message: "Credenciales inválidas" });

    const token = jwt.sign({ id: user._id, perfil: user.perfil }, JWT_SECRET, {
      expiresIn: "7d",
    });
    return res.json({ token, perfil: user.perfil, userId: user._id });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

function authenticate(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ message: "No autorizado" });
  const parts = auth.split(" ");
  if (parts.length !== 2 || parts[0] !== "Bearer")
    return res.status(401).json({ message: "Formato de token inválido" });
  const token = parts[1];
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload; // { id, perfil }
    next();
  } catch (err) {
    return res.status(401).json({ message: "Token inválido" });
  }
}

// --- Courses endpoints ---
// List courses (optionally filter by teacher id via ?teacher=<id>)
app.get("/api/courses", async (req, res) => {
  try {
    const filter = {};
    if (req.query.teacher) filter.teachers = req.query.teacher;
    const courses = await Course.find(filter)
      .populate("teachers", "nombre apellido correo")
      .populate("students", "nombre apellido correo");
    return res.json(courses);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Suggest course titles for autocomplete
app.get("/api/courses/suggest", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim();
    if (!q) return res.json([]);
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const courses = await Course.find({ title: regex })
      .limit(10)
      .select("title");
    const titles = Array.from(new Set(courses.map((c) => c.title)));
    return res.json(titles);
  } catch (err) {
    console.error(err);
    return res.status(500).json([]);
  }
});

// --- Multer file upload config ---
const uploadsDir = path.resolve(__dirname, "uploads");
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadsDir);
  },
  filename: function (req, file, cb) {
    const safe =
      Date.now() + "_" + file.originalname.replace(/[^a-zA-Z0-9.\-\_\s]/g, "");
    cb(null, safe);
  },
});

function fileFilter(req, file, cb) {
  const allowed = [
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/msword",
  ];
  if (allowed.includes(file.mimetype)) cb(null, true);
  else cb(new Error("Tipo de archivo no permitido"), false);
}

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 },
});

// Upload materials for a course (evaluation and rubric)
app.post(
  "/api/courses/:id/materials",
  authenticate,
  upload.fields([
    { name: "evaluation", maxCount: 1 },
    { name: "rubric", maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const courseId = req.params.id;
      const userId = req.user.id;
      const { unit } = req.body;

      const course = await Course.findById(courseId);
      if (!course)
        return res.status(404).json({ message: "Curso no encontrado" });

      // Only teachers of the course (or admins) can upload
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher)
        return res.status(403).json({
          message: "No tienes permisos para subir materiales a este curso",
        });

      const evalFile =
        req.files && req.files.evaluation ? req.files.evaluation[0] : null;
      const rubFile =
        req.files && req.files.rubric ? req.files.rubric[0] : null;

      if (!evalFile && !rubFile)
        return res.status(400).json({
          message: "Se requiere al menos un archivo (evaluation o rubric)",
        });

      // capture any AI prompt provided at upload time so we can reuse it later
      const rawAiPrompt = String(req.body.aiPrompt || "").trim();
      const material = {
        unit: unit || "General",
        evaluation: evalFile ? path.basename(evalFile.path) : null,
        rubric: rubFile ? path.basename(rubFile.path) : null,
        uploadedBy: userId,
        createdAt: new Date(),
        aiPrompt: rawAiPrompt || null,
      };

      course.materials = course.materials || [];
      course.materials.unshift(material);
      await course.save();

      // After saving the material, optionally extract text and send to AI
      const GEMINI_API_URL = process.env.GEMINI_API_URL || "";
      const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";

      async function extractTextFromFile(fileName) {
        if (!fileName) return "";
        const full = path.resolve(uploadsDir, fileName);
        if (!fs.existsSync(full)) return "";
        const ext = (fileName || "").split(".").pop().toLowerCase();
        try {
          if (ext === "pdf") {
            const pdfParse = require("pdf-parse");
            const data = await pdfParse(fs.readFileSync(full));
            return (data && data.text) || "";
          } else if (ext === "docx" || ext === "doc") {
            const mammoth = require("mammoth");
            const result = await mammoth.extractRawText({ path: full });
            return result.value || "";
          }
        } catch (e) {
          console.error("Error extracting text from file:", e);
        }
        return "";
      }

      // If configured, extract texts and send to Gemini / Google Generative API (non-blocking)
      (async () => {
        try {
          // If GEMINI_API_URL is not set, skip external call (local mock will be used during dev)
          if (!GEMINI_API_KEY && !GEMINI_API_URL) return;

          const rawAiPrompt = String(req.body.aiPrompt || "").trim();
          const evalText = evalFile
            ? await extractTextFromFile(material.evaluation)
            : "";
          const rubText = rubFile
            ? await extractTextFromFile(material.rubric)
            : "";

          // Normalize extracted texts to reduce nondeterministic differences
          const normEval = normalizeForAI(evalText || "");
          const normRub = normalizeForAI(rubText || "");

          // Allow prompt templates with placeholders like {{courseTitle}}, {{unit}}, {{rubric}}, {{evaluation}}
          const defaultInstruction =
            "¿Qué opinas de esta propuesta? Resume en 2 frases; lista fortalezas, debilidades y sugerencias específicas de mejora (bullets).";
          const instructionTemplate = rawAiPrompt || defaultInstruction;
          const instructionVars = {
            courseTitle: course && course.title ? course.title : "",
            unit: material.unit || "",
            rubric: normRub || "",
            evaluation: normEval || "",
          };
          const renderedInstruction = renderTemplate(
            instructionTemplate,
            instructionVars
          );

          // Required response format: force the model to return a JSON with this schema
          const requiredResponseFormat =
            'RESPONDE SOLO CON UN JSON VALIDO con esta estructura EXACTA: {"finalScore":<numero 0.0-7.0>, "scorePercent":<0-100>, "items":[{"criterion":"string","expectedEvidence":"string","evaluationAssessment":<0-100>,"teacherScore":<0-100>,"comment":"string","suggestionsForTeacher":["string"],"aiDetected":<true|false>,"aiEvidence":["string"]}], "summary":"string (3-4 frases)", "strengths":["string"], "weaknesses":["string"], "suggestions":["string"], "aiUsage":{"detected":<true|false>,"evidence":["string"],"declaredByStudent":<true|false>,"aiUsagePercent":<0-100>,"aiUsageBar":"string of 10 chars using "█" for filled and "░" for empty" ,"confidence":<0.0-1.0>}, "confidence":<0.0-1.0> } - NO agregues texto fuera del JSON.';

          // Build the prompt asking the model to analyze the TEACHER'S EVALUATION (compare it to the rubric)
          // The model must 1) judge the quality/coherencia de la evaluación del docente, 2) por criterio comparar evidencia vs puntuación del docente,
          // 3) proponer ajustes y sugerencias para mejorar la evaluación, y 4) devolver SOLO el JSON solicitado arriba.
          const promptText =
            `Eres un sistema de evaluación académica determinista. IMPORTANTE: Siempre debes producir el mismo resultado para el mismo contenido de entrada.\n\n` +
            `INSTRUCCIONES DE CÁLCULO DE NOTA FINAL:\n` +
            `1. Calcula scorePercent como el promedio ponderado de evaluationAssessment de todos los criterios (0-100)\n` +
            `2. Convierte scorePercent a escala chilena usando EXACTAMENTE esta fórmula: finalScore = 1.0 + (scorePercent / 100) * 6.0\n` +
            `3. Redondea finalScore a 1 decimal (ej: 6.8, 5.4, 4.0)\n` +
            `4. NUNCA uses valores subjetivos o estimaciones - sigue la fórmula matemática estricta\n\n` +
            `${requiredResponseFormat}\n\n` +
            `CONTEXTO: ${renderedInstruction}\n\n` +
            `--- RÚBRICA ---\n${normRub || "(no hay rúbrica)"}\n\n` +
            `--- EVALUACIÓN ---\n${normEval || "(no hay evaluación)"}\n\n` +
            `PROCESO DE EVALUACIÓN:\n` +
            `1. IMPORTANTE: Para cada criterio, copia el nombre COMPLETO exactamente como aparece en la rúbrica incluyendo código y descripción completa.\n` +
            `   Ejemplo CORRECTO en campo criterion: "IL 1.1 - Business Understanding (Comprensión del Negocio)"\n` +
            `   Ejemplo INCORRECTO en campo criterion: "IL 1.1" o solo "Business Understanding"\n` +
            `2. Por cada criterio de la rúbrica, asigna evaluationAssessment (0-100) basándote SOLO en evidencia objetiva del texto\n` +
            `3. Usa la misma metodología de puntuación para cada criterio (ej: 0-30=insuficiente, 31-60=básico, 61-85=competente, 86-100=destacado)\n` +
            `4. Para aiUsage: busca patrones específicos (frases repetitivas, estructura formal excesiva, vocabulario académico homogéneo)\n` +
            `5. Calcula aiUsagePercent contando secciones con patrones de IA / total de secciones * 100\n` +
            `6. Genera aiUsageBar: divide aiUsagePercent por 10 y redondea para saber cuántos █ usar, rellena el resto con ░\n\n` +
            `IMPORTANTE: Para garantizar reproducibilidad:\n` +
            `- Copia el nombre COMPLETO de cada criterio desde la rúbrica (código + descripción completa)\n` +
            `- NO uses palabras subjetivas como "probablemente", "parece", "aproximadamente"\n` +
            `- Basa CADA evaluationAssessment en criterios medibles del texto\n` +
            `- Aplica la fórmula de conversión de nota EXACTAMENTE como se especificó\n` +
            `- Si el mismo texto se evalúa dos veces, DEBE dar el mismo resultado`;

          // Prefer the official @google/generai client when available and GEMINI_API_KEY is set
          let respBody = null;
          try {
            if (process.env.GEMINI_API_KEY) {
              // Use the official client -- it will pick up GEMINI_API_KEY from env when passed
              const { GoogleGenAI } = require("@google/genai");
              const ai = new GoogleGenAI({
                apiKey: process.env.GEMINI_API_KEY,
              });

              const result = await ai.models.generateContent({
                model: "gemini-2.5-flash",
                contents: promptText,
                generationConfig: {
                  temperature: 0,
                  topK: 1,
                  topP: 0.95,
                  maxOutputTokens: 2048,
                  candidateCount: 1,
                  responseMimeType: "application/json",
                },
              });

              // The library commonly returns an object with `text` or `candidates`.
              respBody = result;
            } else if (GEMINI_API_URL) {
              // If API key not provided but a custom GEMINI_API_URL is set (e.g., mock), send HTTP POST as before
              const fetch = global.fetch || require("node-fetch");
              const finalUrl = GEMINI_API_URL;
              const r = await fetch(finalUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  prompt: { text: promptText },
                  temperature: 0.0,
                  maxOutputTokens: 1000,
                }),
              });
              try {
                respBody = await r.json();
              } catch (e) {
                respBody = await r.text().catch(() => null);
              }
            }
          } catch (clientErr) {
            console.error(
              "Error calling @google/generai client:",
              clientErr && (clientErr.message || clientErr)
            );
          }

          // Try to extract JSON from respBody (robust handling for different client shapes)
          let parsed = null;
          let textOut = "";
          try {
            if (respBody && typeof respBody === "object") {
              // candidates[].content may be a string or an object with parts
              if (
                respBody.candidates &&
                Array.isArray(respBody.candidates) &&
                respBody.candidates[0] &&
                respBody.candidates[0].content
              ) {
                const c = respBody.candidates[0].content;
                if (typeof c === "string") textOut = c;
                else if (c.parts && Array.isArray(c.parts))
                  textOut = c.parts.map((p) => p.text || String(p)).join("\n");
                else textOut = String(c);
              } else if (
                respBody.output &&
                Array.isArray(respBody.output) &&
                respBody.output[0] &&
                respBody.output[0].content
              ) {
                const c = respBody.output[0].content;
                if (typeof c === "string") textOut = c;
                else if (c.parts && Array.isArray(c.parts))
                  textOut = c.parts.map((p) => p.text || String(p)).join("\n");
                else textOut = String(c);
              } else if (respBody.generatedText) {
                textOut = String(respBody.generatedText);
              } else {
                // fallback stringify
                try {
                  textOut = JSON.stringify(respBody);
                } catch (e) {
                  textOut = String(respBody);
                }
              }
            } else if (typeof respBody === "string") {
              textOut = respBody;
            }

            // remove common code fences like ```json ... ``` or ``` ... ```
            textOut = String(textOut || "");
            textOut = textOut.replace(/^\s*```json\s*/i, "");
            textOut = textOut.replace(/^\s*```\s*/i, "");
            textOut = textOut.replace(/\s*```\s*$/i, "");

            // attempt to find JSON substring
            const jsonMatch = String(textOut || "").match(/\{[\s\S]*\}/);
            if (jsonMatch) {
              try {
                parsed = JSON.parse(jsonMatch[0]);
              } catch (e) {
                // parsing failed despite finding braces; leave parsed null and try second-pass below
                parsed = null;
              }
            } else if (respBody && typeof respBody === "object") {
              // as a last resort, use respBody directly
              parsed = respBody;
            }
          } catch (parseErr) {
            console.warn(
              "No se pudo parsear la salida de la IA como JSON:",
              parseErr && (parseErr.message || parseErr)
            );
            parsed = null;
          }

          // Second-pass: if parsing failed but we have textual output, ask the model to extract the JSON only
          if (
            !parsed &&
            textOut &&
            (process.env.GEMINI_API_KEY || GEMINI_API_URL)
          ) {
            try {
              const extractorPrompt = `Extrae y devuelve SOLO el JSON válido contenido en el siguiente texto. Si no hay JSON válido, devuelve {\"ok\":false,\"error\":\"no json found\"} -- Texto:\n" + textOut;`;
              if (process.env.GEMINI_API_KEY) {
                const { GoogleGenAI } = require("@google/genai");
                const ai2 = new GoogleGenAI({
                  apiKey: process.env.GEMINI_API_KEY,
                });
                const res2 = await ai2.models.generateContent({
                  model: "gemini-2.5-flash",
                  contents: extractorPrompt,
                  temperature: 0.0,
                  maxOutputTokens: 800,
                });
                // try to extract textual content from res2
                let out2 = "";
                if (
                  res2 &&
                  res2.candidates &&
                  Array.isArray(res2.candidates) &&
                  res2.candidates[0] &&
                  res2.candidates[0].content
                ) {
                  const c = res2.candidates[0].content;
                  if (typeof c === "string") out2 = c;
                  else if (c.parts && Array.isArray(c.parts))
                    out2 = c.parts.map((p) => p.text || String(p)).join("\n");
                  else out2 = String(c);
                } else if (
                  res2 &&
                  res2.output &&
                  Array.isArray(res2.output) &&
                  res2.output[0] &&
                  res2.output[0].content
                ) {
                  const c = res2.output[0].content;
                  if (typeof c === "string") out2 = c;
                  else if (c.parts && Array.isArray(c.parts))
                    out2 = c.parts.map((p) => p.text || String(p)).join("\n");
                  else out2 = String(c);
                } else if (res2 && res2.generatedText) {
                  out2 = String(res2.generatedText);
                }
                out2 = out2
                  .replace(/^\s*```json\s*/i, "")
                  .replace(/^\s*```\s*/i, "")
                  .replace(/\s*```\s*$/i, "");
                const m2 = String(out2 || "").match(/\{[\s\S]*\}/);
                if (m2) {
                  try {
                    parsed = JSON.parse(m2[0]);
                    // attach the extractor response into respBody for debugging
                    respBody._extractor = out2;
                  } catch (e) {
                    parsed = null;
                  }
                }
              } else if (GEMINI_API_URL) {
                const fetch = global.fetch || require("node-fetch");
                const r2 = await fetch(GEMINI_API_URL, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    prompt: { text: extractorPrompt },
                    temperature: 0.0,
                    maxOutputTokens: 800,
                  }),
                });
                let res2body = null;
                try {
                  res2body = await r2.json();
                } catch (e) {
                  res2body = await r2.text().catch(() => null);
                }
                let out2 = "";
                if (
                  res2body &&
                  res2body.candidates &&
                  Array.isArray(res2body.candidates) &&
                  res2body.candidates[0] &&
                  res2body.candidates[0].content
                )
                  out2 = res2body.candidates[0].content;
                else if (
                  res2body &&
                  res2body.output &&
                  Array.isArray(res2body.output) &&
                  res2body.output[0] &&
                  res2body.output[0].content
                )
                  out2 = res2body.output[0].content;
                else out2 = String(res2body || "");
                out2 = String(out2)
                  .replace(/^\s*```json\s*/i, "")
                  .replace(/^\s*```\s*/i, "")
                  .replace(/\s*```\s*$/i, "");
                const m2 = String(out2 || "").match(/\{[\s\S]*\}/);
                if (m2) {
                  try {
                    parsed = JSON.parse(m2[0]);
                    respBody._extractor = out2;
                  } catch (e) {
                    parsed = null;
                  }
                }
              }
            } catch (e) {
              console.warn(
                "Second-pass extractor failed:",
                e && (e.message || e)
              );
            }
          }

          // store AI response in the material record in DB (attempt robust match)
          try {
            const courseDoc = await Course.findById(courseId);
            if (
              courseDoc &&
              Array.isArray(courseDoc.materials) &&
              courseDoc.materials.length > 0
            ) {
              // Try to find by exact createdAt match, or by filenames, or by a small time window
              const targetCreated = new Date(material.createdAt).getTime();
              const uploadedEvalName = material.evaluation || null;
              const uploadedRubName = material.rubric || null;

              let idx = courseDoc.materials.findIndex((x) => {
                try {
                  if (
                    x.createdAt &&
                    Math.abs(new Date(x.createdAt).getTime() - targetCreated) <=
                      5000
                  )
                    return true;
                  if (
                    uploadedEvalName &&
                    x.evaluation &&
                    String(x.evaluation) === String(uploadedEvalName)
                  )
                    return true;
                  if (
                    uploadedRubName &&
                    x.rubric &&
                    String(x.rubric) === String(uploadedRubName)
                  )
                    return true;
                } catch (e) {
                  return false;
                }
                return false;
              });

              if (idx === -1) {
                // fallback: try match by uploadedBy + unit + recent createdAt window
                idx = courseDoc.materials.findIndex((x) => {
                  try {
                    const recent =
                      x.createdAt &&
                      Math.abs(
                        new Date(x.createdAt).getTime() - targetCreated
                      ) <= 15000;
                    const sameUser =
                      String(x.uploadedBy) === String(userId) ||
                      (x.uploadedBy &&
                        String(x.uploadedBy._id || x.uploadedBy) ===
                          String(userId));
                    const sameUnit = x.unit === material.unit;
                    return recent && sameUser && sameUnit;
                  } catch (e) {
                    return false;
                  }
                });
              }

              const okFlag = Boolean(respBody) || Boolean(parsed);
              const saveObj = {
                ok: okFlag,
                status:
                  respBody && respBody.status
                    ? respBody.status
                    : okFlag
                    ? 200
                    : 500,
                body: respBody,
                parsed: parsed,
                // record the exact prompt text sent to the model for traceability
                promptUsed: promptText,
                by: userId,
                analyzedAt: new Date(),
              };

              if (idx !== -1) {
                courseDoc.materials[idx].aiResult = saveObj;
                await courseDoc.save();
                console.log(
                  `AI result saved for course ${courseId} material index ${idx}`
                );
              } else {
                // Couldn't find the material — write diagnostic and attach aiResult to the first material as fallback
                console.warn(
                  "AI result: could not find matching material to attach result. Writing diagnostic file."
                );
                const diag = {
                  courseId,
                  material,
                  saveObj,
                  timestamp: new Date().toISOString(),
                };
                const outPath = path.resolve(
                  uploadsDir,
                  `${Date.now()}_ai_result_diag.json`
                );
                fs.writeFileSync(outPath, JSON.stringify(diag, null, 2));
              }
            }
          } catch (dbErr) {
            console.error(
              "Error saving AI result to DB:",
              dbErr && (dbErr.message || dbErr)
            );
            const outPath = path.resolve(
              uploadsDir,
              `${Date.now()}_ai_result.json`
            );
            fs.writeFileSync(
              outPath,
              JSON.stringify(
                {
                  ok: Boolean(respBody) || Boolean(parsed),
                  body: respBody,
                  parsed,
                },
                null,
                2
              )
            );
          }
        } catch (err) {
          console.error("Error calling AI service:", err);
        }
      })();

      return res.status(201).json({ ok: true, material });
    } catch (err) {
      console.error(err);
      // Multer fileFilter errors end up here
      return res.status(500).json({ message: err.message || "Error interno" });
    }
  }
);

// Serve uploaded files statically
app.use("/uploads", express.static(uploadsDir));

// Return materials for a course with public URLs
app.get("/api/courses/:id/materials", async (req, res) => {
  try {
    const course = await Course.findById(req.params.id).populate(
      "materials.uploadedBy",
      "nombre apellido correo"
    );
    if (!course)
      return res.status(404).json({ message: "Curso no encontrado" });
    const host = req.protocol + "://" + req.get("host");
    // If the requester is an authenticated Docente, only return materials
    // that they uploaded or analyzed to reduce noise in the teacher UI.
    let reqUser = null;
    const auth = req.headers.authorization;
    if (auth && auth.startsWith("Bearer ")) {
      const token = auth.split(" ")[1];
      try {
        reqUser = jwt.verify(token, JWT_SECRET);
      } catch (e) {
        reqUser = null;
      }
    }

    let mats = Array.isArray(course.materials) ? course.materials.slice() : [];
    if (reqUser && reqUser.perfil === "Docente") {
      const uid = String(reqUser.id);
      mats = mats.filter((m) => {
        const uploaderId = m.uploadedBy
          ? String(m.uploadedBy._id || m.uploadedBy)
          : null;
        const aiBy = m.aiResult && m.aiResult.by ? String(m.aiResult.by) : null;
        return uploaderId === uid || aiBy === uid;
      });
    }

    const items = mats.map((m) => ({
      unit: m.unit,
      evaluationUrl: m.evaluation ? host + "/uploads/" + m.evaluation : null,
      rubricUrl: m.rubric ? host + "/uploads/" + m.rubric : null,
      uploadedBy: m.uploadedBy,
      createdAt: m.createdAt,
      // include any prompt saved with the material so front-end can show/use it
      aiPrompt: m.aiPrompt || null,
      // include AI result if present so front-end can display it
      aiResult: m.aiResult || null,
    }));
    return res.json(items);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// --- Dev-only: mock AI endpoint to simulate Gemini/Generative API responses
// Use this for local testing by setting GEMINI_API_URL=http://localhost:4000/api/mock/generate
// Increase JSON body limit here to allow larger extracted texts during testing (dev only)
app.post("/api/mock/generate", express.json({ limit: "12mb" }), (req, res) => {
  try {
    const payload = req.body || {};
    const evalText = String(payload.evaluationText || payload.eval || "");
    const rubText = String(payload.rubricText || payload.rubric || "");
    const prompt = String(payload.prompt || payload.aiPrompt || "");

    // Mode controls: allow query param or body.mode to override behavior
    const mode = String(req.query.mode || payload.mode || "auto").toLowerCase();
    const shape = String(
      req.query.shape || payload.shape || "candidates"
    ).toLowerCase();

    // Heuristic base score
    const lenEval = evalText.length;
    const lenRub = rubText.length;
    let baseScore = 80;
    if (lenRub === 0) baseScore -= 10;
    const diff = Math.abs(lenEval - lenRub);
    baseScore -= Math.min(30, Math.floor(diff / 500));
    baseScore = Math.max(0, Math.min(100, baseScore + 5));

    // Build a realistic result
    const makeResult = (extraSummary = "") => {
      // Simulate AI usage detection: random percentage between 0 and 60
      const aiUsagePercent = Math.floor(Math.random() * 61);
      const filled = Math.round(aiUsagePercent / 10);
      const empty = 10 - filled;
      const aiUsageBar = "█".repeat(filled) + "░".repeat(empty);

      return {
        score: baseScore,
        finalScore: Number((0.1 + (baseScore / 100) * 6.9).toFixed(2)),
        scorePercent: baseScore,
        items: [
          {
            criterion:
              "IL 1.1 - Business Understanding (Comprensión del Negocio)",
            expectedEvidence: "Descripción clara del contexto empresarial",
            evaluationAssessment: Math.max(
              0,
              Math.min(100, Math.round(baseScore * 0.9))
            ),
            teacherScore: Math.max(
              0,
              Math.min(100, Math.round(baseScore * 0.92))
            ),
            comment: "Evaluación clara en general.",
            suggestionsForTeacher: ["Considerar agregar más contexto"],
            aiDetected: aiUsagePercent > 30,
            aiEvidence:
              aiUsagePercent > 30
                ? ["Frases con estructura típica de LLM detectadas"]
                : [],
          },
          {
            criterion: "IL 2.1 - Data Understanding (Calidad de Datos)",
            expectedEvidence: "Análisis de calidad de datos presente",
            evaluationAssessment: Math.max(
              0,
              Math.min(100, Math.round(baseScore * 0.8))
            ),
            teacherScore: Math.max(
              0,
              Math.min(100, Math.round(baseScore * 0.85))
            ),
            comment: "Coincidencias parciales con la rúbrica.",
            suggestionsForTeacher: ["Profundizar en métricas de calidad"],
            aiDetected: false,
            aiEvidence: [],
          },
        ],
        summary: `Evaluación automática simulada. Prompt recibido: ${prompt.substring(
          0,
          120
        )}${extraSummary}`,
        strengths: ["Clara estructura", "Buena coherencia"],
        weaknesses: ["Falta profundidad en algunos puntos"],
        suggestions: [
          "Agregar más ejemplos concretos",
          "Revisar evidencia citada",
        ],
        aiUsage: {
          detected: aiUsagePercent > 0,
          evidence:
            aiUsagePercent > 0
              ? [
                  "Uso de frases como 'Es importante destacar que...'",
                  "Estructura de lista numerada típica de LLM",
                ]
              : [],
          declaredByStudent: aiUsagePercent > 40,
          aiUsagePercent: aiUsagePercent,
          aiUsageBar: aiUsageBar,
          confidence: 0.75,
        },
        confidence: 0.85,
      };
    };

    // Mode behaviors
    // auto: random mild delay; slow: long delay; long: long response; rate: 429; error: 500; broken: malformed JSON
    const rnd = Math.random();
    let delayMs = 0;
    let forceStatus = null; // if set, return that status
    let result = makeResult();

    if (mode === "slow") delayMs = 2000 + Math.floor(Math.random() * 3000);
    else if (mode === "long") {
      // make a very long summary
      const longText =
        "\n" + Array(200).fill("Detalle de retroalimentación.").join(" ");
      result = makeResult(longText);
      delayMs = 800 + Math.floor(Math.random() * 1200);
    } else if (mode === "rate") {
      forceStatus = 429;
    } else if (mode === "error") {
      forceStatus = 500;
    } else if (mode === "broken") {
      // will return malformed JSON
      delayMs = 200;
    } else if (mode === "auto") {
      // small chance to simulate rate limit or error
      if (rnd < 0.05) forceStatus = 429;
      else if (rnd < 0.08) forceStatus = 500;
      else if (rnd < 0.2) delayMs = 300 + Math.floor(Math.random() * 700);
      // small chance of long response
      if (rnd > 0.98)
        result = makeResult(
          "\n" + Array(100).fill("Detalle extenso.").join(" ")
        );
    }

    // apply artificial delay when requested
    const doResponse = () => {
      if (forceStatus === 429) {
        res.set("Retry-After", "5");
        return res.status(429).json({
          error: "rate_limit",
          message: "Rate limit simulated by mock",
        });
      }
      if (forceStatus === 500) {
        return res.status(500).json({
          error: "internal_mock",
          message: "Simulated internal error",
        });
      }

      // Depending on requested shape, return different payload shapes to simulate varying LLM APIs
      if (mode === "broken") {
        // return malformed JSON string
        const broken =
          '{ "score": ' + result.score + ', "summary": "Unclosed string... ';
        if (shape === "candidates")
          return res.send({ candidates: [{ content: broken }] });
        if (shape === "output")
          return res.send({ output: [{ content: broken }] });
        if (shape === "predictions") return res.send({ predictions: [broken] });
        return res.send({ candidates: [{ content: broken }] });
      }

      // Normal well-formed JSON
      if (shape === "candidates")
        return res.json({ candidates: [{ content: JSON.stringify(result) }] });
      if (shape === "output")
        return res.json({ output: [{ content: JSON.stringify(result) }] });
      if (shape === "predictions") return res.json({ predictions: [result] });

      // default
      return res.json({ candidates: [{ content: JSON.stringify(result) }] });
    };

    if (delayMs > 0) {
      setTimeout(doResponse, delayMs);
    } else {
      return doResponse();
    }
  } catch (err) {
    console.error("Mock AI error", err);
    return res.status(500).json({ error: "mock error" });
  }
});

// Create a course (basic protection: only allow when body.perfil === 'Docente' or 'Administrador')
app.post("/api/courses", async (req, res) => {
  try {
    const { title, code, teacherId, perfil } = req.body;
    if (!title) return res.status(400).json({ message: "title requerido" });

    // Basic check - in future replace with authenticated user
    if (perfil !== "Docente" && perfil !== "Administrador") {
      return res.status(403).json({ message: "Permiso denegado" });
    }

    const teacher = await User.findById(teacherId);
    if (!teacher) return res.status(404).json({ message: "Teacher not found" });

    // Try to find an existing course by title (case-insensitive)
    const existingCourse = await Course.findOne({
      title: new RegExp("^" + escapeRegex(title) + "$", "i"),
    });
    if (existingCourse) {
      // If teacher already listed, return conflict; otherwise add teacher to teachers
      const teachers = existingCourse.teachers || [];
      const already = teachers.some((t) => String(t) === String(teacher._id));
      if (already) {
        return res
          .status(409)
          .json({ message: "Curso ya existe para este docente" });
      }
      existingCourse.teachers = Array.from(new Set([...teachers, teacher._id]));
      await existingCourse.save();
      return res.status(200).json(existingCourse);
    }

    const course = new Course({ title, code, teachers: [teacher._id] });
    await course.save();
    return res.status(201).json(course);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Migrate ramos from a specific user into Course documents.
// Usage: POST /api/courses/migrate-user/:userId?removeAfter=true
app.post("/api/courses/migrate-user/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    const removeAfter =
      String(req.query.removeAfter || "").toLowerCase() === "true";

    const user = await User.findById(userId);
    if (!user)
      return res.status(404).json({ message: "Usuario no encontrado" });

    const ramos = Array.isArray(user.ramos) ? user.ramos : [];
    if (ramos.length === 0)
      return res.json({ migrated: 0, message: "No hay ramos para migrar" });

    let migrated = 0;
    for (const rawTitle of ramos) {
      const title = String(rawTitle || "").trim();
      if (!title) continue;
      const existing = await Course.findOne({
        title: new RegExp("^" + escapeRegex(title) + "$", "i"),
      });
      if (existing) {
        const teachers = existing.teachers || [];
        const already = teachers.some((t) => String(t) === String(user._id));
        if (!already) {
          existing.teachers = Array.from(new Set([...teachers, user._id]));
          await existing.save();
          migrated++;
        }
      } else {
        const course = new Course({ title, teachers: [user._id] });
        await course.save();
        migrated++;
      }
    }

    if (removeAfter) {
      user.ramos = [];
      await user.save();
    }

    return res.json({ migrated, removeAfter });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Get course by id
app.get("/api/courses/:id", async (req, res) => {
  try {
    const course = await Course.findById(req.params.id)
      .populate("teachers", "nombre apellido correo")
      .populate("students", "nombre apellido correo");
    if (!course)
      return res.status(404).json({ message: "Curso no encontrado" });
    return res.json(course);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Enroll a student to a course (teacher or admin could do this in future)
app.post("/api/courses/:id/enroll", async (req, res) => {
  try {
    const { studentId } = req.body;
    if (!studentId)
      return res.status(400).json({ message: "studentId requerido" });

    const course = await Course.findById(req.params.id);
    if (!course)
      return res.status(404).json({ message: "Curso no encontrado" });

    if (course.students.includes(studentId))
      return res.status(409).json({ message: "Estudiante ya inscrito" });

    course.students.push(studentId);
    await course.save();
    return res.json({ message: "Inscripción OK" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Re-analyze an existing material: POST /api/courses/:id/materials/:index/analyze
// Body: { prompt?: string }
app.post(
  "/api/courses/:id/materials/:index/analyze",
  authenticate,
  express.json(),
  async (req, res) => {
    try {
      const course = await Course.findById(req.params.id);
      if (!course)
        return res.status(404).json({ message: "Curso no encontrado" });
      const idx = parseInt(req.params.index, 10);
      if (
        Number.isNaN(idx) ||
        !Array.isArray(course.materials) ||
        idx < 0 ||
        idx >= course.materials.length
      )
        return res.status(400).json({ message: "Índice de material inválido" });

      const material = course.materials[idx];

      // Only teacher of course or admin can request analysis
      const userId = req.user && req.user.id;
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher && req.user.perfil !== "Administrador")
        return res.status(403).json({ message: "No autorizado" });

      const evalFile = material.evaluation
        ? path.resolve(uploadsDir, material.evaluation)
        : null;
      const rubFile = material.rubric
        ? path.resolve(uploadsDir, material.rubric)
        : null;

      async function extractText(filePath) {
        if (!filePath || !fs.existsSync(filePath)) return "";
        const ext = (filePath || "").split(".").pop().toLowerCase();
        try {
          if (ext === "pdf") {
            const pdfParse = require("pdf-parse");
            const data = await pdfParse(fs.readFileSync(filePath));
            return (data && data.text) || "";
          } else if (ext === "docx" || ext === "doc") {
            const mammoth = require("mammoth");
            const r = await mammoth.extractRawText({ path: filePath });
            return r && r.value ? r.value : "";
          }
        } catch (e) {
          console.warn("Material extraction failed", e && (e.message || e));
        }
        return "";
      }

      const evalText = evalFile ? await extractText(evalFile) : "";
      const rubText = rubFile ? await extractText(rubFile) : "";

      // Normalize texts to make AI input stable
      const normEval = normalizeForAI(evalText || "");
      const normRub = normalizeForAI(rubText || "");

      const userPrompt = String(req.body.prompt || "").trim();
      const defaultInstruction =
        "¿Qué opinas de esta propuesta? Resume en 2 frases; lista fortalezas, debilidades y sugerencias específicas de mejora (bullets).";
      // Prefer an explicit prompt sent in the request, otherwise fall back to
      // the prompt stored with the material (if any), or finally the default.
      const instructionTemplate =
        userPrompt || material.aiPrompt || defaultInstruction;
      // If the user supplied a prompt for this re-analysis, persist it on the material
      if (userPrompt && userPrompt.length > 0) {
        material.aiPrompt = userPrompt;
      }
      const vars = {
        courseTitle: course && course.title ? course.title : "",
        unit: material.unit || "",
        rubric: normRub || "",
        evaluation: normEval || "",
      };
      const renderedInstruction = renderTemplate(instructionTemplate, vars);

      const requiredResponseFormat =
        'RESPONDE SOLO CON UN JSON VALIDO con esta estructura EXACTA: {"finalScore":<numero 0.0-7.0>, "scorePercent":<0-100>, "items":[{"criterion":"string","expectedEvidence":"string","evaluationAssessment":<0-100>,"teacherScore":<0-100>,"comment":"string","suggestionsForTeacher":["string"],"aiDetected":<true|false>,"aiEvidence":["string"]}], "summary":"string (3-4 frases)", "strengths":["string"], "weaknesses":["string"], "suggestions":["string"], "aiUsage":{"detected":<true|false>,"evidence":["string"],"declaredByStudent":<true|false>,"aiUsagePercent":<0-100>,"aiUsageBar":"string of 10 chars using "█" for filled and "░" for empty" ,"confidence":<0.0-1.0>}, "confidence":<0.0-1.0> } - NO agregues texto fuera del JSON.';

      const promptText =
        `Eres un sistema de evaluación académica determinista. IMPORTANTE: Siempre debes producir el mismo resultado para el mismo contenido de entrada.\n\n` +
        `INSTRUCCIONES DE CÁLCULO DE NOTA FINAL:\n` +
        `1. Calcula scorePercent como el promedio ponderado de evaluationAssessment de todos los criterios (0-100)\n` +
        `2. Convierte scorePercent a escala chilena usando EXACTAMENTE esta fórmula: finalScore = 1.0 + (scorePercent / 100) * 6.0\n` +
        `3. Redondea finalScore a 1 decimal (ej: 6.8, 5.4, 4.0)\n` +
        `4. NUNCA uses valores subjetivos o estimaciones - sigue la fórmula matemática estricta\n\n` +
        `${requiredResponseFormat}\n\n` +
        `--- RÚBRICA ---\n${normRub || "(no hay rúbrica)"}\n\n` +
        `--- EVALUACIÓN ---\n${normEval || "(no hay evaluación)"}\n\n` +
        `INSTRUCCIONES: ${renderedInstruction}\n\n` +
        `PROCESO DE EVALUACIÓN:\n` +
        `1. IMPORTANTE: Para cada criterio, copia el nombre COMPLETO exactamente como aparece en la rúbrica incluyendo código y descripción completa.\n` +
        `   Ejemplo CORRECTO en campo criterion: "IL 1.1 - Business Understanding (Comprensión del Negocio)"\n` +
        `   Ejemplo INCORRECTO en campo criterion: "IL 1.1" o solo "Business Understanding"\n` +
        `2. Por cada criterio de la rúbrica, asigna evaluationAssessment (0-100) basándote SOLO en evidencia objetiva del texto\n` +
        `3. Usa la misma metodología de puntuación para cada criterio (ej: 0-30=insuficiente, 31-60=básico, 61-85=competente, 86-100=destacado)\n` +
        `4. Para aiUsage: busca patrones específicos (frases repetitivas, estructura formal excesiva, vocabulario académico homogéneo)\n` +
        `5. Calcula aiUsagePercent contando secciones con patrones de IA / total de secciones * 100\n` +
        `6. Genera aiUsageBar: divide aiUsagePercent por 10 y redondea para saber cuántos █ usar, rellena el resto con ░\n\n` +
        `IMPORTANTE: Para garantizar reproducibilidad:\n` +
        `- Copia el nombre COMPLETO de cada criterio desde la rúbrica (código + descripción completa)\n` +
        `- NO uses palabras subjetivas como "probablemente", "parece", "aproximadamente"\n` +
        `- Basa CADA evaluationAssessment en criterios medibles del texto\n` +
        `- Aplica la fórmula de conversión de nota EXACTAMENTE como se especificó\n` +
        `- Si el mismo texto se evalúa dos veces, DEBE dar el mismo resultado`;

      // Call the same AI helper used elsewhere in file
      try {
        const { GoogleGenAI } = require("@google/genai");
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const result = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: promptText,
          generationConfig: {
            temperature: 0,
            topK: 1,
            topP: 0.95,
            maxOutputTokens: 2048,
            candidateCount: 1,
            responseMimeType: "application/json",
          },
        });

        // try to extract textual content
        // Normalize candidate output into a single text blob (handle both string and parts[] shapes)
        let textOut = "";
        if (result && result.candidates && Array.isArray(result.candidates)) {
          // prefer the first candidate but keep raw candidates below
          const cand = result.candidates[0];
          if (cand && cand.content) {
            const c = cand.content;
            if (typeof c === "string") textOut = c;
            else if (c.parts && Array.isArray(c.parts))
              textOut = c.parts.map((p) => p.text || "").join("\n");
            else if (typeof c === "object") textOut = JSON.stringify(c);
          }
        }

        // Helper: try to extract the largest balanced JSON object from text
        function extractJsonCandidate(t) {
          if (!t || typeof t !== "string") return null;
          const trimmed = t.trim();
          // quick path: if text is pure json
          if (/^[\[{]/.test(trimmed)) {
            try {
              return JSON.parse(trimmed);
            } catch (e) {
              // fallthrough to scanning
            }
          }

          // scan for balanced braces and return first valid JSON parse
          for (let i = 0; i < t.length; i++) {
            if (t[i] === "{") {
              let depth = 0;
              for (let j = i; j < t.length; j++) {
                if (t[j] === "{") depth++;
                else if (t[j] === "}") depth--;
                if (depth === 0) {
                  const candidate = t.slice(i, j + 1);
                  try {
                    return JSON.parse(candidate);
                  } catch (e) {
                    break; // try next opening brace
                  }
                }
              }
            }
          }
          return null;
        }

        // Try several strategies to obtain parsed JSON
        let parsed = null;
        try {
          // 1) If the candidate content is already an object-like string, try parse
          parsed = extractJsonCandidate(textOut);

          // 2) If not found, try inspecting every candidate (some SDKs put full text in different candidates)
          if (
            !parsed &&
            result &&
            result.candidates &&
            Array.isArray(result.candidates)
          ) {
            for (const cand of result.candidates) {
              let ctext = "";
              if (!cand) continue;
              if (typeof cand.content === "string") ctext = cand.content;
              else if (
                cand.content &&
                cand.content.parts &&
                Array.isArray(cand.content.parts)
              )
                ctext = cand.content.parts.map((p) => p.text || "").join("\n");
              else if (cand.content && typeof cand.content === "object")
                ctext = JSON.stringify(cand.content);
              parsed = extractJsonCandidate(ctext);
              if (parsed) break;
            }
          }
        } catch (e) {
          parsed = null;
        }

        // Save raw outputs for debugging and future re-parsing
        const rawDebug = {
          rawText: textOut,
          rawCandidates: result && result.candidates ? result.candidates : null,
        };

        // If parsed exists, attempt to expand abbreviated criterion names using the rubric text (rubText)
        function expandCriterion(crit, rub) {
          if (!crit || !rub) return crit;
          const s = String(crit).trim();
          // If the criterion already contains a dash or parentheses (likely full), keep it
          if (s.length > 20 || /[-–—\(\)]/.test(s)) return s;
          // Extract a probable code like IL 1.1 or A1.2
          const codeMatch = s.match(/[A-Za-z]{1,3}\s*\d+\.\d+/);
          const code = codeMatch
            ? codeMatch[0].replace(/\s+/g, " ").trim()
            : null;
          if (!code) return s;
          // Try to find a line in rub that contains the code and return that entire line (cleaned)
          const lines = rub
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          for (const line of lines) {
            if (line.includes(code)) {
              // return the line, but if it has leading bullets or numbers, strip them
              return line.replace(/^[-*\d\.\)\s]+/, "").trim();
            }
          }
          return s;
        }

        // If we successfully parsed JSON, run lightweight normalization
        if (parsed && parsed.items && Array.isArray(parsed.items)) {
          parsed.items = parsed.items.map((it) => {
            const newIt = Object.assign({}, it);
            if (newIt.criterion)
              newIt.criterion = expandCriterion(newIt.criterion, rubText || "");
            return newIt;
          });
        }

        // save analysis info and who requested it (including exact prompt used)
        material.aiResult = {
          ok: !!parsed,
          status: parsed ? 200 : 206,
          body: result,
          parsed,
          raw: rawDebug,
          // persist the exact prompt that was sent to the model for auditing / debugging
          promptUsed: promptText,
          by: req.user && req.user.id,
          analyzedAt: new Date(),
        };
        await course.save();
        return res.json({ ok: true, material });
      } catch (aiErr) {
        console.error("AI analysis error", aiErr && (aiErr.message || aiErr));
        material.aiResult = {
          ok: false,
          error: aiErr && (aiErr.message || aiErr),
          // even on error, store the prompt we attempted to use
          promptUsed: promptText,
          by: req.user && req.user.id,
          analyzedAt: new Date(),
        };
        await course.save();
        return res.status(500).json({
          message: "AI analysis failed",
          error: aiErr && (aiErr.message || aiErr),
        });
      }
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Server listening on ${PORT}`));
