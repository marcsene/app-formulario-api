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
