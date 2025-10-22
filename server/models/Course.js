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
    // uploaded materials (evaluations, rubrics, etc.)
    materials: [
      {
        unit: String,
        evaluation: String, // relative path to evaluation file
        rubric: String, // relative path to rubric file
        uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        aiResult: { type: Object },
        createdAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model("Course", courseSchema);
