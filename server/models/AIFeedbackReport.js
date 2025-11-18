const mongoose = require("mongoose");

const AIFeedbackReportSchema = new mongoose.Schema(
  {
    // Reference to the material that was analyzed
    // Using String instead of ObjectId because materials are embedded in Course.materials array
    materialId: {
      type: String,
      required: true,
    },
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },

    // Teacher who reported the issue
    reportedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    reportedByName: String, // Cached for quick display

    // Material metadata
    evaluationName: String,
    unit: String,
    sectionCode: String,

    // Original AI result
    originalAIResult: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },

    // Teacher's correction (if any)
    teacherOverride: {
      type: mongoose.Schema.Types.Mixed,
    },

    // Report details
    issueType: {
      type: String,
      enum: [
        "incorrect_score",
        "incorrect_criteria_assessment",
        "missing_context",
        "wrong_interpretation",
        "hallucination",
        "other",
      ],
      required: true,
    },

    issueDescription: {
      type: String,
      required: true,
      maxlength: 2000,
    },

    // Specific criteria affected (optional)
    affectedCriteria: [String],

    // Expected behavior
    expectedResult: String,

    // Status tracking
    status: {
      type: String,
      enum: ["pending", "under_review", "resolved", "dismissed"],
      default: "pending",
    },

    priority: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: "medium",
    },

    // Admin notes
    adminNotes: String,
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    reviewedAt: Date,

    // Resolution
    resolution: String,
    resolvedAt: Date,

    // Metadata for analysis
    aiModelUsed: {
      type: String,
      default: "gemini-2.0-flash-exp", // Track which model was used
    },

    promptVersion: String, // If we version our prompts

    // Tags for categorization
    tags: [String],
  },
  {
    timestamps: true, // Adds createdAt and updatedAt
  }
);

// Indexes for efficient queries
AIFeedbackReportSchema.index({ courseId: 1, createdAt: -1 });
AIFeedbackReportSchema.index({ reportedBy: 1, createdAt: -1 });
AIFeedbackReportSchema.index({ status: 1, priority: -1, createdAt: -1 });
AIFeedbackReportSchema.index({ issueType: 1 });
AIFeedbackReportSchema.index({ "originalAIResult.parsed.finalScore": 1 });

module.exports = mongoose.model("AIFeedbackReport", AIFeedbackReportSchema);
