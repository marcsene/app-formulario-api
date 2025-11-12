const mongoose = require("mongoose");

// Allow multiple teachers per course by using a `teachers` array.
// This makes it possible for the same course title to be shared by several docentes
// while keeping a single Course document for that title.
const courseSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    code: { type: String },
    // replace single `teacher` with array `teachers`
    teachers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    students: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    // Secciones del curso (ej: "001-D", "002-D", "001-V")
    sections: [
      {
        code: { type: String, required: true }, // "001-D", "002-V", etc.
        students: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }], // estudiantes inscritos en esta sección
        createdAt: { type: Date, default: Date.now },
      },
    ],
    // uploaded materials (evaluations, rubrics, etc.)
    materials: [
      {
        unit: String,
        // Nombre legible de la evaluación (ej: "Evaluación Diagnóstica", "Proyecto Final - Parte 1")
        evaluationName: { type: String },
        evaluation: String, // relative path to evaluation file
        rubric: String, // relative path to rubric file
        // Índice del material del cual se reutiliza la rúbrica (si aplica)
        rubricReusedFrom: { type: Number },
        // Código de sección a la que pertenece este material (ej: "001-D").
        // Permite separar historial y contenido por sección.
        sectionCode: { type: String },
        uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        aiResult: { type: Object },
        aiPrompt: String, // prompt usado en upload o análisis
        // Teacher override: permite al docente editar nota y feedback manualmente
        teacherOverride: {
          finalScore: Number, // nota editada manualmente (1.0-7.0)
          feedback: String, // texto de retroalimentación editado
          summary: String, // resumen editado
          strengths: [String], // fortalezas editadas
          weaknesses: [String], // debilidades editadas
          suggestions: [String], // sugerencias editadas
          by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
          editedAt: Date,
        },
        // Estado de publicación: pending_review (default), published
        status: { type: String, default: "pending_review" },
        publishedAt: Date,
        publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        publishedToStudents: [
          { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        ], // IDs de estudiantes a quienes se publicó
        createdAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model("Course", courseSchema);
