const mongoose = require("mongoose");

/**
 * Section schema: representa una sección concreta de un curso.
 * Objetivo: permitir una colección dedicada para manejar inscripciones, horarios
 * y un libro de notas (gradebook) que soporte la "Vista de Calificaciones".
 */
const sectionSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
    // Código de sección dentro del curso: ej. "001-D", "002-V"
    code: { type: String, required: true },
    title: { type: String }, // opcional: nombre de la sección
    teachers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    students: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    // Período/semestre (opcional) para filtrar por año/semestre
    term: { type: String }, // ej: "2025-1"
    // Capacidad máxima de estudiantes
    capacity: { type: Number },
    // Horarios u observaciones (libre formato)
    schedule: [{ day: String, start: String, end: String, location: String }],

    /**
     * Gradebook: estructura orientada a la "Vista de Calificaciones".
     * Cada entrada corresponde a un estudiante y contiene un arreglo con las
     * evaluaciones (referenciando, cuando aplique, al material del Course mediante evaluationId).
     */
    gradebook: [
      {
        student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        evaluations: [
          {
            // referencia al material embebido en Course.materials ($_id generado por Mongoose)
            evaluationId: { type: mongoose.Schema.Types.ObjectId },
            label: { type: String }, // texto identificador (ej: "Unidad 1 - Tarea")
            scorePercent: { type: Number }, // 0-100
            finalScore: { type: Number }, // escala 1-7 (o similar)
            feedback: { type: String },
            published: { type: Boolean, default: false },
            publishedAt: { type: Date },
            updatedAt: { type: Date },
          },
        ],
        // campo auxiliar para cálculo rápido (ej: promedio actual)
        computed: {
          averagePercent: { type: Number },
          averageFinal: { type: Number },
          lastUpdated: { type: Date },
        },
      },
    ],

    // Metadata
    notes: { type: String },
  },
  { timestamps: true }
);

// Índice único por curso+codigo para evitar secciones duplicadas
sectionSchema.index({ course: 1, code: 1 }, { unique: true });

// helper para calcular promedios sencillos (no reemplaza la lógica de negocio en endpoints)
sectionSchema.methods.recomputeAverages = function () {
  if (!Array.isArray(this.gradebook)) return;
  for (const entry of this.gradebook) {
    if (!Array.isArray(entry.evaluations) || entry.evaluations.length === 0) {
      entry.computed = { averagePercent: null, averageFinal: null, lastUpdated: entry.computed ? entry.computed.lastUpdated : null };
      continue;
    }
    const nums = entry.evaluations.filter((e) => typeof e.scorePercent === "number").map((e) => e.scorePercent);
    const finals = entry.evaluations.filter((e) => typeof e.finalScore === "number").map((e) => e.finalScore);
    const avgP = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
    const avgF = finals.length ? finals.reduce((a, b) => a + b, 0) / finals.length : null;
    entry.computed = { averagePercent: avgP, averageFinal: avgF, lastUpdated: new Date() };
  }
};

module.exports = mongoose.model("Section", sectionSchema);
