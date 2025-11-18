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
const Section = require("./models/Section");
const Setting = require("./models/Setting");
const Audit = require("./models/Audit");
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

// Search users (students) by email, RUT, or name
// GET /api/users/search?q=<query>
// IMPORTANT: This MUST be defined BEFORE /api/users/:id to avoid route conflicts
app.get("/api/users/search", authenticate, async (req, res) => {
  try {
    const query = String(req.query.q || "").trim();
    if (!query || query.length < 2) {
      return res.json([]);
    }

    // Only teachers and admins can search for users
    if (req.user.perfil !== "Docente" && req.user.perfil !== "Administrador") {
      return res.status(403).json({ message: "No autorizado" });
    }

    // Search by email, RUT, or name (case insensitive)
    const regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

    const users = await User.find({
      perfil: "Estudiante",
      $or: [
        { correo: regex },
        { rut: regex },
        { nombre: regex },
        { apellido: regex },
      ],
    })
      .select("_id nombre apellido correo rut")
      .limit(20);

    return res.json(users);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Debug endpoint: Get all users with their profiles (TEMPORARY - REMOVE IN PRODUCTION)
// Placed BEFORE /api/users/:id to avoid route collision where 'all' is interpreted as an :id
app.get("/api/users/all", authenticate, async (req, res) => {
  try {
    // Only admins (and teachers for convenience) can see all users
    if (req.user.perfil !== "Administrador" && req.user.perfil !== "Docente") {
      return res.status(403).json({ message: "No autorizado" });
    }

    const users = await User.find({})
      .select("_id nombre apellido correo rut perfil")
      .limit(100);

    const byPerfil = users.reduce((acc, user) => {
      const p = user.perfil || "undefined";
      if (!acc[p]) acc[p] = 0;
      acc[p]++;
      return acc;
    }, {});

    console.log("[DEBUG] Users by perfil:", byPerfil);
    return res.json({ total: users.length, byPerfil, users });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Get user by ID
app.get("/api/users/:id", authenticate, async (req, res) => {
  try {
    const userId = req.params.id;
    // Users can only see their own info (or admins can see any)
    if (
      String(req.user.id) !== String(userId) &&
      req.user.perfil !== "Administrador"
    ) {
      return res.status(403).json({ message: "No autorizado" });
    }

    const user = await User.findById(userId).select("-password");
    if (!user)
      return res.status(404).json({ message: "Usuario no encontrado" });

    return res.json(user);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

function authenticate(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ message: "No autorizado" });

  const parts = auth.split(" ");
  if (parts.length !== 2 || parts[0] !== "Bearer") {
    return res.status(401).json({ message: "Formato de token inválido" });
  }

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
      .populate("students", "nombre apellido correo")
      .populate("sections.students", "nombre apellido correo");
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

      // DO NOT auto-run full analysis on upload. Instead, the UI will:
      // 1. Call /context to extract context
      // 2. Teacher approves context
      // 3. Call /analyze with approved context
      // This ensures human-in-the-loop validation before scoring.

      return res.status(201).json({ ok: true, material });
    } catch (err) {
      console.error(err);
      // Multer fileFilter errors end up here
      return res.status(500).json({ message: err.message || "Error interno" });
    }
  }
);

// Legacy async AI analysis code removed from upload endpoint (moved to dedicated /analyze endpoint)
// If you need the old auto-analysis behavior for testing, use the /analyze endpoint explicitly.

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
      // include publish status and related fields
      status: m.status || "pending_review",
      publishedAt: m.publishedAt || null,
      publishedBy: m.publishedBy || null,
      publishedToStudents: m.publishedToStudents || [],
      // include teacher override if present
      teacherOverride: m.teacherOverride || null,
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

// ===== SECCIÓN MANAGEMENT ENDPOINTS =====

// Agregar una nueva sección a un curso
// POST /api/courses/:id/sections
app.post("/api/courses/:id/sections", authenticate, async (req, res) => {
  try {
    const { sectionCode } = req.body; // ej: "001-D", "002-V"
    if (!sectionCode || !/^\d{3}-[DV]$/.test(sectionCode)) {
      return res.status(400).json({
        message: "Código de sección inválido. Formato esperado: 001-D o 001-V",
      });
    }

    const course = await Course.findById(req.params.id);
    if (!course) {
      return res.status(404).json({ message: "Curso no encontrado" });
    }

    // Verificar que el usuario es docente del curso
    const isTeacher = (course.teachers || []).some(
      (t) => String(t) === String(req.user.id)
    );
    if (!isTeacher) {
      return res.status(403).json({
        message: "Solo los docentes del curso pueden agregar secciones",
      });
    }

    // Verificar que la sección no existe ya
    const exists = (course.sections || []).some((s) => s.code === sectionCode);
    if (exists) {
      return res.status(409).json({
        message: "La sección ya existe en este curso",
      });
    }

    // Agregar la nueva sección
    if (!course.sections) course.sections = [];
    course.sections.push({
      code: sectionCode,
      students: [],
      createdAt: new Date(),
    });

    await course.save();

    // Populate y devolver el curso actualizado
    await course.populate("teachers", "nombre apellido correo");
    await course.populate("students", "nombre apellido correo");
    await course.populate("sections.students", "nombre apellido correo");

    return res.status(201).json(course);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Eliminar una sección de un curso
// DELETE /api/courses/:id/sections/:sectionCode
app.delete(
  "/api/courses/:id/sections/:sectionCode",
  authenticate,
  async (req, res) => {
    try {
      const course = await Course.findById(req.params.id);
      if (!course) {
        return res.status(404).json({ message: "Curso no encontrado" });
      }

      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(req.user.id)
      );
      if (!isTeacher) {
        return res.status(403).json({
          message: "Solo los docentes del curso pueden eliminar secciones",
        });
      }

      const sectionIndex = (course.sections || []).findIndex(
        (s) => s.code === req.params.sectionCode
      );
      if (sectionIndex === -1) {
        return res.status(404).json({ message: "Sección no encontrada" });
      }

      course.sections.splice(sectionIndex, 1);
      await course.save();

      // Populate y devolver el curso actualizado
      await course.populate("teachers", "nombre apellido correo");
      await course.populate("students", "nombre apellido correo");
      await course.populate("sections.students", "nombre apellido correo");

      return res.json(course);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// Inscribir estudiante en una sección
// POST /api/courses/:id/sections/:sectionCode/students
app.post(
  "/api/courses/:id/sections/:sectionCode/students",
  authenticate,
  async (req, res) => {
    try {
      const { studentId } = req.body;
      if (!studentId) {
        return res.status(400).json({ message: "studentId requerido" });
      }

      const course = await Course.findById(req.params.id);
      if (!course) {
        return res.status(404).json({ message: "Curso no encontrado" });
      }

      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(req.user.id)
      );
      if (!isTeacher) {
        return res.status(403).json({
          message: "Solo los docentes del curso pueden inscribir estudiantes",
        });
      }

      const section = (course.sections || []).find(
        (s) => s.code === req.params.sectionCode
      );
      if (!section) {
        return res.status(404).json({ message: "Sección no encontrada" });
      }

      // Verificar que el estudiante existe
      const student = await User.findById(studentId);
      if (!student || student.perfil !== "Estudiante") {
        return res.status(404).json({ message: "Estudiante no encontrado" });
      }

      // VALIDACIÓN: Verificar que el estudiante no está ya en otra sección del mismo curso
      const inOtherSection = (course.sections || []).some(
        (s) =>
          s.code !== req.params.sectionCode &&
          (s.students || []).some((sid) => String(sid) === String(studentId))
      );
      if (inOtherSection) {
        return res.status(409).json({
          message:
            "El estudiante ya está inscrito en otra sección de este curso",
        });
      }

      // Verificar que no está ya en esta sección
      const alreadyInSection = (section.students || []).some(
        (sid) => String(sid) === String(studentId)
      );
      if (alreadyInSection) {
        return res.status(409).json({
          message: "El estudiante ya está inscrito en esta sección",
        });
      }

      // Agregar estudiante a la sección
      if (!section.students) section.students = [];
      section.students.push(studentId);

      // También agregarlo al array general de students del curso (para compatibilidad)
      if (!course.students) course.students = [];
      const inCourseStudents = course.students.some(
        (sid) => String(sid) === String(studentId)
      );
      if (!inCourseStudents) {
        course.students.push(studentId);
      }

      await course.save();

      // Populate para devolver datos completos (mantener consistencia del panel)
      await course.populate("teachers", "nombre apellido correo");
      await course.populate("students", "nombre apellido correo");
      await course.populate("sections.students", "nombre apellido correo");
      return res.json(course);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// Desinscribir estudiante de una sección
// DELETE /api/courses/:id/sections/:sectionCode/students/:studentId
app.delete(
  "/api/courses/:id/sections/:sectionCode/students/:studentId",
  authenticate,
  async (req, res) => {
    try {
      const course = await Course.findById(req.params.id);
      if (!course) {
        return res.status(404).json({ message: "Curso no encontrado" });
      }

      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(req.user.id)
      );
      if (!isTeacher) {
        return res.status(403).json({
          message:
            "Solo los docentes del curso pueden desinscribir estudiantes",
        });
      }

      const section = (course.sections || []).find(
        (s) => s.code === req.params.sectionCode
      );
      if (!section) {
        return res.status(404).json({ message: "Sección no encontrada" });
      }

      const studentIndex = (section.students || []).findIndex(
        (sid) => String(sid) === String(req.params.studentId)
      );
      if (studentIndex === -1) {
        return res.status(404).json({
          message: "Estudiante no encontrado en esta sección",
        });
      }

      // Remover estudiante de la sección
      section.students.splice(studentIndex, 1);

      // Si el estudiante no está en ninguna otra sección, removerlo del array general
      const inOtherSection = (course.sections || []).some(
        (s) =>
          s.code !== req.params.sectionCode &&
          (s.students || []).some(
            (sid) => String(sid) === String(req.params.studentId)
          )
      );
      if (!inOtherSection) {
        const courseStudentIndex = (course.students || []).findIndex(
          (sid) => String(sid) === String(req.params.studentId)
        );
        if (courseStudentIndex !== -1) {
          course.students.splice(courseStudentIndex, 1);
        }
      }

      await course.save();
      await course.populate("teachers", "nombre apellido correo");
      await course.populate("students", "nombre apellido correo");
      await course.populate("sections.students", "nombre apellido correo");
      return res.json(course);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// ===== FIN SECCIÓN MANAGEMENT =====

// --- Section collection endpoints (new model) ---
// List sections (optionally filter by course id)
app.get("/api/sections", async (req, res) => {
  try {
    const filter = {};
    if (req.query.course) filter.course = req.query.course;
    const sections = await Section.find(filter)
      .populate("teachers", "nombre apellido correo")
      .populate("students", "nombre apellido correo")
      .limit(200);
    return res.json(sections);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Get a section by id (with gradebook student info)
app.get("/api/sections/:id", authenticate, async (req, res) => {
  try {
    const sec = await Section.findById(req.params.id).populate(
      "teachers students gradebook.student",
      "nombre apellido correo"
    );
    if (!sec) return res.status(404).json({ message: "Sección no encontrada" });

    // If requester is Estudiante, only allow access if the student belongs to the section
    if (req.user.perfil === "Estudiante") {
      const belongs = (sec.students || []).some(
        (s) => String(s._id || s) === String(req.user.id)
      );
      if (!belongs) return res.status(403).json({ message: "No autorizado" });
    }

    return res.json(sec);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Create a new Section (teacher or admin)
app.post("/api/sections", authenticate, async (req, res) => {
  try {
    const { course: courseId, code, term } = req.body;
    if (!courseId || !code) return res.status(400).json({ message: "course y code requeridos" });

    // Basic check: allow only Docente or Administrador
    if (req.user.perfil !== "Docente" && req.user.perfil !== "Administrador") {
      return res.status(403).json({ message: "No autorizado" });
    }

    // Ensure no duplicate
    const exists = await Section.findOne({ course: courseId, code }).exec();
    if (exists) return res.status(409).json({ message: "Sección ya existe" });

    const sec = new Section({ course: courseId, code, term, teachers: [req.user.id] });
    await sec.save();
    return res.status(201).json(sec);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Get gradebook for a section. Students see only their row; teachers/admins see all.
app.get("/api/sections/:id/gradebook", authenticate, async (req, res) => {
  try {
    const sec = await Section.findById(req.params.id).populate("gradebook.student", "nombre apellido correo");
    if (!sec) return res.status(404).json({ message: "Sección no encontrada" });

    if (req.user.perfil === "Estudiante") {
      const entry = (sec.gradebook || []).find((g) => String(g.student._id || g.student) === String(req.user.id));
      return res.json({ gradebook: entry ? [entry] : [] });
    }

    // teachers/admins: return full gradebook
    return res.json({ gradebook: sec.gradebook || [] });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Add or update evaluation entry in gradebook for a student (teacher/admin only)
app.post("/api/sections/:id/gradebook/:studentId", authenticate, express.json(), async (req, res) => {
  try {
    const sec = await Section.findById(req.params.id);
    if (!sec) return res.status(404).json({ message: "Sección no encontrada" });

    // Authorization: must be teacher of the section or admin
    const isTeacher = (sec.teachers || []).some((t) => String(t) === String(req.user.id));
    if (!isTeacher && req.user.perfil !== "Administrador") return res.status(403).json({ message: "No autorizado" });

    const studentId = req.params.studentId;
    const payload = req.body || {};
    if (!payload.label && typeof payload.scorePercent !== 'number' && typeof payload.finalScore !== 'number') {
      return res.status(400).json({ message: "Payload inválido" });
    }

    // find or create gradebook entry for student
    let entry = (sec.gradebook || []).find((g) => String(g.student) === String(studentId));
    if (!entry) {
      entry = { student: studentId, evaluations: [] };
      sec.gradebook = sec.gradebook || [];
      sec.gradebook.push(entry);
    }

    // If payload includes evaluationId or label, create a new evaluation record
    const evalRecord = {
      evaluationId: payload.evaluationId || undefined,
      label: payload.label || payload.label || "(sin etiqueta)",
      scorePercent: typeof payload.scorePercent === 'number' ? payload.scorePercent : undefined,
      finalScore: typeof payload.finalScore === 'number' ? payload.finalScore : undefined,
      feedback: payload.feedback || null,
      published: payload.published === true,
      publishedAt: payload.published === true ? new Date() : undefined,
      updatedAt: new Date(),
    };

    entry.evaluations = entry.evaluations || [];
    entry.evaluations.push(evalRecord);

    // recompute simple averages
    if (typeof sec.recomputeAverages === 'function') sec.recomputeAverages();

    await sec.save();
    await sec.populate("gradebook.student", "nombre apellido correo");
    return res.json({ ok: true, gradebook: entry });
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

      console.log(
        `[analyze] request course=${req.params.id} index=${idx} eval=${
          material.evaluation
        } rub=${material.rubric} contextApproved=${
          material.aiResult && material.aiResult.contextApproved ? true : false
        } requester=${req.user && req.user.id}`
      );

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

      // Prefer approved context; if not available, fall back to last extracted context
      const approvedContext =
        material &&
        material.aiResult &&
        material.aiResult.contextApproved &&
        (material.aiResult.contextApproved.context ||
          material.aiResult.contextApproved);
      const extractedContext =
        material &&
        material.aiResult &&
        material.aiResult.context &&
        material.aiResult.context.parsed
          ? material.aiResult.context.parsed
          : null;

      // Prefer approved rubric; if not available, fall back to last parsed rubric
      const approvedRubric =
        material &&
        material.aiResult &&
        material.aiResult.rubricApproved &&
        (material.aiResult.rubricApproved.rubric ||
          material.aiResult.rubricApproved);
      const parsedRubric =
        material &&
        material.aiResult &&
        material.aiResult.rubricParsed &&
        material.aiResult.rubricParsed.parsed
          ? material.aiResult.rubricParsed.parsed
          : null;

      const promptText =
        `Actuarás como mi asistente docente evaluador. Tu único objetivo es analizar los materiales de un estudiante que te proporcionaré y evaluarlos estrictamente contra los criterios de la rúbrica que te detallo a continuación.\n\n` +
        `INSTRUCCIONES DE CÁLCULO DE NOTA FINAL:\n` +
        `1. Calcula scorePercent como el PROMEDIO PONDERADO usando weightPercent definido en la rúbrica aprobada (o parseada). Si no hay pesos, usa promedio simple.\n` +
        `2. Convierte scorePercent a escala chilena usando EXACTAMENTE esta fórmula: finalScore = 1.0 + (scorePercent / 100) * 6.0\n` +
        `3. Redondea finalScore a 1 decimal (ej: 6.8, 5.4, 4.0)\n` +
        `4. NUNCA uses valores subjetivos o estimaciones - sigue la fórmula matemática estricta\n\n` +
        `${requiredResponseFormat}\n\n` +
        // Fuente de verdad #1: rúbrica en JSON (aprobada o parseada)
        `${
          approvedRubric
            ? `--- RUBRICA(JSON) APROBADA ---\n${JSON.stringify(
                approvedRubric
              )}\n\n`
            : parsedRubric
            ? `--- RUBRICA(JSON) PARSEADA ---\n${JSON.stringify(
                parsedRubric
              )}\n\n`
            : ""
        }` +
        // Fuente de verdad #2: contexto del estudiante (aprobado o extraído)
        `${
          approvedContext
            ? `--- CONTEXTO VALIDADO ---\n${JSON.stringify(
                approvedContext
              )}\n\n`
            : extractedContext
            ? `--- CONTEXTO EXTRAÍDO (sin aprobar) ---\n${JSON.stringify(
                extractedContext
              )}\n\n`
            : ""
        }` +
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
        `- Si el mismo texto se evalúa dos veces, DEBE dar el mismo resultado\n` +
        `- La evaluación del estudiante y sus materiales son la única evidencia que puedes usar para determinar si el estudiante cumplió o no con los criterios de la rúbrica.`;

      // Call the same AI helper used elsewhere in file
      try {
        const { GoogleGenAI } = require("@google/genai");
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const result = await ai.models.generateContent({
          model: "gemini-2.5-pro",
          contents: promptText,
          generationConfig: {
            temperature: 0,
            topK: 1,
            topP: 0.5,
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

// Parse rubric (Fuente de verdad #1)
// POST /api/courses/:id/materials/:index/rubric/parse
app.post(
  "/api/courses/:id/materials/:index/rubric/parse",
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

      // Only teacher of course or admin
      const userId = req.user && req.user.id;
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher && req.user.perfil !== "Administrador")
        return res.status(403).json({ message: "No autorizado" });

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
          console.warn("Rubric extraction failed", e && (e.message || e));
        }
        return "";
      }

      const rubText = rubFile ? await extractText(rubFile) : "";
      const normRub = normalizeForAI(rubText || "");

      const requiredFormat =
        'RESPONDE SOLO CON UN JSON VALIDO EXACTO: {"criteria":[{"code":"string","name":"string","description":"string","weightPercent":<0-100>}], "notes":"string opcional"} - SIN TEXTO FUERA DEL JSON.';

      const prompt =
        `Eres un parser determinista de rúbricas. Extrae criterios con sus nombres completos, descripciones y ponderaciones (weightPercent).\n` +
        `Si la rúbrica no trae pesos, infiere pesos PROPORCIONALES y normaliza para que sumen 100 (distribución uniforme si no hay señales).\n` +
        `No crees criterios nuevos que no existan en el texto.\n\n` +
        `${requiredFormat}\n\n` +
        `--- RÚBRICA (texto) ---\n${normRub || "(sin rúbrica)"}`;

      try {
        const { GoogleGenAI } = require("@google/genai");
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const result = await ai.models.generateContent({
          model: "gemini-2.5-pro",
          contents: prompt,
          generationConfig: {
            temperature: 0,
            topK: 1,
            topP: 0.95,
            maxOutputTokens: 1024,
            candidateCount: 1,
            responseMimeType: "application/json",
          },
        });

        let textOut = "";
        if (result && result.candidates && Array.isArray(result.candidates)) {
          const cand = result.candidates[0];
          if (cand && cand.content) {
            const c = cand.content;
            if (typeof c === "string") textOut = c;
            else if (c.parts && Array.isArray(c.parts))
              textOut = c.parts.map((p) => p.text || "").join("\n");
            else if (typeof c === "object") textOut = JSON.stringify(c);
          }
        }

        let parsed = null;
        try {
          parsed = JSON.parse(textOut.trim());
        } catch (e) {
          parsed = null;
        }

        material.aiResult = material.aiResult || {};
        material.aiResult.rubricParsed = {
          ok: !!parsed,
          status: parsed ? 200 : 206,
          body: result,
          parsed,
          raw: { rawText: textOut, rawCandidates: result?.candidates || null },
          promptUsed: prompt,
          by: req.user && req.user.id,
          analyzedAt: new Date(),
        };
        await course.save();
        return res.json({ ok: true, rubric: material.aiResult.rubricParsed });
      } catch (aiErr) {
        console.error(
          "Rubric parse AI error",
          aiErr && (aiErr.message || aiErr)
        );
        material.aiResult = material.aiResult || {};
        material.aiResult.rubricParsed = {
          ok: false,
          error: aiErr && (aiErr.message || aiErr),
          by: req.user && req.user.id,
          analyzedAt: new Date(),
        };
        await course.save();
        return res.status(500).json({ message: "Rubric parse failed" });
      }
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// Approve rubric (teacher may edit)
// POST /api/courses/:id/materials/:index/rubric/approve  Body: { rubric?: object }
app.post(
  "/api/courses/:id/materials/:index/rubric/approve",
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

      const userId = req.user && req.user.id;
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher && req.user.perfil !== "Administrador")
        return res.status(403).json({ message: "No autorizado" });

      const provided = req.body && req.body.rubric ? req.body.rubric : null;
      const parsed =
        material.aiResult &&
        material.aiResult.rubricParsed &&
        material.aiResult.rubricParsed.parsed
          ? material.aiResult.rubricParsed.parsed
          : null;
      if (!provided && !parsed) {
        return res.status(400).json({
          message:
            "No hay rúbrica para aprobar. Ejecuta parseo de rúbrica primero o envía una rúbrica en el body.",
        });
      }

      material.aiResult = material.aiResult || {};
      material.aiResult.rubricApproved = {
        by: req.user && req.user.id,
        approvedAt: new Date(),
        source: provided ? "teacher_edited" : "parsed",
        rubric: provided || parsed,
      };
      await course.save();
      return res.json({
        ok: true,
        rubricApproved: material.aiResult.rubricApproved,
      });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// Optional forensics: AI usage and plagiarism quick pass
// POST /api/courses/:id/materials/:index/analyze/forensics
app.post(
  "/api/courses/:id/materials/:index/analyze/forensics",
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
      const userId = req.user && req.user.id;
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher && req.user.perfil !== "Administrador")
        return res.status(403).json({ message: "No autorizado" });

      const evalFile = material.evaluation
        ? path.resolve(uploadsDir, material.evaluation)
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
      const normEval = normalizeForAI(evalText || "");

      const required =
        'RESPONDE SOLO CON JSON: {"aiUsage":{"detected":<bool>,"signals":["string"],"aiUsagePercent":<0-100>,"confidence":<0-1>},"plagiarism":{"riskPercent":<0-100>,"matchedFragments":[{"snippet":"string","reason":"string"}],"confidence":<0-1>}}';
      const prompt = `Eres un analista forense de textos académicos. Detecta señales de uso de IA y posibles indicios de plagio solo con el texto provisto (no uses conocimiento externo).\n\n${required}\n\n--- EVALUACIÓN ---\n${normEval}`;

      try {
        const { GoogleGenAI } = require("@google/genai");
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const result = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: prompt,
          generationConfig: {
            temperature: 0,
            topK: 1,
            topP: 0.95,
            maxOutputTokens: 1024,
            candidateCount: 1,
            responseMimeType: "application/json",
          },
        });

        let textOut = "";
        if (result && result.candidates && Array.isArray(result.candidates)) {
          const cand = result.candidates[0];
          if (cand && cand.content) {
            const c = cand.content;
            if (typeof c === "string") textOut = c;
            else if (c.parts && Array.isArray(c.parts))
              textOut = c.parts.map((p) => p.text || "").join("\n");
            else if (typeof c === "object") textOut = JSON.stringify(c);
          }
        }
        let parsed = null;
        try {
          parsed = JSON.parse(textOut.trim());
        } catch (e) {
          parsed = null;
        }

        material.aiResult = material.aiResult || {};
        material.aiResult.forensics = {
          ok: !!parsed,
          status: parsed ? 200 : 206,
          body: result,
          parsed,
          raw: { rawText: textOut, rawCandidates: result?.candidates || null },
          promptUsed: prompt,
          by: req.user && req.user.id,
          analyzedAt: new Date(),
        };
        await course.save();
        return res.json({ ok: true, forensics: material.aiResult.forensics });
      } catch (aiErr) {
        console.error("Forensics AI error", aiErr && (aiErr.message || aiErr));
        material.aiResult = material.aiResult || {};
        material.aiResult.forensics = {
          ok: false,
          error: aiErr && (aiErr.message || aiErr),
          by: req.user && req.user.id,
          analyzedAt: new Date(),
        };
        await course.save();
        return res.status(500).json({ message: "Forensics failed" });
      }
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// Context-extract endpoint (human-in-the-loop step 1)
// POST /api/courses/:id/materials/:index/context
// Returns a structured JSON with detected criteria, evidence snippets and a confidence score
app.post(
  "/api/courses/:id/materials/:index/context",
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

      // Only teacher of course or admin can request context extraction
      const userId = req.user && req.user.id;
      console.log(
        `[context] request course=${req.params.id} index=${idx} eval=${material.evaluation} rub=${material.rubric} requester=${userId}`
      );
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

      const normEval = normalizeForAI(evalText || "");
      const normRub = normalizeForAI(rubText || "");

      const requiredResponseFormat =
        'RESPONDE SOLO CON UN JSON VALIDO con esta estructura EXACTA: {"extractedContent":{"summary":"string","mainClaims":["string"],"keyData":["string"],"notableQuotes":["string"],"structure":"string"},"confidence":<0.0-1.0>} - NO agregues texto fuera del JSON.';

      const promptText =
        `Eres un extractor de contenido académico. Tu tarea es identificar y extraer el contenido relevante de la evaluación (no hacer mapeo a la rúbrica). El objetivo es producir un resumen objetivo del texto de la evaluación, listar las afirmaciones o "main claims" del estudiante, extraer datos claves (números, tablas, resultados), y proporcionar 2-4 citas/texto relevante que sirvan como evidencia. Debes responder SOLO con JSON válido siguiendo la estructura solicitada y nada más.\n\n` +
        `${requiredResponseFormat}\n\n` +
        `--- EVALUACIÓN (texto normalizado) ---\n${
          normEval || "(no hay evaluación)"
        }\n\n` +
        `INSTRUCCIONES:\n` +
        `1) "extractedContent.summary": escribe 2-4 frases que describan objetivamente el contenido y propósito de la evaluación (qué hizo el estudiante, metodología, resultados principales).\n` +
        `2) "extractedContent.mainClaims": lista corta con las principales afirmaciones o conclusiones expresadas por el estudiante (cada item una oración corta).\n` +
        `3) "extractedContent.keyData": extrae valores numéricos, porcentajes, métricas, o resultados importantes mencionados. Cada item debe ser una breve frase.\n` +
        `4) "extractedContent.notableQuotes": incluye 2-4 fragmentos textuales copiadas de la evaluación (máx 200 caracteres cada una) que ilustren las afirmaciones o hallazgos.\n` +
        `5) "extractedContent.structure": una frase que describa la estructura del documento (ej: "Introducción, Metodología, Resultados, Conclusión").\n` +
        `6) "confidence": número entre 0.0 y 1.0 que exprese cuánta certeza tienes en que estos elementos representan fielmente el contenido del documento.\n` +
        `7) NO intentes mapear a la rúbrica ni producir puntajes — eso se hace en la etapa de análisis final.\n` +
        `8) NO agregues texto fuera del JSON. Sigue el formato exactamente.`;
      try {
        const { GoogleGenAI } = require("@google/genai");
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const result = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: promptText,
          generationConfig: {
            temperature: 0,
            topK: 1,
            topP: 0.5,
            maxOutputTokens: 1024,
            candidateCount: 1,
            responseMimeType: "application/json",
          },
        });

        // extract text from candidate
        let textOut = "";
        if (result && result.candidates && Array.isArray(result.candidates)) {
          const cand = result.candidates[0];
          if (cand && cand.content) {
            const c = cand.content;
            if (typeof c === "string") textOut = c;
            else if (c.parts && Array.isArray(c.parts))
              textOut = c.parts.map((p) => p.text || "").join("\n");
            else if (typeof c === "object") textOut = JSON.stringify(c);
          }
        }

        // helper to find JSON
        function extractJsonCandidate(t) {
          if (!t || typeof t !== "string") return null;
          const trimmed = t.trim();
          if (/^[\[{]/.test(trimmed)) {
            try {
              return JSON.parse(trimmed);
            } catch (e) {
              // continue
            }
          }
          const jsonMatch = String(t || "").match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            try {
              return JSON.parse(jsonMatch[0]);
            } catch (e) {
              return null;
            }
          }
          return null;
        }

        let parsed = extractJsonCandidate(textOut);
        const rawDebug = {
          rawText: textOut,
          rawCandidates: result && result.candidates ? result.candidates : null,
        };

        // Persist under material.aiResult.context
        material.aiResult = material.aiResult || {};
        material.aiResult.context = {
          ok: !!parsed,
          status: parsed ? 200 : 206,
          body: result,
          parsed: parsed,
          raw: rawDebug,
          promptUsed: promptText,
          by: req.user && req.user.id,
          analyzedAt: new Date(),
        };
        await course.save();
        return res.json({ ok: true, context: material.aiResult.context });
      } catch (aiErr) {
        console.error(
          "Context extract AI error",
          aiErr && (aiErr.message || aiErr)
        );
        material.aiResult = material.aiResult || {};
        material.aiResult.context = {
          ok: false,
          error: aiErr && (aiErr.message || aiErr),
          promptUsed: promptText,
          by: req.user && req.user.id,
          analyzedAt: new Date(),
        };
        await course.save();
        return res.status(500).json({
          message: "Context extraction failed",
          error: aiErr && (aiErr.message || aiErr),
        });
      }
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// Approve or save a teacher-edited context: POST /api/courses/:id/materials/:index/context/approve
// Body: { context?: <object> }  - if omitted, the endpoint will use the last extracted context (material.aiResult.context.parsed)
app.post(
  "/api/courses/:id/materials/:index/context/approve",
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

      // Only teacher of course or admin can approve context
      const userId = req.user && req.user.id;
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher && req.user.perfil !== "Administrador")
        return res.status(403).json({ message: "No autorizado" });

      // Prefer explicit context in body (teacher may edit it), otherwise fall back to last parsed context
      const provided = req.body && req.body.context ? req.body.context : null;
      const sourceParsed =
        material.aiResult &&
        material.aiResult.context &&
        material.aiResult.context.parsed
          ? material.aiResult.context.parsed
          : null;

      if (!provided && !sourceParsed) {
        return res.status(400).json({
          message:
            "No hay contexto para aprobar. Ejecuta extracción de contexto primero o envía un contexto en el body.",
        });
      }

      const toSave = provided || sourceParsed;

      // Persist approved context
      material.aiResult = material.aiResult || {};
      material.aiResult.contextApproved = {
        by: req.user && req.user.id,
        approvedAt: new Date(),
        source: provided ? "teacher_edited" : "extracted",
        context: toSave,
      };

      await course.save();
      return res.json({
        ok: true,
        contextApproved: material.aiResult.contextApproved,
      });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// Teacher override: permite al docente editar nota y feedback manualmente
// POST /api/courses/:id/materials/:index/override
// Body: { finalScore?: number, feedback?: string, summary?: string, strengths?: [], weaknesses?: [], suggestions?: [] }
app.post(
  "/api/courses/:id/materials/:index/override",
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

      // Only teacher of course or admin can override
      const userId = req.user && req.user.id;
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher && req.user.perfil !== "Administrador")
        return res.status(403).json({ message: "No autorizado" });

      const {
        finalScore,
        feedback,
        summary,
        strengths,
        weaknesses,
        suggestions,
      } = req.body;

      // Validate finalScore if provided
      if (
        finalScore !== undefined &&
        (typeof finalScore !== "number" || finalScore < 1.0 || finalScore > 7.0)
      ) {
        return res.status(400).json({
          message: "finalScore debe ser un número entre 1.0 y 7.0",
        });
      }

      // Build override object with provided fields
      const override = {
        by: userId,
        editedAt: new Date(),
      };
      if (finalScore !== undefined) override.finalScore = finalScore;
      if (feedback !== undefined) override.feedback = feedback;
      if (summary !== undefined) override.summary = summary;
      if (strengths !== undefined) override.strengths = strengths;
      if (weaknesses !== undefined) override.weaknesses = weaknesses;
      if (suggestions !== undefined) override.suggestions = suggestions;

      // Merge with existing override to preserve fields not being updated
      material.teacherOverride = {
        ...(material.teacherOverride || {}),
        ...override,
      };

      await course.save();
      return res.json({ ok: true, teacherOverride: material.teacherOverride });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// Publish material to student (change status to 'published')
// POST /api/courses/:id/materials/:index/publish
// Body: { studentIds?: string[] } (array de IDs de estudiantes a quienes publicar)
app.post(
  "/api/courses/:id/materials/:index/publish",
  authenticate,
  express.json(),
  async (req, res) => {
    try {
      console.log("[PUBLISH DEBUG] Request body:", req.body);
      console.log("[PUBLISH DEBUG] Course ID:", req.params.id);
      console.log("[PUBLISH DEBUG] Material index:", req.params.index);

      const course = await Course.findById(req.params.id);
      if (!course) {
        console.log("[PUBLISH DEBUG] Course not found");
        return res.status(404).json({ message: "Curso no encontrado" });
      }

      const idx = parseInt(req.params.index, 10);
      if (
        Number.isNaN(idx) ||
        !Array.isArray(course.materials) ||
        idx < 0 ||
        idx >= course.materials.length
      ) {
        console.log("[PUBLISH DEBUG] Invalid material index");
        return res.status(400).json({ message: "Índice de material inválido" });
      }

      const material = course.materials[idx];
      console.log("[PUBLISH DEBUG] Material before update:", {
        status: material.status,
        publishedAt: material.publishedAt,
        publishedToStudents: material.publishedToStudents,
      });

      // Only teacher of course or admin can publish
      const userId = req.user && req.user.id;
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher && req.user.perfil !== "Administrador") {
        console.log("[PUBLISH DEBUG] User not authorized");
        return res.status(403).json({ message: "No autorizado" });
      }

      // Validate studentIds if provided
      const { studentIds } = req.body;
      console.log("[PUBLISH DEBUG] Student IDs from request:", studentIds);

      if (studentIds && Array.isArray(studentIds)) {
        // Verify all students are enrolled in the course
        const enrolledStudentIds = (course.students || []).map((s) =>
          String(s)
        );
        console.log("[PUBLISH DEBUG] Enrolled students:", enrolledStudentIds);

        const invalidStudents = studentIds.filter(
          (id) => !enrolledStudentIds.includes(String(id))
        );
        if (invalidStudents.length > 0) {
          console.log("[PUBLISH DEBUG] Invalid students:", invalidStudents);
          return res.status(400).json({
            message: "Algunos estudiantes no están inscritos en este curso",
          });
        }
      }

      // Update status and metadata
      material.status = "published";
      material.publishedAt = new Date();
      material.publishedBy = userId;

      // Store which students should receive this evaluation
      if (studentIds && Array.isArray(studentIds) && studentIds.length > 0) {
        material.publishedToStudents = studentIds;
      }

      console.log("[PUBLISH DEBUG] Material after update (before save):", {
        status: material.status,
        publishedAt: material.publishedAt,
        publishedToStudents: material.publishedToStudents,
      });

      await course.save();
      console.log("[PUBLISH DEBUG] Course saved successfully");

      // TODO: En el futuro, enviar notificación a los estudiantes seleccionados
      // por email, push notification, etc.

      const response = {
        ok: true,
        status: material.status,
        publishedAt: material.publishedAt,
        publishedToStudents: material.publishedToStudents || [],
      };
      console.log("[PUBLISH DEBUG] Sending response:", response);

      return res.json(response);
    } catch (err) {
      console.error("[PUBLISH DEBUG] Error:", err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// Update material status (pending_review, published)
// PATCH /api/courses/:id/materials/:index/status
// Body: { status: "pending_review" | "published" }
app.patch(
  "/api/courses/:id/materials/:index/status",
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

      // Only teacher of course or admin can change status
      const userId = req.user && req.user.id;
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher && req.user.perfil !== "Administrador")
        return res.status(403).json({ message: "No autorizado" });

      const { status } = req.body;
      if (!status || !["pending_review", "published"].includes(status)) {
        return res.status(400).json({
          message: 'status debe ser "pending_review" o "published"',
        });
      }

      material.status = status;
      // If changing to published, set publishedAt and publishedBy
      if (status === "published") {
        material.publishedAt = new Date();
        material.publishedBy = userId;
      }

      await course.save();
      return res.json({ ok: true, status: material.status });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// (moved) /api/users/all is defined earlier to avoid Express route collision with /api/users/:id

// --- ADMIN: user management endpoints ---
// Update user fields (nombre, apellido, perfil, rut)
app.patch("/api/admin/users/:id", authenticate, express.json(), async (req, res) => {
  try {
    if (req.user.perfil !== "Administrador") return res.status(403).json({ message: "No autorizado" });
    const userId = req.params.id;
    const allowed = ["nombre", "apellido", "perfil", "rut", "active", "correo"];
    const updates = {};
    for (const k of allowed) {
      if (req.body[k] !== undefined) updates[k] = req.body[k];
    }
    if (Object.keys(updates).length === 0) return res.status(400).json({ message: "No hay campos para actualizar" });
    const user = await User.findByIdAndUpdate(userId, { $set: updates }, { new: true }).select("-password");
    if (!user) return res.status(404).json({ message: "Usuario no encontrado" });
    // audit
    try { await Audit.create({ type: 'user.update', entityType: 'User', entityId: String(user._id), user: req.user.id, data: { updates } }); } catch (e) {}
    return res.json({ ok: true, user });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Create a new user (admin only)
app.post('/api/admin/users', authenticate, express.json(), async (req, res) => {
  try {
    if (req.user.perfil !== 'Administrador') return res.status(403).json({ message: 'No autorizado' });
    const { nombre, apellido, rut, correo, perfil, password } = req.body;
    if (!nombre || !apellido || !rut || !correo || !password) return res.status(400).json({ message: 'Faltan datos requeridos' });
    // basic validations
    if (!validateRut(rut)) return res.status(400).json({ message: 'RUT inválido' });
    if (!validatePassword(password)) return res.status(400).json({ message: 'Contraseña inválida (mínimo 8 caracteres con números y letras)' });
    const existing = await User.findOne({ correo });
    if (existing) return res.status(409).json({ message: 'Correo ya registrado' });
    const hashed = await bcrypt.hash(password, 10);
    const user = new User({ nombre, apellido, rut, correo, perfil: perfil || 'Estudiante', password: hashed });
    await user.save();
    const out = await User.findById(user._id).select('-password');
    try { await Audit.create({ type: 'user.create', entityType: 'User', entityId: String(user._id), user: req.user.id, data: { correo, perfil } }); } catch (e) {}
    return res.status(201).json({ ok: true, user: out });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Error interno' });
  }
});

// Delete a user (irreversible) - admins only
app.delete("/api/admin/users/:id", authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== "Administrador") return res.status(403).json({ message: "No autorizado" });
    const userId = req.params.id;
    const user = await User.findByIdAndDelete(userId);
    if (!user) return res.status(404).json({ message: "Usuario no encontrado" });
    return res.json({ ok: true, message: "Usuario eliminado" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Admin: get evaluations and feedbacks across sections (limited)
app.get("/api/admin/evaluations", authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== "Administrador") return res.status(403).json({ message: "No autorizado" });
    const sections = await Section.find({})
      .limit(200)
      .populate("course", "title")
      .populate("gradebook.student", "nombre apellido correo rut");

    // Map minimal structure for frontend
    const data = sections.map((s) => ({
      sectionId: s._id,
      courseId: s.course?._id || null,
      courseTitle: s.course?._doc?.title || (s.course && s.course.title) || "",
      code: s.code,
      title: s.title,
      gradebook: (s.gradebook || []).map((g) => ({
        student: g.student && { _id: g.student._id, nombre: g.student.nombre, apellido: g.student.apellido, correo: g.student.correo, rut: g.student.rut },
        evaluations: g.evaluations || [],
      })),
    }));
    return res.json({ total: data.length, sections: data });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// --- ADMIN: settings endpoints ---
// GET /api/admin/settings
app.get('/api/admin/settings', authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== 'Administrador') return res.status(403).json({ message: 'No autorizado' });
    let s = await Setting.findOne({ key: 'global' }).lean();
    if (!s) return res.json({ settings: {} });
    return res.json({ settings: s.value || {} });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Error interno' });
  }
});

// PATCH /api/admin/settings  Body: { settings: { ... } }
app.patch('/api/admin/settings', authenticate, express.json(), async (req, res) => {
  try {
    if (req.user.perfil !== 'Administrador') return res.status(403).json({ message: 'No autorizado' });
    const newSettings = req.body && req.body.settings ? req.body.settings : null;
    if (!newSettings) return res.status(400).json({ message: 'settings requerido en body' });
    const upd = await Setting.findOneAndUpdate({ key: 'global' }, { $set: { value: newSettings } }, { upsert: true, new: true });
    try { await Audit.create({ type: 'settings.update', entityType: 'Settings', entityId: String(upd._id), user: req.user.id, data: { settings: newSettings } }); } catch (e) {}
    return res.json({ ok: true, settings: upd.value });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Error interno' });
  }
});

// --- ADMIN: metrics endpoint ---
app.get('/api/admin/metrics', authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== 'Administrador') return res.status(403).json({ message: 'No autorizado' });
    const usersCount = await User.countDocuments();
    // sum materials across courses
    const courses = await Course.find().select('materials').lean();
    let evaluationsCount = 0;
    for (const c of courses) {
      if (Array.isArray(c.materials)) evaluationsCount += c.materials.length;
    }
    // errors and logins not tracked; return null or 0
    const errorsLast24h = 0;
    const loginsToday = 0;
    return res.json({ usersCount, evaluationsCount, errorsLast24h, loginsToday });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Error interno' });
  }
});

// --- ADMIN: history / audit endpoints ---
// GET /api/admin/history  -> list recent audits
app.get('/api/admin/history', authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== 'Administrador') return res.status(403).json({ message: 'No autorizado' });
    const list = await Audit.find().sort({ createdAt: -1 }).limit(500).populate('user', 'nombre apellido correo').lean();
    return res.json({ total: list.length, history: list });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Error interno' });
  }
});

// GET /api/admin/history/:id
app.get('/api/admin/history/:id', authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== 'Administrador') return res.status(403).json({ message: 'No autorizado' });
    const id = req.params.id;
    const item = await Audit.findById(id).populate('user', 'nombre apellido correo').lean();
    if (!item) return res.status(404).json({ message: 'Historia no encontrada' });
    return res.json({ history: item });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Error interno' });
  }
});

// Add student to course
// POST /api/courses/:id/students
// Body: { studentId: string }
app.post(
  "/api/courses/:id/students",
  authenticate,
  express.json(),
  async (req, res) => {
    try {
      const courseId = req.params.id;
      const { studentId } = req.body;

      if (!studentId) {
        return res.status(400).json({ message: "studentId es requerido" });
      }

      const course = await Course.findById(courseId);
      if (!course) {
        return res.status(404).json({ message: "Curso no encontrado" });
      }

      // Only teacher of course or admin can add students
      const userId = req.user && req.user.id;
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher && req.user.perfil !== "Administrador") {
        return res.status(403).json({ message: "No autorizado" });
      }

      // Verify student exists and is a student
      const student = await User.findById(studentId);
      if (!student) {
        return res.status(404).json({ message: "Estudiante no encontrado" });
      }
      if (student.perfil !== "Estudiante") {
        return res
          .status(400)
          .json({ message: "El usuario no es un estudiante" });
      }

      // Check if student is already in the course
      const alreadyEnrolled = (course.students || []).some(
        (s) => String(s) === String(studentId)
      );
      if (alreadyEnrolled) {
        return res
          .status(400)
          .json({ message: "El estudiante ya está inscrito en este curso" });
      }

      // Add student to course
      course.students.push(studentId);
      await course.save();

      // Populate and return updated student list
      const updatedCourse = await Course.findById(courseId).populate(
        "students",
        "nombre apellido correo rut"
      );

      return res.json({
        ok: true,
        message: "Estudiante agregado exitosamente",
        students: updatedCourse.students,
      });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// Remove student from course
// DELETE /api/courses/:id/students/:studentId
app.delete(
  "/api/courses/:id/students/:studentId",
  authenticate,
  async (req, res) => {
    try {
      const courseId = req.params.id;
      const studentId = req.params.studentId;

      const course = await Course.findById(courseId);
      if (!course) {
        return res.status(404).json({ message: "Curso no encontrado" });
      }

      // Only teacher of course or admin can remove students
      const userId = req.user && req.user.id;
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher && req.user.perfil !== "Administrador") {
        return res.status(403).json({ message: "No autorizado" });
      }

      // Check if student is in the course
      const studentIndex = (course.students || []).findIndex(
        (s) => String(s) === String(studentId)
      );
      if (studentIndex === -1) {
        return res
          .status(404)
          .json({ message: "El estudiante no está inscrito en este curso" });
      }

      // Remove student from course
      course.students.splice(studentIndex, 1);
      await course.save();

      // Populate and return updated student list
      const updatedCourse = await Course.findById(courseId).populate(
        "students",
        "nombre apellido correo rut"
      );

      return res.json({
        ok: true,
        message: "Estudiante removido exitosamente",
        students: updatedCourse.students,
      });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Server listening on ${PORT}`));
