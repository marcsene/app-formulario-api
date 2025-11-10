/**
 * Script de migración: crea documentos `Section` a partir de `Course.sections`
 * - No borra las secciones embebidas en Course (por seguridad).
 * - Si ya existe una Section con el mismo course+code, la salta.
 * Uso: desde la raíz del repo:
 *   node server/scripts/migrate_sections_to_collection.js
 * Asegúrate de tener MONGO_URI en el entorno (.env o variable de entorno).
 */

const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "..", ".env") });
require("dotenv").config({ path: path.resolve(__dirname, "..", "..", ".env") });

const mongoose = require("mongoose");
const { execSync } = require("child_process");
const Course = require("../models/Course");
const Section = require("../models/Section");

const MONGO_URI = process.env.MONGO_URI || process.env.MONGO_DB_URI || "mongodb://localhost:27017/coevia";

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const DO_BACKUP = args.includes("--backup");
const VERBOSE = args.includes("--verbose") || DRY_RUN;

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

async function createBackup() {
  try {
    const outDir = path.resolve(process.cwd(), `mongo-backup-${timestamp()}`);
    console.log(`Attempting mongodump to ${outDir} ...`);
    // call mongodump if available
    execSync(`mongodump --uri="${MONGO_URI}" --out="${outDir}"`, { stdio: "inherit" });
    console.log(`Backup created at ${outDir}`);
    return outDir;
  } catch (err) {
    console.warn("mongodump failed or not available. Please create a manual backup before running migration. Error:", err && err.message ? err.message : err);
    return null;
  }
}

async function migrate() {
  if (DO_BACKUP) {
    console.log("--backup flag detected: attempting to create a DB backup before migration");
    await createBackup();
  }

  console.log(`DRY_RUN=${DRY_RUN} VERBOSE=${VERBOSE}`);
  await mongoose.connect(MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true });
  console.log("Connected to MongoDB (read-only if dry-run):", MONGO_URI.includes("localhost") ? "localhost" : MONGO_URI);

  const courses = await Course.find({}).lean();
  console.log(`Found ${courses.length} courses`);

  let created = 0;
  const plan = [];
  for (const course of courses) {
    const secs = Array.isArray(course.sections) ? course.sections : [];
    for (const s of secs) {
      const code = s.code;
      if (!code) continue;
      // Skip if section doc already exists
      const exists = await Section.findOne({ course: course._id, code }).lean().exec();
      if (exists) {
        if (VERBOSE) console.log(`Skipping existing Section ${code} for course ${course._id}`);
        continue;
      }

      const docObj = {
        course: course._id,
        code,
        title: `${course.title || ""} - ${code}`,
        teachers: Array.isArray(course.teachers) ? course.teachers : [],
        students: Array.isArray(s.students) ? s.students : [],
        gradebook: (s.students || []).map((stuId) => ({ student: stuId, evaluations: [] })),
        notes: `Migrated from Course.sections (course ${course._id})`,
        createdAt: s.createdAt || undefined,
      };

      plan.push({ courseId: course._id, courseTitle: course.title, code, docObj });

      if (!DRY_RUN) {
        try {
          const doc = new Section(docObj);
          await doc.save();
          created++;
          console.log(`Created Section ${code} for course ${course._id} (${course.title || "untitled"})`);
        } catch (err) {
          console.error(`Failed to create section ${code} for course ${course._id}:`, err && err.message);
        }
      }
    }
  }

  if (DRY_RUN) {
    console.log("\nDRY RUN SUMMARY: The following sections would be created:");
    for (const p of plan) {
      console.log(` - course=${p.courseId} title="${p.courseTitle || ""}" code=${p.code}`);
    }
    console.log(`\nTotal sections planned: ${plan.length}`);
  } else {
    console.log(`Migration complete. Sections created: ${created}`);
  }

  await mongoose.disconnect();
}

migrate().catch((err) => {
  console.error("Migration error:", err && err.message);
  process.exit(1);
});
