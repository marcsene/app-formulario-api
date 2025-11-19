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
const AIFeedbackReport = require("./models/AIFeedbackReport");
const Setting = require("./models/Setting");
const Audit = require("./models/Audit");
const multer = require("multer");
const fs = require("fs");
const XLSX = require("xlsx");
const geminiQueue = require("./gemini-queue");

const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" })); // Aumentado para soportar objetos grandes (originalAIResult, teacherOverride)
app.use("/api/export", require("./routes/exportRoutes"));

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

// Sort arrays of users by apellido, then nombre (case-insensitive)
function sortPeopleAlpha(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.slice().sort((a, b) => {
    const aLast = (a.apellido || "").toLowerCase();
    const bLast = (b.apellido || "").toLowerCase();
    if (aLast < bLast) return -1;
    if (aLast > bLast) return 1;
    const aFirst = (a.nombre || "").toLowerCase();
    const bFirst = (b.nombre || "").toLowerCase();
    if (aFirst < bFirst) return -1;
    if (aFirst > bFirst) return 1;
    return 0;
  });
}

// Generate institutional email: first name segment (2-4 chars) + '.' + paternal surname.
// Chooses the shortest (2, then 3, then 4) segment that is unused in DB and provided preview set.
// Falls back to 4 chars + numeric suffix if all taken.
async function generateInstitutionalEmail(
  nombres,
  apellidoPaterno,
  usedPreviewSet
) {
  try {
    const norm = (s) =>
      String(s || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z]/g, "");
    const firstToken =
      String(nombres || "")
        .trim()
        .split(/\s+/)[0] || "est";
    const paternalToken =
      String(apellidoPaterno || "")
        .trim()
        .split(/\s+/)[0] || "estudiante";
    const first = norm(firstToken) || "est";
    const paternal = norm(paternalToken) || "estudiante";
    const attempts = [2, 3, 4];
    for (const len of attempts) {
      if (first.length < len) continue; // skip if name shorter than len
      const local = first.slice(0, len);
      const candidate = `${local}.${paternal}@duocuc.cl`;
      if (usedPreviewSet && usedPreviewSet.has(candidate)) continue;
      const exists = await User.findOne({ correo: candidate }).lean();
      if (!exists) {
        if (usedPreviewSet) usedPreviewSet.add(candidate);
        return candidate;
      }
    }
    // Fallback: take up to 4 chars (or pad) and append numeric suffix until unique
    let base = first.slice(0, 4);
    if (base.length < 2) base = (first + "xx").slice(0, 2);
    let suffix = 1;
    while (suffix < 200) {
      // reasonable cap
      const candidate = `${base}.${paternal}.${suffix}@duocuc.cl`;
      if (usedPreviewSet && usedPreviewSet.has(candidate)) {
        suffix++;
        continue;
      }
      const exists = await User.findOne({ correo: candidate }).lean();
      if (!exists) {
        if (usedPreviewSet) usedPreviewSet.add(candidate);
        return candidate;
      }
      suffix++;
    }
    const lastResort = `${base}.${paternal}.${Date.now()}@duocuc.cl`;
    if (usedPreviewSet) usedPreviewSet.add(lastResort);
    return lastResort;
  } catch (e) {
    // On error, return a basic pattern
    return `est.${Date.now()}@duocuc.cl`;
  }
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
      .sort({ apellido: 1, nombre: 1 })
      .limit(50);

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
    const normalized = courses.map((c) => {
      const clone = c.toObject();
      clone.students = sortPeopleAlpha(clone.students);
      if (Array.isArray(clone.sections)) {
        clone.sections = clone.sections.map((s) => ({
          ...s,
          students: sortPeopleAlpha(s.students),
        }));
      }
      return clone;
    });
    return res.json(normalized);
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

// Suggest previous evaluation names for a course (based on materials' evaluationName or unit)
// GET /api/courses/:id/evaluations/suggest?q=<query>
app.get(
  "/api/courses/:id/evaluations/suggest",
  authenticate,
  async (req, res) => {
    try {
      const course = await Course.findById(req.params.id);
      if (!course) return res.status(404).json([]);

      // Only teachers of the course or admins can query suggestions
      const userId = req.user && req.user.id;
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher && req.user.perfil !== "Administrador")
        return res.status(403).json([]);

      const q = String(req.query.q || "")
        .trim()
        .toLowerCase();
      const minLen = 2;

      const map = new Map(); // name -> {count, last}
      const mats = Array.isArray(course.materials) ? course.materials : [];
      for (const m of mats) {
        const raw = (m.evaluationName || m.unit || "").trim();
        if (!raw) continue;
        const name = raw.replace(/\s+/g, " ");
        const key = name.toLowerCase();
        const created = m.publishedAt || m.createdAt || new Date(0);
        if (!map.has(key))
          map.set(key, { name, count: 0, last: new Date(created).getTime() });
        const obj = map.get(key);
        obj.count += 1;
        obj.last = Math.max(obj.last, new Date(created).getTime());
      }

      let entries = Array.from(map.values());
      if (q && q.length >= 1) {
        entries = entries.filter((e) => e.name.toLowerCase().includes(q));
      }
      // Sort by frequency desc, then recency desc, then alphabetical
      entries.sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        if (b.last !== a.last) return b.last - a.last;
        return a.name.localeCompare(b.name);
      });
      // If no query, return most recent first by default
      if (!q)
        entries.sort((a, b) => b.last - a.last || a.name.localeCompare(b.name));

      const limit = 10;
      const out = entries.slice(0, limit).map((e) => e.name);
      return res.json(out);
    } catch (err) {
      console.error("eval name suggest error", err);
      return res.status(500).json([]);
    }
  }
);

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

// Excel-only uploader (for student imports)
function excelFileFilter(req, file, cb) {
  const allowed = [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", // .xlsx
    "application/vnd.ms-excel", // .xls
  ];
  if (allowed.includes(file.mimetype)) cb(null, true);
  else cb(new Error("Tipo de archivo no permitido. Solo .xlsx o .xls"), false);
}

const uploadExcel = multer({
  storage,
  fileFilter: excelFileFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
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
      const evaluationName = String(req.body.evaluationName || "").trim();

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
      // Optional: section code to attach this material to a specific section of the course
      const rawSection = String(req.body.sectionCode || "").trim();
      let sectionCode = null;
      if (rawSection) {
        // Validate format and membership in course.sections
        if (!/^\d{3}-[DV]$/.test(rawSection)) {
          return res.status(400).json({
            message:
              "Código de sección inválido. Formato esperado: 001-D o 001-V",
          });
        }
        const exists = (course.sections || []).some(
          (s) => s.code === rawSection
        );
        if (!exists) {
          return res
            .status(404)
            .json({ message: "Sección no encontrada en este curso" });
        }
        sectionCode = rawSection;
      }
      // Try rubric reuse when no rubric file is provided but evaluationName exists
      let rubricPath = rubFile ? path.basename(rubFile.path) : null;
      let rubricReusedFrom = undefined;
      if (!rubricPath && evaluationName) {
        const matsWithIndex = Array.isArray(course.materials)
          ? course.materials.map((m, i) => ({ m, i }))
          : [];
        const matches = matsWithIndex
          .filter(
            ({ m }) =>
              String(m.evaluationName || "")
                .trim()
                .toLowerCase() === evaluationName.toLowerCase().trim()
          )
          .filter(({ m }) =>
            sectionCode ? m.sectionCode === sectionCode : true
          )
          .filter(({ m }) => !!m.rubric);
        if (matches.length > 0) {
          // pick most recent by createdAt
          matches.sort(
            (a, b) =>
              new Date(b.m.createdAt || 0).getTime() -
              new Date(a.m.createdAt || 0).getTime()
          );
          rubricPath = matches[0].m.rubric;
          rubricReusedFrom = matches[0].i;
        }
      }

      const material = {
        unit: unit || "General",
        evaluationName: evaluationName || null,
        evaluation: evalFile ? path.basename(evalFile.path) : null,
        rubric: rubricPath,
        rubricReusedFrom,
        sectionCode: sectionCode || null,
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
    const course = await Course.findById(req.params.id).populate([
      { path: "materials.uploadedBy", select: "nombre apellido correo" },
      {
        path: "materials.publishedToStudents",
        select: "nombre apellido correo",
      },
    ]);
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

    // Build array preserving original index to reference materials accurately in other endpoints
    let matsWithIndex = Array.isArray(course.materials)
      ? course.materials.map((m, i) => ({ m, i }))
      : [];
    // Optional filter by section via query ?section=001-D
    const qSection = String(req.query.section || "").trim();
    if (qSection) {
      matsWithIndex = matsWithIndex.filter(
        ({ m }) => String(m.sectionCode || "") === qSection
      );
    }
    if (reqUser && reqUser.perfil === "Docente") {
      const uid = String(reqUser.id);
      matsWithIndex = matsWithIndex.filter(({ m }) => {
        const uploaderId = m.uploadedBy
          ? String(m.uploadedBy._id || m.uploadedBy)
          : null;
        const aiBy = m.aiResult && m.aiResult.by ? String(m.aiResult.by) : null;
        return uploaderId === uid || aiBy === uid;
      });
    }

    const items = matsWithIndex.map(({ m, i }) => ({
      index: i, // original index in course.materials
      unit: m.unit,
      evaluationName: m.evaluationName || null,
      evaluationUrl: m.evaluation ? host + "/uploads/" + m.evaluation : null,
      rubricUrl: m.rubric ? host + "/uploads/" + m.rubric : null,
      rubricReusedFrom:
        m.rubricReusedFrom !== undefined ? m.rubricReusedFrom : null,
      sectionCode: m.sectionCode || null,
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

    const out = course.toObject();
    out.students = sortPeopleAlpha(out.students);
    if (Array.isArray(out.sections)) {
      out.sections = out.sections.map((s) => ({
        ...s,
        students: sortPeopleAlpha(s.students),
      }));
    }
    return res.status(201).json(out);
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

      const out = course.toObject();
      out.students = sortPeopleAlpha(out.students);
      if (Array.isArray(out.sections)) {
        out.sections = out.sections.map((s) => ({
          ...s,
          students: sortPeopleAlpha(s.students),
        }));
      }
      return res.json(out);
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
      const out = course.toObject();
      out.students = sortPeopleAlpha(out.students);
      if (Array.isArray(out.sections)) {
        out.sections = out.sections.map((s) => ({
          ...s,
          students: sortPeopleAlpha(s.students),
        }));
      }
      return res.json(out);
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
      const out = course.toObject();
      out.students = sortPeopleAlpha(out.students);
      if (Array.isArray(out.sections)) {
        out.sections = out.sections.map((s) => ({
          ...s,
          students: sortPeopleAlpha(s.students),
        }));
      }
      return res.json(out);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// Bulk remove students from a section
// POST /api/courses/:id/sections/:sectionCode/students/bulk-remove
// Body: { studentIds: string[] }
app.post(
  "/api/courses/:id/sections/:sectionCode/students/bulk-remove",
  authenticate,
  express.json(),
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
          message: "Solo los docentes del curso pueden remover estudiantes",
        });
      }

      const section = (course.sections || []).find(
        (s) => s.code === req.params.sectionCode
      );
      if (!section) {
        return res.status(404).json({ message: "Sección no encontrada" });
      }

      const ids = Array.isArray(req.body.studentIds)
        ? req.body.studentIds.map((x) => String(x))
        : [];
      if (ids.length === 0) {
        return res.status(400).json({ message: "Lista studentIds vacía" });
      }

      let removed = 0;
      const errors = [];
      // Filter section students excluding those listed
      const original = Array.isArray(section.students)
        ? section.students.map((sid) => String(sid))
        : [];
      const toRemoveSet = new Set(ids);
      const keep = [];
      for (const sid of original) {
        if (toRemoveSet.has(sid)) {
          removed++;
        } else {
          keep.push(sid);
        }
      }
      section.students = keep;

      // For each removed student, if not in other sections remove from course.students
      for (const sid of ids) {
        const stillInSection = keep.includes(sid);
        if (stillInSection) continue; // wasn't removed (maybe not present)
        const inOther = (course.sections || []).some(
          (s) =>
            s.code !== req.params.sectionCode &&
            (s.students || []).some((x) => String(x) === String(sid))
        );
        if (!inOther) {
          if (Array.isArray(course.students)) {
            const idx = course.students.findIndex(
              (x) => String(x) === String(sid)
            );
            if (idx !== -1) course.students.splice(idx, 1);
          }
        }
      }

      await course.save();
      await course.populate("teachers", "nombre apellido correo");
      await course.populate("students", "nombre apellido correo rut");
      await course.populate("sections.students", "nombre apellido correo rut");

      const out = course.toObject();
      out.students = sortPeopleAlpha(out.students);
      if (Array.isArray(out.sections)) {
        out.sections = out.sections.map((s) => ({
          ...s,
          students: sortPeopleAlpha(s.students),
        }));
      }
      return res.json({ ok: true, removed, errors, course: out });
    } catch (err) {
      console.error("bulk-remove error", err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// Import students via Excel and return a preview (no DB changes)
// POST /api/courses/:id/sections/:sectionCode/upload-students
// Form-Data: file: <.xlsx|.xls>
app.post(
  "/api/courses/:id/sections/:sectionCode/upload-students",
  authenticate,
  uploadExcel.single("file"),
  async (req, res) => {
    let tmpPath = null;
    try {
      const course = await Course.findById(req.params.id);
      if (!course)
        return res.status(404).json({ message: "Curso no encontrado" });

      // Only teachers of the course can import
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(req.user.id)
      );
      if (!isTeacher) {
        return res
          .status(403)
          .json({ message: "Solo docentes del curso pueden importar" });
      }

      const sectionCode = req.params.sectionCode;
      const section = (course.sections || []).find(
        (s) => s.code === sectionCode
      );
      if (!section)
        return res.status(404).json({ message: "Sección no encontrada" });

      const f = req.file;
      if (!f)
        return res
          .status(400)
          .json({ message: "Archivo requerido (.xlsx o .xls)" });
      tmpPath = f.path;

      const wb = XLSX.readFile(tmpPath);
      const sheetName = wb.SheetNames[0];
      const ws = wb.Sheets[sheetName];
      // Read as arrays; detect headers robustamente y luego tomamos columnas 2-5 por defecto
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });

      // Helpers for RUT handling (body without dv)
      function computeRutDv(body) {
        const s = String(body || "").replace(/\D/g, "");
        let sum = 0;
        let multiplier = 2;
        for (let i = s.length - 1; i >= 0; i--) {
          sum += parseInt(s[i], 10) * multiplier;
          multiplier = multiplier === 7 ? 2 : multiplier + 1;
        }
        const expected = 11 - (sum % 11);
        return expected === 11 ? "0" : expected === 10 ? "K" : String(expected);
      }
      function makeRut(rawDigitsMaybe) {
        const digits = String(rawDigitsMaybe || "").replace(/\D/g, "");
        if (!digits) return "";
        // If already includes DV (length >= 8 with trailing dv?), keep; else compute
        // Here the source lacks DV, so compute it from digits
        const dv = computeRutDv(digits);
        return (digits + dv).toUpperCase(); // stored without hyphen
      }
      function formatRutPretty(rut) {
        const s = String(rut || "").replace(/[^0-9K]/gi, "");
        if (s.length < 2) return s;
        return `${s.slice(0, -1)}-${s.slice(-1)}`;
      }

      // Detect header row and column indexes by names; fallback to fixed 2-5
      function findHeaderRowAndIndexes() {
        let headerIndex = 0;
        let idxRut = 1,
          idxApPat = 2,
          idxApMat = 3,
          idxNombres = 4; // defaults (2-5)
        for (let r = 0; r < Math.min(rows.length, 10); r++) {
          const vals = (rows[r] || []).map((v) =>
            String(v || "").toLowerCase()
          );
          const joined = vals.join(" ");
          if (joined.includes("rut") && joined.includes("nomb")) {
            headerIndex = r;
            // search indexes by best-effort keywords
            for (let c = 0; c < (rows[r] || []).length; c++) {
              const v = String(rows[r][c] || "").toLowerCase();
              if (v.includes("rut")) idxRut = c;
              else if (v.includes("apellido pater")) idxApPat = c;
              else if (v.includes("apellido mater")) idxApMat = c;
              else if (v.includes("nombre")) idxNombres = c;
            }
            break;
          }
        }
        return { headerIndex, idxRut, idxApPat, idxApMat, idxNombres };
      }

      const { headerIndex, idxRut, idxApPat, idxApMat, idxNombres } =
        findHeaderRowAndIndexes();

      const seenRuts = new Set();
      const usedGeneratedEmails = new Set();
      const items = [];
      for (let i = headerIndex + 1; i < rows.length; i++) {
        const row = rows[i];
        if (!Array.isArray(row)) continue;
        const rawRutCell = row[idxRut];
        const apPaterno = String(row[idxApPat] || "").trim();
        const apMaterno = String(row[idxApMat] || "").trim();
        const nombres = String(row[idxNombres] || "").trim();

        if (!rawRutCell && !nombres) continue; // skip empty rows

        // optional correo (try immediate next column after nombres)
        let rawCorreo = "";
        const possibleCorreo = row[idxNombres + 1];
        if (possibleCorreo && String(possibleCorreo).includes("@"))
          rawCorreo = String(possibleCorreo).trim();

        // Normalize RUT from body or full
        const only = String(rawRutCell || "")
          .replace(/[^0-9kK]/g, "")
          .toUpperCase();
        let rut = "";
        if (!only) {
          // empty or invalid
          items.push({
            index: i + 1,
            rutOriginal: String(rawRutCell || ""),
            rut: "",
            nombre: nombres,
            apellido: `${apPaterno} ${apMaterno}`.trim(),
            correo: rawCorreo,
            status: "error_format",
            reason: "RUT vacío",
          });
          continue;
        } else if (/^[0-9]{1,8}$/i.test(only)) {
          rut = (only + computeRutDv(only)).toUpperCase();
        } else if (/^[0-9]{1,8}[0-9K]$/i.test(only)) {
          rut = only.toUpperCase();
        } else {
          // malformed
          rut = only.toUpperCase();
        }

        const nombre = nombres;
        const apellido = `${apPaterno} ${apMaterno}`.trim();
        const correo = String(rawCorreo || "").trim();

        if (!nombre || !apellido) {
          items.push({
            index: i + 1,
            rutOriginal: String(rawRutCell || ""),
            rut,
            nombre,
            apellido,
            correo,
            status: "error_format",
            reason: "Nombre/Apellidos requeridos",
          });
          continue;
        }
        if (!validateRut(rut)) {
          items.push({
            index: i + 1,
            rutOriginal: String(rawRutCell || ""),
            rut,
            nombre,
            apellido,
            correo,
            status: "error_format",
            reason: "RUT inválido",
          });
          continue;
        }
        if (seenRuts.has(rut)) {
          items.push({
            index: i + 1,
            rutOriginal: String(rawRutCell || ""),
            rut,
            nombre,
            apellido,
            correo,
            status: "error_format",
            reason: "RUT duplicado en archivo",
          });
          continue;
        }
        seenRuts.add(rut);

        // Find existing user by rut (several forms)
        const hyphen = `${rut.slice(0, -1)}-${rut.slice(-1)}`;
        let existing = await User.findOne({
          rut: { $in: [rut, hyphen] },
        }).lean();
        if (!existing)
          existing = await User.findOne({
            rut: new RegExp(`^${rut.slice(0, -1)}[-.]?${rut.slice(-1)}$`, "i"),
          }).lean();

        if (existing) {
          // Check enrollment conflicts in this course
          const inThisSection = (section.students || []).some(
            (sid) => String(sid) === String(existing._id)
          );
          const inOtherSection = (course.sections || []).some(
            (s) =>
              s.code !== sectionCode &&
              (s.students || []).some(
                (sid) => String(sid) === String(existing._id)
              )
          );
          const reason = inThisSection
            ? "Ya está en esta sección"
            : inOtherSection
            ? "Ya está en otra sección del curso"
            : "Usuario existente";
          items.push({
            index: i + 1,
            rutOriginal: String(rawRutCell || ""),
            rut,
            nombre: existing.nombre || nombre,
            apellido: existing.apellido || apellido,
            correo: existing.correo || correo,
            status: "existing_user",
            reason,
            studentId: String(existing._id),
          });
        } else {
          // Generate institutional email if missing; ensure uniqueness in preview
          let useCorreo = correo;
          if (!useCorreo) {
            useCorreo = await generateInstitutionalEmail(
              nombre,
              apPaterno,
              usedGeneratedEmails
            );
          } else {
            // Normalize and ensure uniqueness within preview & DB
            const baseProvided = useCorreo.trim();
            let attempt = baseProvided;
            let suffix = 1;
            while (
              usedGeneratedEmails.has(attempt) ||
              (await User.findOne({ correo: attempt }).lean())
            ) {
              const [local, domain] = baseProvided.split("@");
              const dom = domain || "duocuc.cl";
              attempt = `${local}.${suffix}@${dom}`;
              suffix++;
            }
            useCorreo = attempt;
            usedGeneratedEmails.add(useCorreo);
          }
          items.push({
            index: i + 1,
            rutOriginal: String(rawRutCell || ""),
            rut,
            nombre,
            apellido,
            correo: useCorreo,
            status: "new_user",
          });
        }
      }

      const counts = items.reduce(
        (acc, it) => {
          acc[it.status] = (acc[it.status] || 0) + 1;
          return acc;
        },
        { new_user: 0, existing_user: 0, error_format: 0 }
      );

      return res.json({
        preview: {
          counts,
          items,
          sectionCode,
        },
      });
    } catch (err) {
      console.error("upload-students error", err);
      return res.status(500).json({ message: err.message || "Error interno" });
    } finally {
      try {
        if (tmpPath && fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {}
    }
  }
);

// Confirm students import: create accounts (new_user) and/or enroll (existing_user)
// POST /api/courses/:id/sections/:sectionCode/confirm-students
// Body: { items: PreviewItem[] }
app.post(
  "/api/courses/:id/sections/:sectionCode/confirm-students",
  authenticate,
  express.json(),
  async (req, res) => {
    try {
      const course = await Course.findById(req.params.id);
      if (!course)
        return res.status(404).json({ message: "Curso no encontrado" });

      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(req.user.id)
      );
      if (!isTeacher) {
        return res
          .status(403)
          .json({ message: "Solo docentes del curso pueden confirmar" });
      }

      const sectionCode = req.params.sectionCode;
      const section = (course.sections || []).find(
        (s) => s.code === sectionCode
      );
      if (!section)
        return res.status(404).json({ message: "Sección no encontrada" });

      const items = Array.isArray(req.body.items) ? req.body.items : [];
      if (items.length === 0)
        return res.status(400).json({ message: "Lista de estudiantes vacía" });

      function normalizeRut(raw) {
        return String(raw || "")
          .replace(/[^0-9kK]/g, "")
          .toUpperCase();
      }

      let created = 0;
      let enrolled = 0;
      const errors = [];

      for (const it of items) {
        const rut = normalizeRut(it.rut || it.rutOriginal);
        if (!rut || !validateRut(rut)) {
          errors.push({
            rut: it.rut || it.rutOriginal,
            reason: "RUT inválido",
          });
          continue;
        }

        let user = null;
        if (it.status === "existing_user" && it.studentId) {
          user = await User.findById(it.studentId);
          if (!user) {
            // fallback by rut
            user = await User.findOne({ rut });
          }
        } else if (it.status === "new_user") {
          // Check again if exists by rut (race safety)
          user = await User.findOne({ rut });
          if (!user) {
            const nombre = String(it.nombre || "").trim();
            const apellido = String(it.apellido || "").trim();
            let correo = String(it.correo || "").trim();
            if (!correo) {
              // Generate from institucional pattern (first name + paternal surname)
              const apPaterno = apellido.split(/\s+/)[0] || apellido;
              correo = await generateInstitutionalEmail(
                nombre,
                apPaterno,
                null
              );
            }
            // Ensure uniqueness in DB even if provided or generated
            let finalCorreo = correo;
            let suffix = 1;
            while (await User.findOne({ correo: finalCorreo })) {
              const [local, domain] = correo.split("@");
              const dom = domain || "duocuc.cl";
              finalCorreo = `${local}.${suffix}@${dom}`;
              suffix++;
            }

            const hashed = await bcrypt.hash(rut, 10);
            user = new User({
              nombre: nombre || "Estudiante",
              apellido: apellido || "",
              rut,
              correo: finalCorreo,
              perfil: "Estudiante",
              password: hashed,
            });
            await user.save();
            created++;
          }
        } else {
          // Skip unknown status
          continue;
        }

        if (!user) continue;

        // Enrollment: ensure not already in other section of same course
        const inOther = (course.sections || []).some(
          (s) =>
            s.code !== sectionCode &&
            (s.students || []).some((sid) => String(sid) === String(user._id))
        );
        if (inOther) {
          errors.push({
            rut,
            correo: user.correo,
            reason: "Ya inscrito en otra sección del curso",
          });
          continue;
        }

        // If already in this section, skip
        const alreadyHere = (section.students || []).some(
          (sid) => String(sid) === String(user._id)
        );
        if (alreadyHere) continue;

        // Add to section and course
        if (!section.students) section.students = [];
        section.students.push(user._id);
        if (!course.students) course.students = [];
        if (!course.students.some((sid) => String(sid) === String(user._id))) {
          course.students.push(user._id);
        }
        enrolled++;
      }

      await course.save();
      await course.populate("teachers", "nombre apellido correo");
      await course.populate("students", "nombre apellido correo rut");
      await course.populate("sections.students", "nombre apellido correo rut");

      const out = course.toObject();
      out.students = sortPeopleAlpha(out.students);
      if (Array.isArray(out.sections)) {
        out.sections = out.sections.map((s) => ({
          ...s,
          students: sortPeopleAlpha(s.students),
        }));
      }

      return res.json({ ok: true, created, enrolled, errors, course: out });
    } catch (err) {
      console.error("confirm-students error", err);
      return res.status(500).json({ message: err.message || "Error interno" });
    }
  }
);

// ===== FIN SECCIÓN MANAGEMENT =====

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
      .populate("students", "nombre apellido correo")
      .populate("sections.students", "nombre apellido correo");
    if (!course)
      return res.status(404).json({ message: "Curso no encontrado" });
    const out = course.toObject();
    out.students = sortPeopleAlpha(out.students);
    if (Array.isArray(out.sections)) {
      out.sections = out.sections.map((s) => ({
        ...s,
        students: sortPeopleAlpha(s.students),
      }));
    }
    return res.json(out);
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
      // Support rubric reuse: if this material has no rubric but references another
      let rubFile = material.rubric
        ? path.resolve(uploadsDir, material.rubric)
        : null;
      let reusedSource = null;
      if (!rubFile && material.rubricReusedFrom !== undefined) {
        const srcIdx = material.rubricReusedFrom;
        if (
          Array.isArray(course.materials) &&
          srcIdx >= 0 &&
          srcIdx < course.materials.length
        ) {
          reusedSource = course.materials[srcIdx];
          if (reusedSource && reusedSource.rubric) {
            rubFile = path.resolve(uploadsDir, reusedSource.rubric);
          }
        }
      }

      // Extract images from DOCX files
      async function extractImagesFromDocx(filePath) {
        if (!filePath || !fs.existsSync(filePath)) return [];
        try {
          const JSZip = require("jszip");
          const data = fs.readFileSync(filePath);
          const zip = await JSZip.loadAsync(data);
          const images = [];

          // DOCX images are in word/media/ folder
          const files = Object.keys(zip.files).filter((name) =>
            name.startsWith("word/media/")
          );
          for (const fileName of files) {
            const file = zip.files[fileName];
            if (!file.dir) {
              const content = await file.async("nodebuffer");
              const ext = fileName.split(".").pop().toLowerCase();
              let mimeType = "image/png";
              if (ext === "jpg" || ext === "jpeg") mimeType = "image/jpeg";
              else if (ext === "gif") mimeType = "image/gif";
              else if (ext === "bmp") mimeType = "image/bmp";
              else if (ext === "png") mimeType = "image/png";

              images.push({
                fileName: fileName.split("/").pop(),
                mimeType,
                data: content.toString("base64"),
              });
            }
          }
          console.log(`[DOCX] Extracted ${images.length} images`);
          return images;
        } catch (e) {
          console.warn("DOCX image extraction failed:", e && (e.message || e));
          return [];
        }
      }

      // For PDFs, we note that there may be images but don't extract them individually
      // Gemini can analyze PDFs directly when needed
      async function extractImagesFromPdf(filePath) {
        // Simplified: PDFs are complex, we'll let Gemini handle them directly if needed
        // For now, just check if PDF has images by looking at file size
        try {
          const stats = fs.statSync(filePath);
          const sizeInKB = stats.size / 1024;
          // If PDF is larger than text-only would be, it likely has images
          if (sizeInKB > 100) {
            console.log(
              `[PDF] Large PDF detected (${Math.round(
                sizeInKB
              )}KB) - likely contains images`
            );
            // Return a placeholder to indicate images may be present
            return [{ note: "PDF may contain images", detected: true }];
          }
        } catch (e) {
          console.warn("PDF check failed:", e && (e.message || e));
        }
        return [];
      }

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

      // Extract images from evaluation document
      let evalImages = [];
      if (evalFile) {
        const ext = evalFile.split(".").pop().toLowerCase();
        if (ext === "pdf") {
          evalImages = await extractImagesFromPdf(evalFile);
        } else if (ext === "docx") {
          evalImages = await extractImagesFromDocx(evalFile);
        }
      }
      console.log(
        `[analyze] Extracted ${evalImages.length} images from evaluation`
      );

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
      // If rubric reused, prefer approved/parsed from source material
      const approvedRubric = (function () {
        if (
          material &&
          material.aiResult &&
          material.aiResult.rubricApproved &&
          (material.aiResult.rubricApproved.rubric ||
            material.aiResult.rubricApproved)
        )
          return (
            material.aiResult.rubricApproved.rubric ||
            material.aiResult.rubricApproved
          );
        if (
          !material.rubric &&
          material.rubricReusedFrom !== undefined &&
          reusedSource &&
          reusedSource.aiResult &&
          reusedSource.aiResult.rubricApproved
        ) {
          return (
            reusedSource.aiResult.rubricApproved.rubric ||
            reusedSource.aiResult.rubricApproved
          );
        }
        return null;
      })();
      const parsedRubric = (function () {
        if (
          material &&
          material.aiResult &&
          material.aiResult.rubricParsed &&
          material.aiResult.rubricParsed.parsed
        )
          return material.aiResult.rubricParsed.parsed;
        if (
          !material.rubric &&
          material.rubricReusedFrom !== undefined &&
          reusedSource &&
          reusedSource.aiResult &&
          reusedSource.aiResult.rubricParsed &&
          reusedSource.aiResult.rubricParsed.parsed
        )
          return reusedSource.aiResult.rubricParsed.parsed;
        return null;
      })();

      const promptText =
        `Actuarás como mi asistente evaluador experto. Tu rol es ser extremadamente estricto, objetivo y analítico. Tu único objetivo es analizar los materiales de un estudiante y evaluarlos rigurosamente contra los criterios de la rúbrica.\n\n` +
        `${
          evalImages.length > 0 && evalImages[0].data
            ? `IMPORTANTE: Este documento contiene ${evalImages.length} imagen(es) (gráficos, diagramas, tablas, capturas de pantalla, etc.). Debes analizar estas imágenes junto con el texto. Evalúa si el estudiante interpreta correctamente los gráficos, si los explica adecuadamente, y si las conclusiones que saca son coherentes con lo que muestran las imágenes. Si la rúbrica exige análisis de datos visuales o gráficos, verifica que el estudiante demuestre comprensión de lo mostrado en las imágenes.\n\n`
            : evalImages.length > 0 && evalImages[0].detected
            ? `NOTA: El documento puede contener gráficos o imágenes. Evalúa si el estudiante hace referencia a elementos visuales y si sus interpretaciones son coherentes.\n\n`
            : ""
        }` +
        `INSTRUCCIONES DE CÁLCULO DE NOTA FINAL:\n` +
        `1. Para CADA criterio, asigna uno de estos valores DISCRETOS de la escala chilena:\n` +
        `   - 7.0 = Excelente (100%): Cumple completamente + análisis profundo + interpretación + contexto\n` +
        `   - 4.2 = Bien (60%): Realiza tarea técnica Y proporciona análisis/interpretación básica\n` +
        `   - 2.1 = Deficiente (30%): Ejecuta código/muestra resultados PERO sin análisis ni interpretación\n` +
        `   - 1.1 = No cumple (16%): Intento mínimo, errores graves, o comprensión incorrecta\n` +
        `   - 0.0 = No existe (0%): No realizado, sin evidencia, completamente omitido\n\n` +
        `2. IMPORTANTE: NO uses valores intermedios. Solo usa: 0.0, 1.1, 2.1, 4.2, o 7.0\n\n` +
        `3. En el campo 'evaluationAssessment' (0-100), convierte el valor de la escala chilena:\n` +
        `   - 7.0 → 100 puntos\n` +
        `   - 4.2 → 60 puntos\n` +
        `   - 2.1 → 30 puntos\n` +
        `   - 1.1 → 16 puntos\n` +
        `   - 0.0 → 0 puntos\n\n` +
        `4. Calcula 'scorePercent' como el PROMEDIO PONDERADO de los 'evaluationAssessment' usando weightPercent.\n\n` +
        `5. Convierte 'scorePercent' a 'finalScore' usando EXACTAMENTE esta fórmula:\n` +
        `   finalScore = 1.0 + (scorePercent / 100) * 6.0\n\n` +
        `6. Redondea 'finalScore' a 1 decimal (ej: 6.8, 5.4, 4.0)\n\n` +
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
        `1. IMPORTANTE: Para cada criterio, copia el nombre COMPLETO exactamente como aparece en la rúbrica (código y descripción).\n` +
        `   Ejemplo CORRECTO: "IL 1.1 - Business Understanding (Comprensión del Negocio)"\n` +
        `   Ejemplo INCORRECTO: "IL 1.1" o "Business Understanding"\n\n` +
        `2. METODOLOGÍA DE EVALUACIÓN ESTRICTA - Usa este proceso para CADA criterio:\n` +
        `   a) Identifica QUÉ hace el estudiante (lo que está presente)\n` +
        `   b) Identifica QUÉ NO hace el estudiante (omisiones críticas)\n` +
        `   c) Verifica si JUSTIFICA sus decisiones técnicas (el "por qué")\n` +
        `   d) Verifica si proporciona CONTEXTO relacionado al problema de negocio\n` +
        `   e) Asigna puntaje basándote en la presencia/ausencia de estos elementos\n\n` +
        `3. FORMATO DE COMENTARIO - Estructura tu feedback así:\n` +
        `   "[Acción realizada] PERO [omisión o deficiencia específica]"\n` +
        `   Ejemplos:\n` +
        `   - "Muestra correlaciones y las explica PERO no da contexto del caso"\n` +
        `   - "Trata los datos PERO no explica razón de eliminar registros"\n` +
        `   - "Realiza transformación PERO no justifica la elección del método"\n` +
        `   - "Calcula estadísticos PERO no interpreta su significado"\n\n` +
        `4. ESCALA DE PUNTUACIÓN ESTRICTA - Valores Discretos de Escala Chilena:\n` +
        `   Asigna EXACTAMENTE uno de estos 5 valores para cada criterio:\n\n` +
        `   🟢 7.0 (Excelente - 100%):\n` +
        `      - Cumple completamente el criterio\n` +
        `      - Demuestra análisis profundo y comprensión excepcional\n` +
        `      - Proporciona interpretación detallada y contexto\n` +
        `      - Supera las expectativas\n\n` +
        `   🔵 4.2 (Bien - 60%):\n` +
        `      - Realiza la tarea técnica correctamente\n` +
        `      - Proporciona análisis o interpretación básica\n` +
        `      - Demuestra comprensión adecuada del concepto\n` +
        `      - Cumple expectativas mínimas\n\n` +
        `   🟡 2.1 (Deficiente - 30%):\n` +
        `      - Ejecuta código o muestra resultados\n` +
        `      - PERO omite análisis, interpretación o justificación\n` +
        `      - Solo evidencia técnica sin comprensión demostrada\n` +
        `      - Presenta cuadros/gráficos sin explicarlos\n\n` +
        `   🟠 1.1 (No cumple - 16%):\n` +
        `      - Intento mínimo o superficial\n` +
        `      - Errores conceptuales graves\n` +
        `      - Comprensión incorrecta del concepto\n` +
        `      - Mal entiende o aplica mal la técnica\n\n` +
        `   🔴 0.0 (No existe - 0%):\n` +
        `      - No realizado\n` +
        `      - Sin evidencia de intento\n` +
        `      - Completamente omitido\n` +
        `      - Ausencia total de la tarea\n\n` +
        `   ⚠️ REGLA CRÍTICA: NO uses valores intermedios como 3.5, 5.0, 6.0, etc.\n` +
        `   Solo estos 5 valores: 0.0, 1.1, 2.1, 4.2, 7.0\n\n` +
        `5. DIFERENCIA CRÍTICA: "Hacer" vs "Comprender"\n` +
        `   ❌ NO ES SUFICIENTE ejecutar código correctamente\n` +
        `   ❌ NO ES SUFICIENTE mostrar un cuadro/gráfico\n` +
        `   ❌ NO ES SUFICIENTE presentar resultados numéricos\n` +
        `   ✅ SE REQUIERE: análisis + interpretación + comprensión demostrada\n\n` +
        `   Ejemplos de aplicación:\n` +
        `   - "Muestra cuadro de estadísticos pero NO analiza" → 30% (Deficiente)\n` +
        `   - "Presenta matriz de correlación sin interpretar valores" → 30% (Deficiente)\n` +
        `   - "Genera gráfico pero no explica qué significa" → 30% (Deficiente)\n` +
        `   - "Aplica técnica pero no justifica por qué la eligió" → 30-60% (según contexto)\n\n` +
        `6. REGLA DE ORO: Si no hay ANÁLISIS/INTERPRETACIÓN → máximo 30% (Deficiente)\n` +
        `   Incluso si el código es perfecto y los resultados son correctos.\n` +
        `   La evaluación académica mide COMPRENSIÓN, no solo ejecución técnica.\n\n` +
        `7. ASIGNACIÓN DE 0% (No existe) - Usa cuando:\n` +
        `   - El criterio no fue abordado en absoluto\n` +
        `   - No hay evidencia de que se intentó la tarea\n` +
        `   - La sección correspondiente está completamente ausente\n` +
        `   - Se menciona "no realizado" sin ningún intento\n\n` +
        `8. CRITERIOS DE ASIGNACIÓN ACTUALIZADOS - Guía de Decisión:\n` +
        `   \n` +
        `   ¿El estudiante realizó la tarea?\n` +
        `   ├─ NO → 0.0 (No existe)\n` +
        `   └─ SÍ → ¿Demuestra comprensión correcta del concepto?\n` +
        `       ├─ NO (error grave) → 1.1 (No cumple)\n` +
        `       └─ SÍ → ¿Proporciona análisis/interpretación?\n` +
        `           ├─ NO (solo presenta resultados) → 2.1 (Deficiente)\n` +
        `           └─ SÍ → ¿Es análisis profundo con contexto?\n` +
        `               ├─ NO (básico) → 4.2 (Bien)\n` +
        `               └─ SÍ (excepcional) → 7.0 (Excelente)\n\n` +
        `   Ejemplos de aplicación con puntajes del docente:\n` +
        `   - "Muestra cuadro de estadísticos pero no analiza" → 2.1 (30 puntos)\n` +
        `   - "No realizado" → 0.0 (0 puntos)\n` +
        `   - "Presenta cuadro sin ningún análisis" → 2.1 (30 puntos)\n` +
        `   - "Mal entiende características de variables" → 1.1 o 2.1 (16-30 puntos)\n` +
        `   - "Solo trata NaN, no identifica ni trata outliers" → 2.1 (30 puntos)\n` +
        `   - "Realiza tarea con análisis básico" → 4.2 (60 puntos)\n` +
        `   - "Análisis completo con interpretación profunda" → 7.0 (100 puntos)\n\n` +
        `9. DETECCIÓN DE OMISIONES CRÍTICAS - Busca activamente:\n` +
        `   ✗ ¿Muestra resultados pero NO los analiza? → 2.1 (30 puntos)\n` +
        `   ✗ ¿Presenta gráfico/tabla pero NO interpreta? → 2.1 (30 puntos)\n` +
        `   ✗ ¿Calcula valores pero NO explica qué significan? → 2.1 (30 puntos)\n` +
        `   ✗ ¿Aplica técnica pero NO justifica la elección? → 2.1 o 4.2 (según caso)\n` +
        `   ✗ ¿Omite completamente una parte requerida? → 0.0 (0 puntos)\n` +
        `   ✗ ¿Comete error conceptual grave? → 1.1 (16 puntos)\n\n` +
        `10. FORMATO DE COMENTARIO - Estilo Docente Ultra-Conciso:\n` +
        `   Para 0.0: "No realizado" o "No presenta [tarea]"\n` +
        `   Para 1.1: "Mal entiende [concepto]" o "[Error conceptual específico]"\n` +
        `   Para 2.1: "[Acción técnica] pero [omisión de análisis]"\n` +
        `   Para 4.2: "[Realiza tarea] con [análisis básico]"\n` +
        `   Para 7.0: "[Realiza tarea] con [análisis profundo y contexto]"\n\n` +
        `   Ejemplos exactos del docente:\n` +
        `   - "Muestra cuadro de estadísticos pero no realiza ningún análisis de variables" → 2.1\n` +
        `   - "No realizado" → 0.0\n` +
        `   - "Presenta cuadro sin ningún análisis" → 2.1\n` +
        `   - "Mal entiende las características de variables relevantes como TimeAlive" → 1.1 o 2.1\n` +
        `   - "Solo realiza tratamiento de NaN, no identifica ni trata outliers" → 2.1\n` +
        `   - "No escala datos ni visualiza su necesidad" → 0.0 o 2.1\n\n` +
        `11. Para 'aiUsage': busca patrones específicos (frases repetitivas, estructura formal excesiva, vocabulario genérico).\n\n` +
        `12. Calcula 'aiUsagePercent' como el porcentaje de secciones que parecen generadas por IA.\n\n` +
        `13. Genera 'aiUsageBar': divide 'aiUsagePercent' por 10 y redondea para determinar el número de '█'.\n\n` +
        `REGLAS CRÍTICAS REFORZADAS:\n` +
        `- USA SOLO VALORES DISCRETOS: 0.0, 1.1, 2.1, 4.2, 7.0 (nunca valores intermedios)\n` +
        `- EJECUTAR CÓDIGO ≠ COMPRENDER. Solo dar crédito por comprensión demostrada.\n` +
        `- Si solo presenta resultados sin análisis: 2.1 (30 puntos) máximo.\n` +
        `- Si no hay evidencia de la tarea: 0.0 (0 puntos).\n` +
        `- Error conceptual grave: 1.1 (16 puntos).\n` +
        `- Análisis básico correcto: 4.2 (60 puntos).\n` +
        `- Análisis excepcional: 7.0 (100 puntos).\n` +
        `- NO seas indulgente con la ausencia de interpretación/análisis.\n` +
        `- Un gráfico/tabla/resultado sin explicación = 2.1 máximo.\n` +
        `- Si tienes dudas entre dos valores, elige el MÁS BAJO.\n` +
        `- Comentarios ultra-concisos: "hace X pero no hace Y".\n` +
        `- NO uses lenguaje laudatorio si faltan análisis/interpretación.\n` +
        `- Convierte tus puntajes discretos (0.0-7.0) a escala 0-100 para evaluationAssessment.\n` +
        `- La única fuente de verdad es el trabajo del estudiante vs la rúbrica.`;

      // If an alternate API endpoint is configured, use it (e.g., mock server)
      try {
        const ALT_URL = process.env.GEMINI_API_URL;
        if (ALT_URL) {
          const payload = {
            evaluationText: normEval,
            rubricText: normRub,
            prompt: promptText,
            mode: "auto",
            shape: "json",
          };
          const resp = await fetch(ALT_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          if (!resp.ok) {
            const t = await resp.text().catch(() => "");
            throw new Error(`ALT GEMINI_API_URL error ${resp.status}: ${t}`);
          }
          const data = await resp.json();
          // Pack into a result-like shape to reuse parsing code path
          const result = {
            candidates: [
              {
                content: { parts: [{ text: JSON.stringify(data) }] },
              },
            ],
          };
          let textOut = JSON.stringify(data);
          function extractJsonCandidate(t) {
            if (!t || typeof t !== "string") return null;
            try {
              return JSON.parse(t);
            } catch (e) {
              return null;
            }
          }
          let parsed = extractJsonCandidate(textOut);
          const rawDebug = {
            rawText: textOut,
            rawCandidates: result.candidates,
          };
          material.aiResult = {
            ok: !!parsed,
            status: parsed ? 200 : 206,
            body: result,
            parsed,
            raw: rawDebug,
            promptUsed: promptText,
            by: req.user && req.user.id,
            analyzedAt: new Date(),
            model: "ALT_URL",
            generationConfig: null,
          };
          await course.save();
          return res.json({ ok: true, material });
        }

        // Call Gemini through SDK and queue to respect rate limits (2 req/min)
        const { GoogleGenAI } = require("@google/genai");
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

        // Build multimodal content with text + images
        const contentParts = [{ text: promptText }];

        // Add images if any were extracted from DOCX (limit to first 10 to avoid token limits)
        const validImages = evalImages.filter(
          (img) => img.data && img.mimeType
        );
        if (validImages.length > 0) {
          const imagesToSend = validImages.slice(0, 10);
          for (const img of imagesToSend) {
            contentParts.push({
              inlineData: {
                mimeType: img.mimeType,
                data: img.data,
              },
            });
          }
          console.log(
            `[analyze] Sending ${imagesToSend.length} images to model`
          );
        }

        // Permitir override de modelo y parámetros desde el body
        const reqModel = String(req.body.model || "").trim();
        const modelToUse = reqModel || "gemini-2.5-pro";
        const gcfg = {
          temperature:
            typeof req.body.temperature === "number" ? req.body.temperature : 0,
          topK: typeof req.body.topK === "number" ? req.body.topK : 1,
          topP: typeof req.body.topP === "number" ? req.body.topP : 0.5,
          maxOutputTokens:
            typeof req.body.maxOutputTokens === "number"
              ? req.body.maxOutputTokens
              : 2048,
          candidateCount:
            typeof req.body.candidateCount === "number"
              ? req.body.candidateCount
              : 1,
          responseMimeType:
            typeof req.body.responseMimeType === "string"
              ? req.body.responseMimeType
              : "application/json",
        };

        // Encolar la solicitud al modelo configurado
        const result = await geminiQueue.enqueue(
          async () => {
            return await ai.models.generateContent({
              model: modelToUse,
              contents: [{ role: "user", parts: contentParts }],
              generationConfig: gcfg,
            });
          },
          {
            type: "analyze",
            courseId: req.params.id,
            materialIndex: idx,
            model: modelToUse,
          }
        );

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
          model: modelToUse,
          generationConfig: gcfg,
        };
        await course.save();
        return res.json({ ok: true, material });
      } catch (aiErr) {
        console.error("AI analysis error", aiErr && (aiErr.message || aiErr));
        if (process.env.GEMINI_API_URL) {
          console.error("Falling back to GEMINI_API_URL due to error...");
          try {
            const resp = await fetch(process.env.GEMINI_API_URL, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                evaluationText: normEval,
                rubricText: normRub,
                prompt: promptText,
                mode: "auto",
                shape: "json",
              }),
            });
            if (resp.ok) {
              const data = await resp.json();
              const result = {
                candidates: [
                  { content: { parts: [{ text: JSON.stringify(data) }] } },
                ],
              };
              material.aiResult = {
                ok: true,
                status: 200,
                body: result,
                parsed: data,
                raw: {
                  rawText: JSON.stringify(data),
                  rawCandidates: result.candidates,
                },
                promptUsed: promptText,
                by: req.user && req.user.id,
                analyzedAt: new Date(),
                model: "ALT_URL",
                generationConfig: null,
              };
              await course.save();
              return res.json({ ok: true, material });
            }
          } catch (e) {
            console.error("Fallback ALT_URL failed", e && (e.message || e));
          }
        }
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
        `Eres un parser determinista de rúbricas. Tu única función es extraer los criterios de evaluación, sus descripciones y ponderaciones del texto proporcionado.\n` +
        `\n` +
        `INSTRUCCIONES:\n` +
        `1. Identifica cada criterio de evaluación presente en la rúbrica.\n` +
        `2. Para cada criterio extrae: código (si existe), nombre completo y descripción.\n` +
        `3. Si la rúbrica especifica los pesos ('weightPercent'), úsalos exactamente como aparecen.\n` +
        `4. Si la rúbrica NO especifica pesos, infiere una distribución proporcional (ej: si hay 4 criterios sin peso, asigna 25% a cada uno). La suma de los pesos debe ser exactamente 100.\n` +
        `5. NO inventes criterios que no estén explícitamente en el texto.\n` +
        `6. Si un criterio menciona múltiples aspectos, inclúyelos todos en la descripción pero mantenlo como un solo criterio.\n\n` +
        `${requiredFormat}\n\n` +
        `--- RÚBRICA (texto a procesar) ---\n${
          normRub || "(sin rúbrica)"
        }\n\n` +
        `Responde SOLO con el JSON solicitado. No agregues explicaciones adicionales.`;

      try {
        const { GoogleGenAI } = require("@google/genai");
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

        // Encolar la solicitud a Gemini 2.5 Pro para respetar rate limit
        const result = await geminiQueue.enqueue(
          async () => {
            return await ai.models.generateContent({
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
          },
          {
            type: "rubric-parse",
            courseId: req.params.id,
            materialIndex: parseInt(req.params.index, 10),
          }
        );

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
        `Eres un extractor de contenido objetivo y un catalogador de información. Tu tarea es identificar y extraer la información más relevante de la evaluación proporcionada. El objetivo es producir un resumen estructurado y objetivo del texto, sin interpretarlo ni evaluarlo.\n\n` +
        `${requiredResponseFormat}\n\n` +
        `--- EVALUACIÓN (texto a procesar) ---\n${
          normEval || "(no hay evaluación)"
        }\n\n` +
        `INSTRUCCIONES:\n` +
        `1) "extractedContent.summary": Describe en 2-4 frases el propósito y contenido del documento (El nombre del o los autores si es que aparecen, qué hizo el autor, su metodología y resultados principales). Sé conciso y objetivo.\n` +
        `2) "extractedContent.mainClaims": Lista las principales conclusiones o afirmaciones hechas por el autor. Cada item debe ser una oración corta y directa.\n` +
        `3) "extractedContent.keyData": Extrae datos cuantificables (números, porcentajes, métricas) o resultados clave mencionados. Incluye el contexto mínimo necesario para entenderlos.\n` +
        `4) "extractedContent.notableQuotes": Copia 2-4 fragmentos textuales literales (máx. 200 caracteres c/u) que ilustren las afirmaciones o hallazgos más importantes del documento.\n` +
        `5) "extractedContent.structure": Describe en una frase la estructura del documento (ej: "Introducción, Desarrollo, Resultados, Conclusión").\n` +
        `6) "confidence": Asigna un número entre 0.0 y 1.0 que represente tu certeza de que los elementos extraídos son fieles al documento original.\n` +
        `7) NO intentes mapear a ninguna rúbrica, evaluar, calificar o interpretar. Tu única función es extraer y catalogar objetivamente la información presente en el texto.\n` +
        `8) Sigue el formato JSON solicitado de forma exacta. NO agregues texto fuera del JSON.`;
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

// Rename evaluation: PATCH /api/courses/:id/materials/:index/name
// Body: { evaluationName: string }
app.patch(
  "/api/courses/:id/materials/:index/name",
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

      const userId = req.user && req.user.id;
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher && req.user.perfil !== "Administrador")
        return res.status(403).json({ message: "No autorizado" });

      const name = String(req.body.evaluationName || "").trim();
      if (!name)
        return res.status(400).json({ message: "evaluationName requerido" });

      course.materials[idx].evaluationName = name;
      await course.save();
      return res.json({ ok: true, evaluationName: name });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// (moved) /api/users/all is defined earlier to avoid Express route collision with /api/users/:id

// --- ADMIN: user management endpoints ---
// Update user fields (nombre, apellido, perfil, rut)
app.patch(
  "/api/admin/users/:id",
  authenticate,
  express.json(),
  async (req, res) => {
    try {
      if (req.user.perfil !== "Administrador")
        return res.status(403).json({ message: "No autorizado" });
      const userId = req.params.id;
      const allowed = [
        "nombre",
        "apellido",
        "perfil",
        "rut",
        "active",
        "correo",
      ];
      const updates = {};
      for (const k of allowed) {
        if (req.body[k] !== undefined) updates[k] = req.body[k];
      }
      if (Object.keys(updates).length === 0)
        return res
          .status(400)
          .json({ message: "No hay campos para actualizar" });
      const user = await User.findByIdAndUpdate(
        userId,
        { $set: updates },
        { new: true }
      ).select("-password");
      if (!user)
        return res.status(404).json({ message: "Usuario no encontrado" });
      // audit
      try {
        await Audit.create({
          type: "user.update",
          entityType: "User",
          entityId: String(user._id),
          user: req.user.id,
          data: { updates },
        });
      } catch (e) {}
      return res.json({ ok: true, user });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// Create a new user (admin only)
app.post("/api/admin/users", authenticate, express.json(), async (req, res) => {
  try {
    if (req.user.perfil !== "Administrador")
      return res.status(403).json({ message: "No autorizado" });
    const { nombre, apellido, rut, correo, perfil, password } = req.body;
    if (!nombre || !apellido || !rut || !correo || !password)
      return res.status(400).json({ message: "Faltan datos requeridos" });
    // basic validations
    if (!validateRut(rut))
      return res.status(400).json({ message: "RUT inválido" });
    if (!validatePassword(password))
      return res.status(400).json({
        message:
          "Contraseña inválida (mínimo 8 caracteres con números y letras)",
      });
    const existing = await User.findOne({ correo });
    if (existing)
      return res.status(409).json({ message: "Correo ya registrado" });
    const hashed = await bcrypt.hash(password, 10);
    const user = new User({
      nombre,
      apellido,
      rut,
      correo,
      perfil: perfil || "Estudiante",
      password: hashed,
    });
    await user.save();
    const out = await User.findById(user._id).select("-password");
    try {
      await Audit.create({
        type: "user.create",
        entityType: "User",
        entityId: String(user._id),
        user: req.user.id,
        data: { correo, perfil },
      });
    } catch (e) {}
    return res.status(201).json({ ok: true, user: out });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Delete a user (irreversible) - admins only
app.delete("/api/admin/users/:id", authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== "Administrador")
      return res.status(403).json({ message: "No autorizado" });
    const userId = req.params.id;
    const user = await User.findByIdAndDelete(userId);
    if (!user)
      return res.status(404).json({ message: "Usuario no encontrado" });
    // audit delete
    try {
      await Audit.create({
        type: "user.delete",
        entityType: "User",
        entityId: String(userId),
        user: req.user.id,
        data: { correo: user.correo, perfil: user.perfil },
      });
    } catch (e) {}
    return res.json({ ok: true, message: "Usuario eliminado" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// --- ADMIN: courses management endpoints ---
// List all courses with basic aggregates
app.get("/api/admin/courses", authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== "Administrador")
      return res.status(403).json({ message: "No autorizado" });
    const courses = await Course.find({})
      .populate("teachers", "nombre apellido correo perfil")
      .populate("students", "nombre apellido correo perfil")
      .lean();
    const out = courses.map((c) => ({
      _id: c._id,
      title: c.title,
      code: c.code || null,
      teachers: (c.teachers || []).map((t) => ({
        _id: t._id,
        nombre: t.nombre,
        apellido: t.apellido,
        correo: t.correo,
      })),
      teacherCount: (c.teachers || []).length,
      studentCount: (c.students || []).length,
      materialsCount: Array.isArray(c.materials) ? c.materials.length : 0,
      sectionsCount: Array.isArray(c.sections) ? c.sections.length : 0,
      createdAt: c.createdAt || null,
    }));
    return res.json({ total: out.length, courses: out });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Create a new course (admin only)
// Body: { title: string, code?: string, teacherIds?: string[] }
app.post(
  "/api/admin/courses",
  authenticate,
  express.json(),
  async (req, res) => {
    try {
      if (req.user.perfil !== "Administrador")
        return res.status(403).json({ message: "No autorizado" });
      const { title, code, teacherIds } = req.body || {};
      const finalTitle = String(title || "").trim();
      if (!finalTitle)
        return res.status(400).json({ message: "title es requerido" });
      // Normalize / generate code if missing
      let finalCode = String(code || "").trim();
      if (!finalCode) {
        const base = finalTitle
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-zA-Z0-9]+/g, "-")
          .slice(0, 12)
          .toUpperCase();
        finalCode = base + "-" + Math.floor(100 + Math.random() * 900);
      }
      // Validate unique code (case-insensitive)
      const existingByCode = await Course.findOne({
        code: new RegExp("^" + finalCode + "$", "i"),
      });
      if (existingByCode)
        return res.status(409).json({ message: "Código ya en uso" });
      // Filter teacherIds
      let teachers = Array.isArray(teacherIds)
        ? teacherIds
            .map((id) => String(id))
            .filter((v, i, a) => v && a.indexOf(v) === i)
        : [];
      if (teachers.length > 0) {
        const docentes = await User.find({
          _id: { $in: teachers },
          perfil: "Docente",
        }).select("_id");
        const docenteSet = new Set(docentes.map((d) => String(d._id)));
        teachers = teachers.filter((t) => docenteSet.has(String(t)));
      }
      const course = new Course({
        title: finalTitle,
        code: finalCode,
        teachers,
      });
      await course.save();
      try {
        await Audit.create({
          type: "course.create",
          entityType: "Course",
          entityId: String(course._id),
          user: req.user.id,
          data: { title: finalTitle, code: finalCode, teachers },
        });
      } catch (e) {}
      return res.status(201).json({
        ok: true,
        course: {
          _id: course._id,
          title: course.title,
          code: course.code,
          teachers,
        },
      });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// --- ADMIN: settings endpoints ---
// GET /api/admin/settings
app.get("/api/admin/settings", authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== "Administrador")
      return res.status(403).json({ message: "No autorizado" });
    let s = await Setting.findOne({ key: "global" }).lean();
    if (!s) return res.json({ settings: {} });
    return res.json({ settings: s.value || {} });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// PATCH /api/admin/settings  Body: { settings: { ... } }
app.patch(
  "/api/admin/settings",
  authenticate,
  express.json(),
  async (req, res) => {
    try {
      if (req.user.perfil !== "Administrador")
        return res.status(403).json({ message: "No autorizado" });
      const newSettings =
        req.body && req.body.settings ? req.body.settings : null;
      if (!newSettings)
        return res.status(400).json({ message: "settings requerido en body" });
      const upd = await Setting.findOneAndUpdate(
        { key: "global" },
        { $set: { value: newSettings } },
        { upsert: true, new: true }
      );
      try {
        await Audit.create({
          type: "settings.update",
          entityType: "Settings",
          entityId: String(upd._id),
          user: req.user.id,
          data: { settings: newSettings },
        });
      } catch (e) {}
      return res.json({ ok: true, settings: upd.value });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

// --- ADMIN: metrics endpoint ---
app.get("/api/admin/metrics", authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== "Administrador")
      return res.status(403).json({ message: "No autorizado" });
    const usersCount = await User.countDocuments();
    // sum materials across courses
    const courses = await Course.find().select("materials").lean();
    let evaluationsCount = 0;
    for (const c of courses) {
      if (Array.isArray(c.materials)) evaluationsCount += c.materials.length;
    }
    // errors and logins not tracked; return null or 0
    const errorsLast24h = 0;
    const loginsToday = 0;
    return res.json({
      usersCount,
      evaluationsCount,
      errorsLast24h,
      loginsToday,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// --- ADMIN: history / audit endpoints ---
// GET /api/admin/history  -> list recent audits
app.get("/api/admin/history", authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== "Administrador")
      return res.status(403).json({ message: "No autorizado" });
    const list = await Audit.find()
      .sort({ createdAt: -1 })
      .limit(500)
      .populate("user", "nombre apellido correo")
      .lean();
    return res.json({ total: list.length, history: list });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// GET /api/admin/history/:id
app.get("/api/admin/history/:id", authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== "Administrador")
      return res.status(403).json({ message: "No autorizado" });
    const id = req.params.id;
    const item = await Audit.findById(id)
      .populate("user", "nombre apellido correo")
      .lean();
    if (!item)
      return res.status(404).json({ message: "Historia no encontrada" });
    return res.json({ history: item });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Error interno" });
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

// Bulk remove students from a course (dev: also deletes User documents)
// POST /api/courses/:id/students/bulk-remove
// Body: { studentIds: string[] }
app.post(
  "/api/courses/:id/students/bulk-remove",
  authenticate,
  express.json(),
  async (req, res) => {
    try {
      const courseId = req.params.id;
      const ids = Array.isArray(req.body.studentIds)
        ? req.body.studentIds.map((x) => String(x))
        : [];
      if (ids.length === 0) {
        return res.status(400).json({ message: "Lista studentIds vacía" });
      }

      const course = await Course.findById(courseId);
      if (!course) {
        return res.status(404).json({ message: "Curso no encontrado" });
      }

      // Authorization: teacher or admin
      const userId = req.user && req.user.id;
      const isTeacher = (course.teachers || []).some(
        (t) => String(t) === String(userId)
      );
      if (!isTeacher && req.user.perfil !== "Administrador") {
        return res.status(403).json({ message: "No autorizado" });
      }

      // Remove from course.students
      const current = Array.isArray(course.students)
        ? course.students.map((s) => String(s))
        : [];
      const toRemoveSet = new Set(ids);
      const keep = current.filter((sid) => !toRemoveSet.has(sid));
      const actuallyRemoved = current.filter((sid) => toRemoveSet.has(sid));
      course.students = keep;

      // Remove from each section
      if (Array.isArray(course.sections)) {
        for (const sec of course.sections) {
          if (!Array.isArray(sec.students)) continue;
          sec.students = sec.students.filter(
            (sid) => !toRemoveSet.has(String(sid))
          );
        }
      }

      await course.save();

      // Development behavior: delete user documents entirely.
      // In production this should only unenroll, not delete users.
      try {
        if (process.env.NODE_ENV !== "production" && actuallyRemoved.length) {
          await User.deleteMany({ _id: { $in: actuallyRemoved } });
        }
      } catch (e) {
        // Non-fatal; log error
        console.error("Bulk user deletion error", e);
      }

      const populated = await Course.findById(courseId)
        .populate("teachers", "nombre apellido correo")
        .populate("students", "nombre apellido correo rut")
        .populate("sections.students", "nombre apellido correo rut");

      const out = populated.toObject();
      out.students = sortPeopleAlpha(out.students);
      if (Array.isArray(out.sections)) {
        out.sections = out.sections.map((s) => ({
          ...s,
          students: sortPeopleAlpha(s.students),
        }));
      }
      return res.json({
        ok: true,
        removed: actuallyRemoved.length,
        course: out,
      });
    } catch (err) {
      console.error("bulk-remove-course error", err);
      return res.status(500).json({ message: "Error interno" });
    }
  }
);

const PORT = process.env.PORT || 4000;
// --- Analytics endpoints ---
// Nota: Se asume que cada material representa una entrega evaluada individual.
// Para agrupar múltiples materiales que pertenecen a la misma evaluación se usa el campo `unit`.
// Si no existe `unit`, se agrupa por índice.
try {
  const {
    computeFinalScore,
    buildDistribution,
    aggregateCriteria,
    groupMaterialsByUnit,
    groupMaterialsByEvaluation,
  } = require("./analytics/helpers");

  // GET /api/courses/:id/materials/:index/analytics
  // Devuelve estadísticas de una evaluación agrupando por `unit` del material indicado (o solo ese material si no hay otros).
  app.get(
    "/api/courses/:id/materials/:index/analytics",
    authenticate,
    async (req, res) => {
      try {
        const course = await Course.findById(req.params.id);
        if (!course)
          return res.status(404).json({ message: "Curso no encontrado" });

        // populate uploader info so we can show student names in cohort submissions
        try {
          await course.populate(
            "materials.uploadedBy",
            "nombre apellido correo"
          );
        } catch (e) {
          // non-fatal
        }
        const idx = parseInt(req.params.index, 10);
        if (
          Number.isNaN(idx) ||
          !Array.isArray(course.materials) ||
          idx < 0 ||
          idx >= course.materials.length
        )
          return res
            .status(400)
            .json({ message: "Índice de material inválido" });

        // Autorización: docente del curso o admin
        const userId = req.user && req.user.id;
        const isTeacher = (course.teachers || []).some(
          (t) => String(t) === String(userId)
        );
        if (!isTeacher && req.user.perfil !== "Administrador")
          return res.status(403).json({ message: "No autorizado" });

        const target = course.materials[idx];
        const unitKey = target.unit ? String(target.unit).trim() : null;

        // Seleccionar materiales que comparten la misma unidad (published opcional)
        let related = (course.materials || []).filter((m) => {
          const sameUnit = unitKey
            ? String(m.unit || "").trim() === unitKey
            : false;
          return sameUnit;
        });
        // Si no hay unidad o sólo se encontró el target, analizar únicamente ese material
        if (!unitKey || related.length === 0) {
          related = [target];
        }

        // Filtrar materiales con nota (AI o override)
        const withScores = related.filter((m) => computeFinalScore(m) !== null);
        const scores = withScores.map((m) => computeFinalScore(m));

        const count = scores.length;
        const average =
          count > 0
            ? Math.round((scores.reduce((a, b) => a + b, 0) / count) * 10) / 10
            : null;
        const min = count > 0 ? Math.min(...scores) : null;
        const max = count > 0 ? Math.max(...scores) : null;
        const distribution = buildDistribution(scores);
        const criteriaStats = aggregateCriteria(withScores);

        return res.json({
          evaluationId: idx,
          materialMeta: {
            unit: target.unit || null,
            sectionCode: target.sectionCode || null,
            published: target.status === "published",
            evaluationName: target.evaluationName || null,
          },
          // Nota: `relatedCount` muestra cuántos materiales comparten unidad
          relatedCount: related.length,
          stats: { count, average, min, max, distribution },
          criteria: criteriaStats,
          assumptions: {
            grouping: unitKey ? "unit" : "single_material",
            note: unitKey
              ? "Se agrupan materiales por unidad para calcular estadísticas."
              : "Sin unidad; estadísticas calculadas sólo sobre este material.",
          },
        });
      } catch (err) {
        console.error("Analytics evaluation error", err);
        return res.status(500).json({ message: "Error interno" });
      }
    }
  );

  // GET /api/courses/:id/analytics/by-evaluation?name=&section=
  // Agrupa todos los materiales que comparten el mismo evaluationName (y sección opcional)
  app.get(
    "/api/courses/:id/analytics/by-evaluation",
    authenticate,
    async (req, res) => {
      try {
        // Populate uploadedBy and publishedToStudents so we can surface names in submissions
        const course = await Course.findById(req.params.id).populate([
          { path: "materials.uploadedBy", select: "nombre apellido" },
          { path: "materials.publishedToStudents", select: "nombre apellido" },
        ]);
        if (!course)
          return res.status(404).json({ message: "Curso no encontrado" });

        // Autorización
        const userId = req.user && req.user.id;
        const isTeacher = (course.teachers || []).some(
          (t) => String(t) === String(userId)
        );
        if (!isTeacher && req.user.perfil !== "Administrador")
          return res.status(403).json({ message: "No autorizado" });

        const rawName = String(req.query.name || "").trim();
        if (!rawName)
          return res
            .status(400)
            .json({ message: "Parámetro 'name' (evaluationName) requerido" });
        const section = String(req.query.section || "").trim();

        const nameLower = rawName.toLowerCase();
        const matsWithIndex = Array.isArray(course.materials)
          ? course.materials.map((m, i) => ({ m, i }))
          : [];
        let related = matsWithIndex.filter(
          ({ m }) =>
            String(m.evaluationName || "")
              .trim()
              .toLowerCase() === nameLower
        );
        if (section) {
          related = related.filter(
            ({ m }) => String(m.sectionCode || "") === section
          );
        }

        const withScores = related
          .map(({ m, i }) => ({ m, i, score: computeFinalScore(m) }))
          .filter((o) => o.score !== null);
        const scores = withScores.map((o) => o.score);
        const count = scores.length;
        const average =
          count > 0
            ? Math.round((scores.reduce((a, b) => a + b, 0) / count) * 10) / 10
            : null;
        const min = count > 0 ? Math.min(...scores) : null;
        const max = count > 0 ? Math.max(...scores) : null;
        const distribution = buildDistribution(scores);
        const criteriaStats = aggregateCriteria(withScores.map((o) => o.m));

        const submissions = withScores.map((o) => {
          // Uploader name
          let uploaderName = null;
          const u = o.m.uploadedBy;
          if (u && typeof u === "object") {
            uploaderName =
              `${u.nombre || ""} ${u.apellido || ""}`.trim() || null;
          } else if (u) {
            uploaderName = String(u);
          }

          // Published student list (group submissions or targeted publication)
          let students = [];
          if (Array.isArray(o.m.publishedToStudents)) {
            students = o.m.publishedToStudents.map((stu) => {
              if (stu && typeof stu === "object") {
                const full = `${stu.nombre || ""} ${stu.apellido || ""}`.trim();
                return {
                  id: stu._id,
                  nombre: stu.nombre || null,
                  apellido: stu.apellido || null,
                  fullName: full || null,
                };
              }
              return {
                id: stu,
                nombre: null,
                apellido: null,
                fullName: String(stu),
              };
            });
          }

          return {
            index: o.i,
            createdAt: o.m.createdAt || null,
            published: o.m.status === "published",
            publishedAt: o.m.publishedAt || null,
            finalScore: o.score,
            sectionCode: o.m.sectionCode || null,
            rubricReusedFrom:
              o.m.rubricReusedFrom !== undefined ? o.m.rubricReusedFrom : null,
            uploaderName,
            students,
          };
        });

        return res.json({
          courseId: req.params.id,
          evaluationName: rawName,
          sectionCode: section || null,
          stats: { count, average, min, max, distribution },
          criteria: criteriaStats,
          submissions,
          assumptions: {
            grouping: "evaluationName",
            note: "Se agrupan materiales por evaluationName (y sección si se indica). Se incluyen entregas con nota (IA u override).",
          },
        });
      } catch (err) {
        console.error("Analytics by-evaluation error", err);
        return res.status(500).json({ message: "Error interno" });
      }
    }
  );

  // GET /api/courses/:id/analytics/progress?groupBy=name|name+unit|name+section|name+unit+section
  // Devuelve promedio por evaluación con agrupación configurable
  app.get(
    "/api/courses/:id/analytics/progress",
    authenticate,
    async (req, res) => {
      try {
        const course = await Course.findById(req.params.id);
        if (!course)
          return res.status(404).json({ message: "Curso no encontrado" });

        // Autorización
        const userId = req.user && req.user.id;
        const isTeacher = (course.teachers || []).some(
          (t) => String(t) === String(userId)
        );
        if (!isTeacher && req.user.perfil !== "Administrador")
          return res.status(403).json({ message: "No autorizado" });

        // Parse groupBy parameter: 'name' | 'name+unit' | 'name+section' | 'name+unit+section'
        const groupBy = String(req.query.groupBy || "name").trim();
        const validGroupings = [
          "name",
          "name+unit",
          "name+section",
          "name+unit+section",
        ];
        if (!validGroupings.includes(groupBy)) {
          return res.status(400).json({
            message: `Parámetro groupBy inválido. Use: ${validGroupings.join(
              ", "
            )}`,
          });
        }

        const materials = (course.materials || []).filter(
          (m) => m.status === "published"
        );
        const grouped = groupMaterialsByEvaluation(materials, groupBy);
        const evaluations = [];
        let allScores = [];

        for (const [key, arr] of grouped.entries()) {
          // arr: [{ material, index }]
          const valid = arr
            .map((o) => ({
              material: o.material,
              score: computeFinalScore(o.material),
              index: o.index,
            }))
            .filter((o) => o.score !== null);
          if (valid.length === 0) continue;
          const avg = valid.reduce((sum, o) => sum + o.score, 0) / valid.length;
          const avgRounded = Math.round(avg * 10) / 10;
          allScores.push(...valid.map((v) => v.score));

          // Buscar fecha: publishedAt más reciente
          const dates = valid
            .map((v) => v.material.publishedAt)
            .filter(Boolean);
          const publishedAt =
            dates.length > 0
              ? new Date(Math.min(...dates.map((d) => new Date(d).getTime())))
              : null;

          // Parse key to extract components
          const keyParts = key.split("::");
          let evalName = keyParts[0];
          let unit = null;
          let sectionCode = null;

          if (groupBy === "name+unit") {
            unit = keyParts[1] !== "sin-unidad" ? keyParts[1] : null;
          } else if (groupBy === "name+section") {
            sectionCode = keyParts[1] !== "sin-seccion" ? keyParts[1] : null;
          } else if (groupBy === "name+unit+section") {
            unit = keyParts[1] !== "sin-unidad" ? keyParts[1] : null;
            sectionCode = keyParts[2] !== "sin-seccion" ? keyParts[2] : null;
          }

          evaluations.push({
            key,
            evaluationName: evalName.startsWith("idx:") ? null : evalName,
            unit: unit || valid[0].material.unit || null,
            sectionCode: sectionCode || valid[0].material.sectionCode || null,
            index: valid[0].index, // primer índice observado (referencial)
            publishedAt,
            averageScore: avgRounded,
            studentCount: valid.length,
          });
        }

        // Ordenar por fecha de publicación si disponible, si no por index
        evaluations.sort((a, b) => {
          if (a.publishedAt && b.publishedAt) {
            return new Date(a.publishedAt) - new Date(b.publishedAt);
          }
          return a.index - b.index;
        });

        const overallAverage =
          allScores.length > 0
            ? Math.round(
                (allScores.reduce((s, v) => s + v, 0) / allScores.length) * 10
              ) / 10
            : null;
        const trend = evaluations.map((e, i) => ({
          index: i,
          score: e.averageScore,
          label: e.evaluationName || `Eval ${i + 1}`,
        }));

        return res.json({
          courseId: req.params.id,
          groupBy,
          evaluations,
          overallAverage,
          trend,
          assumptions: {
            grouping: groupBy,
            note: `Agrupación configurada: ${groupBy}. Se procesan solo materiales publicados.`,
          },
        });
      } catch (err) {
        console.error("Analytics progress error", err);
        return res.status(500).json({ message: "Error interno" });
      }
    }
  );
} catch (e) {
  console.error("Analytics helpers not loaded", e && (e.message || e));
}

// Endpoint para consultar el estado de la cola de Gemini
app.get("/api/gemini-queue/stats", authenticate, async (req, res) => {
  try {
    const stats = geminiQueue.getStats();
    return res.json(stats);
  } catch (err) {
    console.error("Error getting queue stats:", err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// Endpoint para limpiar la cola (solo admin)
app.post("/api/gemini-queue/clear", authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== "Administrador") {
      return res
        .status(403)
        .json({ message: "Solo administradores pueden limpiar la cola" });
    }
    const cleared = geminiQueue.clear();
    return res.json({
      message: `${cleared} solicitudes eliminadas de la cola`,
    });
  } catch (err) {
    console.error("Error clearing queue:", err);
    return res.status(500).json({ message: "Error interno" });
  }
});

// ============================================================================
// AI FEEDBACK REPORTS ENDPOINTS
// ============================================================================

// Create a new AI feedback report (Teachers only)
app.post("/api/ai-feedback-reports", authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== "Docente") {
      return res
        .status(403)
        .json({ message: "Solo docentes pueden reportar errores de IA" });
    }

    const {
      materialId,
      courseId,
      evaluationName,
      unit,
      sectionCode,
      originalAIResult,
      teacherOverride,
      issueType,
      issueDescription,
      affectedCriteria,
      expectedResult,
      priority,
      tags,
    } = req.body;

    // Validation
    if (
      !materialId ||
      !courseId ||
      !originalAIResult ||
      !issueType ||
      !issueDescription
    ) {
      const missing = [];
      if (!materialId) missing.push("materialId");
      if (!courseId) missing.push("courseId");
      if (!originalAIResult) missing.push("originalAIResult");
      if (!issueType) missing.push("issueType");
      if (!issueDescription) missing.push("issueDescription");

      console.error("[AI FEEDBACK] Missing required fields:", missing);
      console.error(
        "[AI FEEDBACK] Received body:",
        JSON.stringify(req.body, null, 2)
      );

      return res.status(400).json({
        message: `Faltan campos requeridos: ${missing.join(", ")}`,
        missing,
      });
    }

    // Verify teacher has access to this course
    const course = await Course.findById(courseId);
    if (!course) {
      return res.status(404).json({ message: "Curso no encontrado" });
    }

    const teacherId = String(req.user._id || req.user.id);
    const hasAccess = course.teachers.some(
      (t) => String(t._id || t) === teacherId
    );

    if (!hasAccess) {
      return res.status(403).json({ message: "No tienes acceso a este curso" });
    }

    // Get teacher name
    const teacher = await User.findById(teacherId);
    const reportedByName = teacher
      ? `${teacher.nombre} ${teacher.apellido || ""}`.trim()
      : "Docente";

    // Create report
    const report = new AIFeedbackReport({
      materialId,
      courseId,
      reportedBy: teacherId,
      reportedByName,
      evaluationName,
      unit,
      sectionCode,
      originalAIResult,
      teacherOverride,
      issueType,
      issueDescription,
      affectedCriteria: affectedCriteria || [],
      expectedResult,
      priority: priority || "medium",
      tags: tags || [],
      aiModelUsed: originalAIResult.model || "gemini-2.0-flash-exp",
    });

    await report.save();

    console.log(
      `[AI FEEDBACK] New report created: ${report._id} by ${reportedByName}`
    );

    return res.status(201).json({
      message: "Reporte creado exitosamente",
      reportId: report._id,
      report,
    });
  } catch (err) {
    console.error("Error creating AI feedback report:", err);
    return res.status(500).json({ message: "Error al crear reporte" });
  }
});

// Get reports for a specific teacher
app.get(
  "/api/ai-feedback-reports/my-reports",
  authenticate,
  async (req, res) => {
    try {
      if (req.user.perfil !== "Docente") {
        return res
          .status(403)
          .json({ message: "Solo docentes pueden ver sus reportes" });
      }

      const { status, courseId, limit = 50, skip = 0 } = req.query;

      const query = { reportedBy: req.user._id || req.user.id };

      if (status) {
        query.status = status;
      }

      if (courseId) {
        query.courseId = courseId;
      }

      const reports = await AIFeedbackReport.find(query)
        .sort({ createdAt: -1 })
        .limit(parseInt(limit))
        .skip(parseInt(skip))
        .populate("courseId", "title code")
        .lean();

      const totalCount = await AIFeedbackReport.countDocuments(query);

      return res.json({
        reports,
        totalCount,
        hasMore: totalCount > parseInt(skip) + reports.length,
      });
    } catch (err) {
      console.error("Error fetching teacher reports:", err);
      return res.status(500).json({ message: "Error al obtener reportes" });
    }
  }
);

// Get a specific report by ID
app.get(
  "/api/ai-feedback-reports/:reportId",
  authenticate,
  async (req, res) => {
    try {
      const report = await AIFeedbackReport.findById(req.params.reportId)
        .populate("courseId", "title code")
        .populate("reportedBy", "nombre apellido correo")
        .populate("reviewedBy", "nombre apellido correo")
        .lean();

      if (!report) {
        return res.status(404).json({ message: "Reporte no encontrado" });
      }

      // Check permissions
      const userId = String(req.user._id || req.user.id);
      const isReporter = String(report.reportedBy._id) === userId;
      const isAdmin = req.user.perfil === "Administrador";

      if (!isReporter && !isAdmin) {
        return res
          .status(403)
          .json({ message: "No tienes permiso para ver este reporte" });
      }

      return res.json(report);
    } catch (err) {
      console.error("Error fetching report:", err);
      return res.status(500).json({ message: "Error al obtener reporte" });
    }
  }
);

// Update report (for teachers to add additional info)
app.patch(
  "/api/ai-feedback-reports/:reportId",
  authenticate,
  async (req, res) => {
    try {
      const report = await AIFeedbackReport.findById(req.params.reportId);

      if (!report) {
        return res.status(404).json({ message: "Reporte no encontrado" });
      }

      const userId = String(req.user._id || req.user.id);
      const isReporter = String(report.reportedBy) === userId;
      const isAdmin = req.user.perfil === "Administrador";

      if (!isReporter && !isAdmin) {
        return res
          .status(403)
          .json({ message: "No tienes permiso para editar este reporte" });
      }

      // Teachers can only update certain fields
      const allowedTeacherFields = [
        "issueDescription",
        "affectedCriteria",
        "expectedResult",
        "tags",
      ];

      // Admins can update additional fields
      const allowedAdminFields = [
        ...allowedTeacherFields,
        "status",
        "priority",
        "adminNotes",
        "resolution",
      ];

      const allowedFields = isAdmin ? allowedAdminFields : allowedTeacherFields;

      const originalStatus = report.status;
      Object.keys(req.body).forEach((key) => {
        if (allowedFields.includes(key)) {
          report[key] = req.body[key];
        }
      });

      // If admin is updating status to resolved
      if (isAdmin && req.body.status === "resolved" && !report.resolvedAt) {
        report.resolvedAt = new Date();
        report.reviewedBy = userId;
        report.reviewedAt = new Date();
      }

      await report.save();
      // audit events for status or updates
      try {
        if (isAdmin && req.body.status && req.body.status !== originalStatus) {
          await Audit.create({
            type:
              req.body.status === "resolved"
                ? "aiFeedbackReport.resolve"
                : req.body.status === "dismissed"
                ? "aiFeedbackReport.dismiss"
                : "aiFeedbackReport.statusChange",
            entityType: "AIFeedbackReport",
            entityId: String(report._id),
            user: req.user.id,
            data: { from: originalStatus, to: req.body.status },
          });
        } else {
          await Audit.create({
            type: "aiFeedbackReport.update",
            entityType: "AIFeedbackReport",
            entityId: String(report._id),
            user: req.user.id,
            data: { fields: Object.keys(req.body) },
          });
        }
      } catch (e) {}

      return res.json({
        message: "Reporte actualizado exitosamente",
        report,
      });
    } catch (err) {
      console.error("Error updating report:", err);
      return res.status(500).json({ message: "Error al actualizar reporte" });
    }
  }
);

// Delete report (soft delete - only mark as dismissed)
app.delete(
  "/api/ai-feedback-reports/:reportId",
  authenticate,
  async (req, res) => {
    try {
      const report = await AIFeedbackReport.findById(req.params.reportId);

      if (!report) {
        return res.status(404).json({ message: "Reporte no encontrado" });
      }

      const userId = String(req.user._id || req.user.id);
      const isReporter = String(report.reportedBy) === userId;
      const isAdmin = req.user.perfil === "Administrador";

      if (!isReporter && !isAdmin) {
        return res
          .status(403)
          .json({ message: "No tienes permiso para eliminar este reporte" });
      }

      // Soft delete: mark as dismissed instead of actual deletion
      const originalStatus = report.status;
      report.status = "dismissed";
      await report.save();
      try {
        await Audit.create({
          type: "aiFeedbackReport.dismiss",
          entityType: "AIFeedbackReport",
          entityId: String(report._id),
          user: req.user.id,
          data: { from: originalStatus, to: "dismissed" },
        });
      } catch (e) {}

      return res.json({
        message: "Reporte marcado como desestimado",
      });
    } catch (err) {
      console.error("Error deleting report:", err);
      return res.status(500).json({ message: "Error al eliminar reporte" });
    }
  }
);

// Get reports statistics for a teacher
app.get(
  "/api/ai-feedback-reports/stats/summary",
  authenticate,
  async (req, res) => {
    try {
      if (
        req.user.perfil !== "Docente" &&
        req.user.perfil !== "Administrador"
      ) {
        return res.status(403).json({ message: "Acceso denegado" });
      }

      const userId = req.user._id || req.user.id;
      const isAdmin = req.user.perfil === "Administrador";

      // Build query based on role
      const baseQuery = isAdmin ? {} : { reportedBy: userId };

      const [
        totalReports,
        pendingReports,
        resolvedReports,
        byIssueType,
        byPriority,
      ] = await Promise.all([
        AIFeedbackReport.countDocuments(baseQuery),
        AIFeedbackReport.countDocuments({ ...baseQuery, status: "pending" }),
        AIFeedbackReport.countDocuments({ ...baseQuery, status: "resolved" }),
        AIFeedbackReport.aggregate([
          { $match: baseQuery },
          { $group: { _id: "$issueType", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
        ]),
        AIFeedbackReport.aggregate([
          { $match: baseQuery },
          { $group: { _id: "$priority", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
        ]),
      ]);

      return res.json({
        totalReports,
        pendingReports,
        resolvedReports,
        underReview: await AIFeedbackReport.countDocuments({
          ...baseQuery,
          status: "under_review",
        }),
        dismissed: await AIFeedbackReport.countDocuments({
          ...baseQuery,
          status: "dismissed",
        }),
        byIssueType: byIssueType.reduce((acc, item) => {
          acc[item._id] = item.count;
          return acc;
        }, {}),
        byPriority: byPriority.reduce((acc, item) => {
          acc[item._id] = item.count;
          return acc;
        }, {}),
      });
    } catch (err) {
      console.error("Error fetching report stats:", err);
      return res.status(500).json({ message: "Error al obtener estadísticas" });
    }
  }
);

// Admin endpoints (for future admin panel)
// Get all reports (Admin only)
app.get("/api/ai-feedback-reports", authenticate, async (req, res) => {
  try {
    if (req.user.perfil !== "Administrador") {
      return res.status(403).json({
        message: "Solo administradores pueden ver todos los reportes",
      });
    }

    const {
      status,
      issueType,
      priority,
      courseId,
      reportedBy,
      limit = 50,
      skip = 0,
      sortBy = "createdAt",
      sortOrder = "desc",
    } = req.query;

    const query = {};

    if (status) query.status = status;
    if (issueType) query.issueType = issueType;
    if (priority) query.priority = priority;
    if (courseId) query.courseId = courseId;
    if (reportedBy) query.reportedBy = reportedBy;

    const sortOptions = {};
    sortOptions[sortBy] = sortOrder === "asc" ? 1 : -1;

    const reports = await AIFeedbackReport.find(query)
      .sort(sortOptions)
      .limit(parseInt(limit))
      .skip(parseInt(skip))
      .populate("courseId", "title code")
      .populate("reportedBy", "nombre apellido correo")
      .populate("reviewedBy", "nombre apellido correo")
      .lean();

    const totalCount = await AIFeedbackReport.countDocuments(query);

    // Get aggregated stats for these filters
    const stats = await AIFeedbackReport.aggregate([
      { $match: query },
      {
        $group: {
          _id: null,
          avgPriority: {
            $avg: {
              $cond: [
                { $eq: ["$priority", "critical"] },
                4,
                {
                  $cond: [
                    { $eq: ["$priority", "high"] },
                    3,
                    { $cond: [{ $eq: ["$priority", "medium"] }, 2, 1] },
                  ],
                },
              ],
            },
          },
          issueTypes: { $push: "$issueType" },
        },
      },
    ]);

    return res.json({
      reports,
      totalCount,
      hasMore: totalCount > parseInt(skip) + reports.length,
      stats: stats[0] || {},
    });
  } catch (err) {
    console.error("Error fetching all reports:", err);
    return res.status(500).json({ message: "Error al obtener reportes" });
  }
});

app.listen(PORT, () => console.log(`Server listening on ${PORT}`));
