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
    { name: "evaluationFile", maxCount: 1 },
    { name: "rubricFile", maxCount: 1 },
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
        req.files && req.files.evaluationFile
          ? req.files.evaluationFile[0]
          : null;
      const rubFile =
        req.files && req.files.rubricFile ? req.files.rubricFile[0] : null;

      if (!evalFile && !rubFile)
        return res.status(400).json({
          message:
            "Se requiere al menos un archivo (evaluationFile o rubricFile)",
        });

      const material = {
        unit: unit || "General",
        evaluation: evalFile ? path.basename(evalFile.path) : null,
        rubric: rubFile ? path.basename(rubFile.path) : null,
        uploadedBy: userId,
        createdAt: new Date(),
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
          if (!GEMINI_API_URL) return;
          const aiPrompt = String(req.body.aiPrompt || "").trim();
          const evalText = evalFile
            ? await extractTextFromFile(material.evaluation)
            : "";
          const rubText = rubFile
            ? await extractTextFromFile(material.rubric)
            : "";

          // Build a strict prompt asking the model to return JSON with fields:
          // { score: number, items: [ { criterion, score, comment } ], summary: string }
          const promptText =
            `Eres un asistente experto en corrección de evaluaciones.\n` +
            `Tu tarea: evaluar la EVALUACIÓN con la RÚBRICA adjunta. Devuelve un JSON válido (solo JSON) con la forma:\n` +
            `{"score": <0-100>, "items": [ {"criterion": "...", "score": <0-100>, "comment": "..."} ], "summary": "..." }\n` +
            `INSTRUCCIONES DEL DOCENTE: ${aiPrompt}\n\n` +
            `--- RÚBRICA ---\n${
              rubText || "(no hay rúbrica)"
            }\n\n--- EVALUACIÓN ---\n${evalText || "(no hay evaluación)"}\n\n`;

          // Prepare request body. Support two common shapes:
          // - Generative Language API: { prompt: { text: '...' }, temperature, maxOutputTokens }
          // - Vertex AI predict (aiplatform.googleapis.com): { contents: { role: 'user', parts: [{ text: '...' }] } }
          let requestBody;
          const isAiplatform =
            String(GEMINI_API_URL || "")
              .toLowerCase()
              .includes("aiplatform.googleapis.com") ||
            String(GEMINI_API_URL || "")
              .toLowerCase()
              .includes("/publishers/");
          if (isAiplatform) {
            // Vertex / aiplatform expects the payload wrapped in `instances: [ { ... } ]`.
            // Use the `contents` shape inside an instance (matches many console examples).
            requestBody = {
              instances: [
                {
                  contents: {
                    role: "user",
                    parts: [{ text: promptText }],
                  },
                },
              ],
              // parameters is optional; include tokens/temperature hints where supported
              parameters: {
                temperature: 0.0,
                maxOutputTokens: 1000,
              },
            };
          } else {
            // Default to Generative Language API shape
            requestBody = {
              prompt: { text: promptText },
              temperature: 0.0,
              maxOutputTokens: 1000,
            };
          }

          // Safe debug log: show which shape and URL will be used (no secrets)
          try {
            console.log(
              "AI call:",
              isAiplatform
                ? "Vertex aiplatform.predict"
                : "Generative Language API",
              "->",
              finalUrl ? finalUrl.split("?")[0] : GEMINI_API_URL
            );
          } catch (e) {
            /* ignore logging issues */
          }

          // Obtain an auth header: prefer service account (GOOGLE_APPLICATION_CREDENTIALS) using google-auth-library
          // BUT: if GEMINI_API_URL points to the local mock endpoint, skip google-auth entirely
          let headers = { "Content-Type": "application/json" };
          const geminiUrlStr = String(GEMINI_API_URL || "").toLowerCase();
          const skipAuthForLocal =
            geminiUrlStr.includes("localhost") ||
            geminiUrlStr.includes("127.0.0.1") ||
            geminiUrlStr.includes("/api/mock");
          if (!skipAuthForLocal) {
            try {
              const { GoogleAuth } = require("google-auth-library");
              const auth = new GoogleAuth({
                scopes: "https://www.googleapis.com/auth/cloud-platform",
              });
              const client = await auth.getClient();
              const tokenResp = await client.getAccessToken();
              const token =
                (tokenResp && (tokenResp.token || tokenResp)) || null;
              if (token) headers.Authorization = `Bearer ${token}`;
            } catch (authErr) {
              console.warn(
                "google-auth-library not available or failed to get token, falling back to API key if present",
                authErr.message || authErr
              );
            }
          } else {
            console.log(
              "Skipping Google auth because GEMINI_API_URL points to a local/mock endpoint."
            );
          }

          // final URL: attach API key if no Authorization header
          let finalUrl = GEMINI_API_URL;
          if (!headers.Authorization && GEMINI_API_KEY) {
            // append ?key= if not present
            const sep = finalUrl.includes("?") ? "&" : "?";
            finalUrl = `${finalUrl}${sep}key=${encodeURIComponent(
              GEMINI_API_KEY
            )}`;
          }

          // Helper to POST a body and return { resp, body }
          async function postJson(url, headers, obj) {
            const r = await fetch(url, {
              method: "POST",
              headers,
              body: JSON.stringify(obj),
            });
            let b = null;
            try {
              b = await r.json();
            } catch (e) {
              b = await r.text().catch(() => null);
            }
            return { resp: r, body: b };
          }

          // Try the initial requestBody, then fall back to a couple of common Vertex shapes
          let resp, body;
          ({ resp, body } = await postJson(finalUrl, headers, requestBody));

          const isUnknownFieldError = (b) => {
            try {
              const msg = (b && (b.error?.message || JSON.stringify(b))) || "";
              return (
                /unknown name\s+"?contents"?/i.test(msg) ||
                (/unknown name/i.test(msg) && /contents/i.test(msg))
              );
            } catch (e) {
              return false;
            }
          };

          if (resp && resp.status === 400 && isUnknownFieldError(body)) {
            console.warn(
              "AI endpoint rejected `contents` field — retrying with alternate payload shapes..."
            );
            // Attempt 1: instances: [{ input: promptText }]
            const alt1 = {
              instances: [{ input: promptText }],
              parameters: { temperature: 0.0, maxOutputTokens: 1000 },
            };
            ({ resp, body } = await postJson(finalUrl, headers, alt1));

            // If still bad request, try instances: [{ text: promptText }]
            if (resp && resp.status === 400) {
              const alt2 = {
                instances: [{ text: promptText }],
                parameters: { temperature: 0.0, maxOutputTokens: 1000 },
              };
              ({ resp, body } = await postJson(finalUrl, headers, alt2));
            }

            // As a last fallback, try the Generative Language shape (prompt.text)
            if (resp && resp.status === 400) {
              const alt3 = {
                prompt: { text: promptText },
                temperature: 0.0,
                maxOutputTokens: 1000,
              };
              ({ resp, body } = await postJson(finalUrl, headers, alt3));
            }
          }

          // Attempt to extract the assistant's textual content and parse JSON
          let parsed = null;
          try {
            // Google generative responses can come in several shapes.
            // Try common candidates first, then fallback to searching for a JSON substring.
            let textOut = "";
            if (body) {
              // candidates[0].content (Generative Language API)
              if (
                body.candidates &&
                Array.isArray(body.candidates) &&
                body.candidates[0] &&
                body.candidates[0].content
              ) {
                textOut = body.candidates[0].content;
              }
              // output[0].content (some Vertex responses)
              else if (
                body.output &&
                Array.isArray(body.output) &&
                body.output[0] &&
                body.output[0].content
              ) {
                textOut = body.output[0].content;
              }
              // predictions or predictions[0].content
              else if (
                body.predictions &&
                Array.isArray(body.predictions) &&
                body.predictions[0]
              ) {
                try {
                  textOut = JSON.stringify(body.predictions[0]);
                } catch (e) {
                  textOut = String(body.predictions[0]);
                }
              }
              // as a fallback, stringify the whole body
              else {
                try {
                  textOut = JSON.stringify(body);
                } catch (e) {
                  textOut = String(body);
                }
              }
            }

            // Try to find a JSON substring inside textOut
            const jsonMatch = String(textOut || "").match(/\{[\s\S]*\}/);
            if (jsonMatch) {
              parsed = JSON.parse(jsonMatch[0]);
            } else {
              // Try direct parse if body is already object
              if (typeof body === "object") parsed = body;
            }
          } catch (parseErr) {
            console.warn(
              "No se pudo parsear la salida de la IA como JSON:",
              parseErr && (parseErr.message || parseErr)
            );
            parsed = null;
          }

          // store AI response in the material record in DB (first item we just unshifted)
          try {
            const courseDoc = await Course.findById(courseId);
            if (
              courseDoc &&
              Array.isArray(courseDoc.materials) &&
              courseDoc.materials.length > 0
            ) {
              const m = courseDoc.materials.find(
                (x) =>
                  x.createdAt &&
                  x.createdAt.getTime() ===
                    new Date(material.createdAt).getTime()
              );
              if (m) {
                m.aiResult = { ok: resp.ok, status: resp.status, body, parsed };
                await courseDoc.save();
              }
            }
          } catch (dbErr) {
            console.error("Error saving AI result to DB:", dbErr);
            const outPath = path.resolve(
              uploadsDir,
              `${Date.now()}_ai_result.json`
            );
            fs.writeFileSync(
              outPath,
              JSON.stringify(
                { ok: resp.ok, status: resp.status, body, parsed },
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
    const items = (course.materials || []).map((m) => ({
      unit: m.unit,
      evaluationUrl: m.evaluation ? host + "/uploads/" + m.evaluation : null,
      rubricUrl: m.rubric ? host + "/uploads/" + m.rubric : null,
      uploadedBy: m.uploadedBy,
      createdAt: m.createdAt,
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
    const makeResult = (extraSummary = "") => ({
      score: baseScore,
      items: [
        {
          criterion: "Claridad",
          score: Math.max(0, Math.min(100, Math.round(baseScore * 0.9))),
          comment: "Evaluación clara en general.",
        },
        {
          criterion: "Cobertura de rúbrica",
          score: Math.max(0, Math.min(100, Math.round(baseScore * 0.8))),
          comment: "Coincidencias parciales con la rúbrica.",
        },
      ],
      summary: `Evaluación automática simulada. Prompt recibido: ${prompt.substring(
        0,
        120
      )}${extraSummary}`,
    });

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
        return res
          .status(429)
          .json({
            error: "rate_limit",
            message: "Rate limit simulated by mock",
          });
      }
      if (forceStatus === 500) {
        return res
          .status(500)
          .json({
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

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Server listening on ${PORT}`));
