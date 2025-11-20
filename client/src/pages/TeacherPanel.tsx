import type {
  DistributionBucket,
  CriterionStat,
} from "../services/analyticsApi";
import CourseProgressPanel from "../components/analytics/CourseProgressPanel";
import ScoreDistributionChart from "../components/analytics/ScoreDistributionChart";
import StudentScoresChart from "../components/analytics/StudentScoresChart";
import CohortSummaryPanel from "../components/analytics/CohortSummaryPanel";
import CriteriaAveragesTable from "../components/analytics/CriteriaAveragesTable";
import IndividualStudentAnalysis from "../components/analytics/IndividualStudentAnalysis";
import ReportAIErrorModal from "../components/ReportAIErrorModal";
import { useEffect, useState, useMemo, memo } from "react";
import { exportEvaluationToCSV } from "./TeacherPanelExports";
import {
  getCourseProgress,
  getCohortAnalytics,
  type CourseProgress,
  type CohortAnalytics,
} from "../services/analyticsApi";
import "../pages/styles/RegisterStyle.css";
import "../pages/styles/TeacherPanel.css";
import "../pages/styles/TeacherPanelForm.css";
import logoDuoc from "../assets/logo-duoc.png";
import coeviaWhite from "../assets/COEVIA_LOGO_BLANCO.png";
import Sidebar from "../components/Sidebar";
import { useNavigate } from "react-router-dom";

// Student row component for reusability
const StudentRow = memo(function StudentRow({
  student,
  isLast,
  bulkCourseMode,
  bulkCourseSelected,
  setBulkCourseSelected,
  removeStudentFromCourse,
}: {
  student: any;
  isLast: boolean;
  bulkCourseMode: boolean;
  bulkCourseSelected: Record<string, boolean>;
  setBulkCourseSelected: React.Dispatch<
    React.SetStateAction<Record<string, boolean>>
  >;
  removeStudentFromCourse: (studentId: string) => void;
}) {
  return (
    <div
      style={{
        padding: "12px",
        borderBottom: isLast ? "none" : "1px solid var(--border)",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {bulkCourseMode && (
          <input
            type="checkbox"
            checked={!!bulkCourseSelected[student._id]}
            onChange={(e) => {
              setBulkCourseSelected((prev) => ({
                ...prev,
                [student._id]: e.target.checked,
              }));
            }}
          />
        )}
        <div style={{ display: "flex", flexDirection: "column" }}>
          <span style={{ fontWeight: 600 }}>
            {student.nombre} {student.apellido}
          </span>
          <span
            style={{
              fontSize: 13,
              color: "var(--text-light)",
              marginTop: 2,
            }}
          >
            {student.correo} {student.rut && `| RUT: ${student.rut}`}
          </span>
        </div>
      </div>
      <button
        className="ghost"
        disabled={bulkCourseMode}
        onClick={() => removeStudentFromCourse(student._id)}
        style={{
          padding: "6px 12px",
          fontSize: "13px",
          color: "var(--error-color, #ef4444)",
        }}
      >
        Remover
      </button>
    </div>
  );
});

// Small component to trigger analysis of a material
const PromptAnalyzer = memo(function PromptAnalyzer({
  material,
  courseId,
  onDone,
}: {
  material: any;
  courseId: string;
  onDone?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const token = localStorage.getItem("token");

  async function runAnalyze() {
    if (!courseId) return;
    setLoading(true);
    try {
      // fetch materials to find index
      const resM = await fetch(
        `http://localhost:4000/api/courses/${courseId}/materials`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const mats = await resM.json();
      const foundIndex = (mats || []).findIndex(
        (x: any) =>
          String(x.createdAt) === String(material.createdAt) ||
          x.evaluationUrl?.endsWith("/" + material.evaluation) ||
          x.rubricUrl?.endsWith("/" + material.rubric)
      );
      if (foundIndex === -1)
        throw new Error("Material no encontrado en el servidor");

      const resp = await fetch(
        `http://localhost:4000/api/courses/${courseId}/materials/${foundIndex}/analyze`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ prompt }),
        }
      );
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.message || "Error al analizar");
      }
      setOpen(false);
      if (onDone) await onDone();
    } catch (e: any) {
      alert("Error: " + (e && (e.message || e)));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      {open ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Prompt para reanalizar (vacío -> prompt por defecto)"
            style={{ width: "100%", minHeight: 80 }}
          />
          <div style={{ display: "flex", gap: 6 }}>
            <button className="primary" onClick={runAnalyze} disabled={loading}>
              {loading ? "Analizando..." : "Analizar"}
            </button>
            <button
              className="ghost"
              onClick={() => setOpen(false)}
              disabled={loading}
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button className="btn-link" onClick={() => setOpen(true)}>
          Analizar ahora
        </button>
      )}
    </div>
  );
});

export default function TeacherPanel() {
  // Navigation
  const navigate = useNavigate();

  // Component state
  const [courses, setCourses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [teacherName, setTeacherName] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState<any | null>(null);

  // Upload form state
  const [unit, setUnit] = useState("Unidad 1");
  const [evaluationName, setEvaluationName] = useState<string>("");
  // Autocomplete state for evaluation names
  const [evalNameQuery, setEvalNameQuery] = useState("");
  const [evalNameSuggestions, setEvalNameSuggestions] = useState<string[]>([]);
  const [showEvalNameDropdown, setShowEvalNameDropdown] = useState(false);
  const [fetchingEvalNames, setFetchingEvalNames] = useState(false);
  const [evaluationFile, setEvaluationFile] = useState<File | null>(null);
  const [rubricFile, setRubricFile] = useState<File | null>(null);
  const [aiPrompt, setAiPrompt] = useState<string>("");
  // New: section selection for materials
  const [sectionCode, setSectionCode] = useState<string>("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  // Key to force file input reset when clearing form
  const [fileInputKey, setFileInputKey] = useState(0);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalContent, setModalContent] = useState<any>(null);
  const [modalMaterial, setModalMaterial] = useState<any>(null);
  // modalOpenMode: 'upload' when opened right after an upload (auto-extract context),
  // 'view' when opened from history/view-analysis (do not auto-extract)
  const [modalOpenMode, setModalOpenMode] = useState<"upload" | "view" | null>(
    null
  );
  const [showRubricDetails, setShowRubricDetails] = useState(false);
  const [contextLoading, setContextLoading] = useState(false);
  const [approving, setApproving] = useState(false);
  const [startingEval, setStartingEval] = useState(false);
  const [editedContextJson, setEditedContextJson] = useState<string>("");
  const [rubricParsing, setRubricParsing] = useState(false);
  const [approvingRubric, setApprovingRubric] = useState(false);

  // Teacher override state
  const [editingOverride, setEditingOverride] = useState(false);
  const [overrideFinalScore, setOverrideFinalScore] = useState<string>("");
  const [overrideFeedback, setOverrideFeedback] = useState<string>("");
  const [overrideSummary, setOverrideSummary] = useState<string>("");
  const [overrideStrengths, setOverrideStrengths] = useState<string>("");
  const [overrideWeaknesses, setOverrideWeaknesses] = useState<string>("");
  const [overrideSuggestions, setOverrideSuggestions] = useState<string>("");
  const [savingOverride, setSavingOverride] = useState(false);

  // AI Error Report state
  const [reportAIModalOpen, setReportAIModalOpen] = useState(false);

  // My Reports state
  const [myReports, setMyReports] = useState<any[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsFilter, setReportsFilter] = useState<string>("all"); // all, pending, under_review, resolved, dismissed
  const [reportStats, setReportStats] = useState<any>(null);

  // Status management state
  const [currentStatus, setCurrentStatus] = useState<string>("pending_review");
  const [publishing, setPublishing] = useState(false);
  // Bulk removal state for section students
  const [bulkRemoveSection, setBulkRemoveSection] = useState<string | null>(
    null
  );
  const [bulkSelected, setBulkSelected] = useState<Record<string, boolean>>({});
  const [bulkRemoving, setBulkRemoving] = useState(false);
  // Bulk removal state for course-level students
  const [bulkCourseMode, setBulkCourseMode] = useState(false);
  const [bulkCourseSelected, setBulkCourseSelected] = useState<
    Record<string, boolean>
  >({});
  const [bulkCourseRemoving, setBulkCourseRemoving] = useState(false);

  // Compute a final grade to display in the sidebar.
  // Logic:
  // - If parsed.finalScore exists and is numeric, use it (assumed 0.1-7.0 scale)
  // - Else if parsed.scorePercent exists (0-100), map linearly to 1.0-7.0 using Chilean formula
  // - Else if parsed.score exists (0-100), map linearly to 1.0-7.0
  // - Else if parsed.items with evaluationAssessment exist, calculate average and map
  // - Passing threshold: 4.0
  const gradeInfo = useMemo(() => {
    // Check for teacher override first
    if (modalMaterial?.teacherOverride?.finalScore != null) {
      const grade = modalMaterial.teacherOverride.finalScore;
      const passing = grade >= 4.0;
      return { grade, source: "Editado por docente", passing };
    }

    const parsed =
      modalContent && modalContent.parsed ? modalContent.parsed : null;
    if (!parsed) return null;
    let grade: number | null = null;
    let source = null as string | null;
    if (typeof parsed.finalScore === "number") {
      grade = parsed.finalScore;
      source = "finalScore";
    } else if (typeof parsed.scorePercent === "number") {
      // Use Chilean grading formula: 1.0 + (scorePercent / 100) * 6.0
      grade = 1.0 + (parsed.scorePercent / 100) * 6.0;
      source = "scorePercent";
    } else if (typeof parsed.score === "number") {
      // map 0-100 -> 1.0-7.0 using formula
      grade = 1.0 + (parsed.score / 100) * 6.0;
      source = "score";
    } else if (Array.isArray(parsed.items) && parsed.items.length > 0) {
      // Try evaluationAssessment first (new format), then score (old format)
      const vals = parsed.items
        .map((it: any) =>
          typeof it.evaluationAssessment === "number"
            ? it.evaluationAssessment
            : typeof it.score === "number"
            ? it.score
            : null
        )
        .filter((v: any) => v != null);
      if (vals.length > 0) {
        const avg =
          vals.reduce((a: number, b: number) => a + b, 0) / vals.length;
        // evaluationAssessment is always 0-100 scale, apply formula
        grade = 1.0 + (avg / 100) * 6.0;
        source = "itemsAvg";
      }
    }
    const passing = grade != null ? grade >= 4.0 : null;
    return { grade, source, passing };
  }, [modalContent, modalMaterial]);

  // Fetch courses on mount
  useEffect(() => {
    const token = localStorage.getItem("token");
    const userId = localStorage.getItem("userId");
    if (!token || !userId) {
      setLoading(false);
      return;
    }
    fetch(`http://localhost:4000/api/courses?teacher=${userId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((list) => {
        setCourses(list || []);
        // Try to derive teacher name from first course
        if (list && list.length > 0 && list[0].teacher) {
          setTeacherName(list[0].teacher.name || null);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("userId");
    // remove any stored profile info as well
    localStorage.removeItem("userPerfil");
    // application login route is mounted at '/' (LoginPage). Navigate there.
    navigate("/");
  };

  // Helper function to reset the upload form completely
  const resetUploadForm = () => {
    setUnit("Unidad 1");
    setEvaluationName("");
    setEvalNameQuery("");
    setEvalNameSuggestions([]);
    setEvaluationFile(null);
    setRubricFile(null);
    setAiPrompt("");
    setUploadProgress(0);
    setUploadError(null);
    // Increment key to force file inputs to reset visually
    setFileInputKey((prev) => prev + 1);
  };

  async function loadMaterials(courseId: string) {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(
        `http://localhost:4000/api/courses/${courseId}/materials`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) return [];
      const data = await res.json();
      // Helper to build display name with students (only if published)
      const buildDisplayName = (m: any) => {
        const base =
          m.evaluationName || m.unit || `Evaluación #${(m.index ?? 0) + 1}`;
        if (m.status !== "published") return base;
        const students = Array.isArray(m.publishedToStudents)
          ? m.publishedToStudents
          : [];
        if (!students.length) return base; // no appended names if none targeted
        // Build list of full names
        const names = students
          .map((s: any) => {
            if (!s) return null;
            if (typeof s === "object") {
              const full = `${s.nombre || ""} ${s.apellido || ""}`.trim();
              return full || null;
            }
            return null;
          })
          .filter(Boolean) as string[];
        if (!names.length) return base;
        if (names.length === 1) return `${base} — ${names[0]}`;
        // If many, show first + count remainder
        return `${base} — ${names[0]} +${names.length - 1}`;
      };

      // Normalize materials adding fallback evaluationName if missing and displayEvaluationName for UI
      const enriched = (data || []).map((m: any) => {
        const evalName =
          m.evaluationName || m.unit || `Evaluación #${(m.index ?? 0) + 1}`;
        return {
          ...m,
          evaluationName: evalName,
          displayEvaluationName: buildDisplayName({
            ...m,
            evaluationName: evalName,
          }),
        };
      });
      setMaterials(enriched);
      return data || [];
    } catch (err) {
      console.error(err);
      setMaterials([]);
      return [];
    }
  }

  // Debounced fetch of evaluation name suggestions
  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!selectedCourse) return;
      const q = evalNameQuery.trim();
      if (q.length < 2) {
        setEvalNameSuggestions([]);
        return;
      }
      setFetchingEvalNames(true);
      try {
        const token = localStorage.getItem("token") || "";
        const res = await fetch(
          `http://localhost:4000/api/courses/${
            selectedCourse._id
          }/evaluations/suggest?q=${encodeURIComponent(q)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok) {
          setEvalNameSuggestions([]);
          return;
        }
        const list = await res.json();
        if (active) setEvalNameSuggestions(list || []);
      } catch (e) {
        if (active) setEvalNameSuggestions([]);
      } finally {
        if (active) setFetchingEvalNames(false);
      }
    };
    const handle = setTimeout(run, 250); // debounce 250ms
    return () => {
      active = false;
      clearTimeout(handle);
    };
  }, [evalNameQuery, selectedCourse]);

  // Helper: find the material index on server by matching uploaded filenames or createdAt
  async function findMaterialIndexOnServer(material: any) {
    if (!selectedCourse) throw new Error("No course selected");
    const token = localStorage.getItem("token");
    const resM = await fetch(
      `http://localhost:4000/api/courses/${selectedCourse._id}/materials`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const mats = await resM.json();
    const foundIndex = (mats || []).findIndex(
      (x: any) =>
        String(x.createdAt) === String(material.createdAt) ||
        x.evaluationUrl?.endsWith("/" + material.evaluation) ||
        x.rubricUrl?.endsWith("/" + material.rubric)
    );
    return { foundIndex, mats };
  }

  // Reload course data from server
  async function reloadCourse() {
    if (!selectedCourse) return;
    try {
      const token = localStorage.getItem("token");
      const userId = localStorage.getItem("userId");

      console.log("[RELOAD] Fetching courses for user:", userId);
      // Reload all courses
      const resp = await fetch(
        `http://localhost:4000/api/courses?teacher=${userId}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (resp.ok) {
        const courses = await resp.json();
        console.log("[RELOAD] Received courses:", courses.length);
        const updatedCourse = courses.find(
          (c: any) => c._id === selectedCourse._id
        );
        console.log("[RELOAD] Updated course found:", !!updatedCourse);
        if (updatedCourse) {
          console.log(
            "[RELOAD] Updated course materials:",
            updatedCourse.materials?.length
          );
          setSelectedCourse(updatedCourse);
          setMaterials(updatedCourse.materials || []);

          // If modal is open, update the modal material with fresh data
          if (modalMaterial) {
            console.log("[RELOAD] Looking for updated material...");
            const updatedMaterial = (updatedCourse.materials || []).find(
              (m: any) =>
                String(m.createdAt) === String(modalMaterial.createdAt) ||
                m.evaluation === modalMaterial.evaluation
            );
            console.log("[RELOAD] Updated material found:", !!updatedMaterial);
            if (updatedMaterial) {
              console.log(
                "[RELOAD] Updated material status:",
                updatedMaterial.status
              );
              console.log(
                "[RELOAD] Updated material publishedToStudents:",
                updatedMaterial.publishedToStudents
              );
              setModalMaterial(updatedMaterial);
              setCurrentStatus(updatedMaterial.status || "pending_review");
            }
          }
        }
      } else {
        console.log("[RELOAD] Failed to fetch courses:", resp.status);
      }
    } catch (err) {
      console.error("[RELOAD] Error reloading course:", err);
    }
  }

  async function runContextExtractForModal() {
    if (!modalMaterial) return;
    setContextLoading(true);
    try {
      const token = localStorage.getItem("token");
      const { foundIndex } = await findMaterialIndexOnServer(modalMaterial);
      if (foundIndex === -1)
        throw new Error("Material no encontrado en el servidor");
      const resp = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/materials/${foundIndex}/context`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({}),
        }
      );
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.message || "Error al extraer contexto");
      }
      const payload = await resp.json();
      const ctx = payload && payload.context ? payload.context : null;
      setModalContent((prev: any) => ({ ...(prev || {}), context: ctx }));
      setModalMaterial((m: any) => ({
        ...(m || {}),
        aiResult: { ...(m.aiResult || {}), context: ctx },
      }));
      setEditedContextJson(
        ctx && ctx.parsed ? JSON.stringify(ctx.parsed, null, 2) : ""
      );
    } catch (err: any) {
      alert("Error: " + (err && (err.message || err)));
    } finally {
      setContextLoading(false);
    }
  }

  async function approveContextForModal(useEdited = false) {
    if (!modalMaterial) return;
    setApproving(true);
    try {
      const token = localStorage.getItem("token");
      const { foundIndex } = await findMaterialIndexOnServer(modalMaterial);
      if (foundIndex === -1)
        throw new Error("Material no encontrado en el servidor");
      const body =
        useEdited && editedContextJson
          ? { context: JSON.parse(editedContextJson) }
          : {};
      const resp = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/materials/${foundIndex}/context/approve`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
        }
      );
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.message || "Error al aprobar contexto");
      }
      const payload = await resp.json();
      const approved =
        payload && payload.contextApproved ? payload.contextApproved : null;
      // update local state
      setModalMaterial((m: any) => ({
        ...(m || {}),
        aiResult: { ...(m.aiResult || {}), contextApproved: approved },
      }));
      setModalContent((prev: any) => ({
        ...(prev || {}),
        contextApproved: approved,
      }));
      alert("Contexto aprobado");
    } catch (err: any) {
      alert("Error: " + (err && (err.message || err)));
    } finally {
      setApproving(false);
    }
  }

  async function runRubricParseForModal() {
    if (!modalMaterial) return;
    setRubricParsing(true);
    try {
      const token = localStorage.getItem("token");
      const { foundIndex } = await findMaterialIndexOnServer(modalMaterial);
      if (foundIndex === -1)
        throw new Error("Material no encontrado en el servidor");
      const resp = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/materials/${foundIndex}/rubric/parse`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.message || "Error al parsear rúbrica");
      }
      const payload = await resp.json();
      const parsed = payload && payload.rubric ? payload.rubric : null;
      setModalMaterial((m: any) => ({
        ...(m || {}),
        aiResult: { ...(m?.aiResult || {}), rubricParsed: parsed },
      }));
      setModalContent((prev: any) => ({
        ...(prev || {}),
        rubricParsed: parsed,
      }));
      alert("Rúbrica parseada");
    } catch (err: any) {
      alert("Error: " + (err && (err.message || err)));
    } finally {
      setRubricParsing(false);
    }
  }

  async function approveRubricForModal() {
    if (!modalMaterial) return;
    setApprovingRubric(true);
    try {
      const token = localStorage.getItem("token");
      const { foundIndex } = await findMaterialIndexOnServer(modalMaterial);
      if (foundIndex === -1)
        throw new Error("Material no encontrado en el servidor");
      // For now, we approve whatever was parsed; editing UI can be added later
      const body: any = {};
      const resp = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/materials/${foundIndex}/rubric/approve`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
        }
      );
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.message || "Error al aprobar rúbrica");
      }
      const payload = await resp.json();
      const approved =
        payload && payload.rubricApproved ? payload.rubricApproved : null;
      setModalMaterial((m: any) => ({
        ...(m || {}),
        aiResult: { ...(m?.aiResult || {}), rubricApproved: approved },
      }));
      setModalContent((prev: any) => ({
        ...(prev || {}),
        rubricApproved: approved,
      }));
      alert("Rúbrica aprobada");
    } catch (err: any) {
      alert("Error: " + (err && (err.message || err)));
    } finally {
      setApprovingRubric(false);
    }
  }

  async function startFinalEvaluationForModal() {
    if (!modalMaterial) return;
    setStartingEval(true);
    try {
      const token = localStorage.getItem("token");
      const { foundIndex } = await findMaterialIndexOnServer(modalMaterial);
      if (foundIndex === -1)
        throw new Error("Material no encontrado en el servidor");
      const resp = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/materials/${foundIndex}/analyze`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({}),
        }
      );
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.message || "Error al ejecutar evaluación final");
      }
      // reload materials and update modal with new aiResult
      const startTime = Date.now();
      const POLL_INTERVAL = 3000; // Check every 3 seconds
      const MAX_WAIT = 120000; // Wait for up to 2 minutes
      let updated = null;

      while (Date.now() - startTime < MAX_WAIT) {
        await new Promise((r) => setTimeout(r, POLL_INTERVAL));
        const fresh = await loadMaterials(selectedCourse._id);
        const found = (fresh || [])[foundIndex];
        // Check if the analysis has a final score, which indicates completion
        if (
          found &&
          found.aiResult &&
          found.aiResult.parsed &&
          typeof found.aiResult.parsed.finalScore === "number"
        ) {
          updated = found;
          break;
        }
      }

      if (updated && updated.aiResult) {
        setModalMaterial(updated);
        setModalContent(updated.aiResult);
        alert("Evaluación final completada");
      } else {
        alert(
          "La evaluación se disparó pero el resultado aún no está listo. Revisa en unos segundos."
        );
      }
    } catch (err: any) {
      alert("Error: " + (err && (err.message || err)));
    } finally {
      setStartingEval(false);
    }
  }

  // Open override editor and populate with current values
  function openOverrideEditor() {
    if (!modalMaterial) return;

    // Prefer teacher override values, fallback to AI values
    const override = modalMaterial.teacherOverride || {};
    const aiParsed = modalMaterial.aiResult?.parsed || {};

    setOverrideFinalScore(
      override.finalScore?.toString() ||
        aiParsed.finalScore?.toString() ||
        gradeInfo?.grade?.toFixed(2) ||
        ""
    );
    setOverrideSummary(override.summary || aiParsed.summary || "");
    setOverrideStrengths(
      override.strengths
        ? Array.isArray(override.strengths)
          ? override.strengths.join("\n")
          : override.strengths
        : aiParsed.strengths
        ? aiParsed.strengths.join("\n")
        : ""
    );
    setOverrideWeaknesses(
      override.weaknesses
        ? Array.isArray(override.weaknesses)
          ? override.weaknesses.join("\n")
          : override.weaknesses
        : aiParsed.weaknesses
        ? aiParsed.weaknesses.join("\n")
        : ""
    );
    setOverrideSuggestions(
      override.suggestions
        ? Array.isArray(override.suggestions)
          ? override.suggestions.join("\n")
          : override.suggestions
        : aiParsed.suggestions
        ? aiParsed.suggestions.join("\n")
        : ""
    );
    setOverrideFeedback(override.feedback || "");

    setEditingOverride(true);
  }

  async function saveTeacherOverride() {
    if (!modalMaterial) return;
    setSavingOverride(true);
    try {
      const token = localStorage.getItem("token");
      const { foundIndex } = await findMaterialIndexOnServer(modalMaterial);
      if (foundIndex === -1)
        throw new Error("Material no encontrado en el servidor");

      const body: any = {};

      // Parse finalScore
      const scoreNum = parseFloat(overrideFinalScore);
      if (!isNaN(scoreNum) && scoreNum >= 1.0 && scoreNum <= 7.0) {
        body.finalScore = scoreNum;
      }

      // Add text fields
      if (overrideSummary.trim()) body.summary = overrideSummary.trim();
      if (overrideFeedback.trim()) body.feedback = overrideFeedback.trim();

      // Parse arrays from newline-separated strings
      if (overrideStrengths.trim()) {
        body.strengths = overrideStrengths
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean);
      }
      if (overrideWeaknesses.trim()) {
        body.weaknesses = overrideWeaknesses
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean);
      }
      if (overrideSuggestions.trim()) {
        body.suggestions = overrideSuggestions
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean);
      }

      const resp = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/materials/${foundIndex}/override`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
        }
      );

      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.message || "Error al guardar override");
      }

      const payload = await resp.json();

      // Update local state
      setModalMaterial((m: any) => ({
        ...m,
        teacherOverride: payload.teacherOverride,
      }));

      setEditingOverride(false);
      alert("Cambios guardados correctamente");
    } catch (err: any) {
      alert("Error: " + (err && (err.message || err)));
    } finally {
      setSavingOverride(false);
    }
  }

  // Toggle student selection for publishing
  const toggleStudentSelection = (studentId: string) => {
    setSelectedStudentsForPublish((prev) =>
      prev.includes(studentId)
        ? prev.filter((id) => id !== studentId)
        : [...prev, studentId]
    );
  };

  async function publishToStudent() {
    if (!modalMaterial) return;

    // Validate student selection
    if (selectedStudentsForPublish.length === 0) {
      alert(
        "Debes seleccionar al menos un estudiante para publicar la evaluación"
      );
      return;
    }

    if (
      !confirm(
        `¿Publicar esta evaluación a ${selectedStudentsForPublish.length} estudiante(s)?`
      )
    )
      return;

    setPublishing(true);
    try {
      const token = localStorage.getItem("token");
      const { foundIndex } = await findMaterialIndexOnServer(modalMaterial);
      if (foundIndex === -1)
        throw new Error("Material no encontrado en el servidor");

      const resp = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/materials/${foundIndex}/publish`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            studentIds: selectedStudentsForPublish,
          }),
        }
      );

      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.message || "Error al publicar");
      }

      const payload = await resp.json();
      console.log("[PUBLISH FRONTEND] Received payload:", payload);

      // Update local state
      setModalMaterial((m: any) => ({
        ...m,
        status: payload.status,
        publishedAt: payload.publishedAt,
        publishedToStudents: payload.publishedToStudents,
      }));
      setCurrentStatus(payload.status);

      console.log("[PUBLISH FRONTEND] About to reload course...");
      // Reload the course from server to ensure fresh data
      await reloadCourse();
      console.log("[PUBLISH FRONTEND] Course reloaded");

      alert(
        "Evaluación publicada correctamente a los estudiantes seleccionados"
      );
    } catch (err: any) {
      console.error("[PUBLISH FRONTEND] Error:", err);
      alert("Error: " + (err && (err.message || err)));
    } finally {
      setPublishing(false);
    }
  }

  async function updateStatus(newStatus: string) {
    if (!modalMaterial) return;

    try {
      const token = localStorage.getItem("token");
      const { foundIndex } = await findMaterialIndexOnServer(modalMaterial);
      if (foundIndex === -1)
        throw new Error("Material no encontrado en el servidor");

      const resp = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/materials/${foundIndex}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ status: newStatus }),
        }
      );

      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(d.message || "Error al actualizar estado");
      }

      const payload = await resp.json();

      // Update local state
      setModalMaterial((m: any) => ({
        ...m,
        status: payload.status,
      }));
      setCurrentStatus(payload.status);
    } catch (err: any) {
      alert("Error: " + (err && (err.message || err)));
    }
  }

  // Auto-run context extraction when modal opens (but only for upload flows)
  useEffect(() => {
    // Only auto-run extraction for fresh uploads. If modal is in 'view' mode
    // or the analysis already has a finalScore, do NOT auto-extract.
    if (
      modalOpen &&
      modalOpenMode === "upload" &&
      modalMaterial &&
      modalContent &&
      !modalContent.context &&
      !modalContent.contextApproved &&
      !contextLoading &&
      !(
        modalContent.parsed &&
        typeof modalContent.parsed.finalScore === "number"
      )
    ) {
      // run extraction automatically so teacher sees detected context and can approve
      runContextExtractForModal();
    }
  }, [modalOpen, modalOpenMode, modalMaterial, modalContent, contextLoading]);

  const handleUpload = async () => {
    if (!selectedCourse || !evaluationFile || !rubricFile) {
      setUploadError("Por favor selecciona curso, evaluación y rúbrica.");
      return;
    }
    // If the course has sections defined, require section selection
    const hasSections =
      Array.isArray(selectedCourse.sections) &&
      selectedCourse.sections.length > 0;
    if (hasSections && !sectionCode) {
      setUploadError("Selecciona una sección antes de subir la evaluación.");
      return;
    }
    setUploading(true);
    setUploadError(null);
    setUploadProgress(0);

    try {
      const token = localStorage.getItem("token");
      const formData = new FormData();
      formData.append("unit", unit);
      if (evaluationName.trim())
        formData.append("evaluationName", evaluationName.trim());
      formData.append("evaluation", evaluationFile);
      formData.append("rubric", rubricFile);
      if (aiPrompt.trim()) formData.append("aiPrompt", aiPrompt.trim());
      if (sectionCode) formData.append("sectionCode", sectionCode);

      // Use XHR to track upload progress
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.upload.addEventListener("progress", (e) => {
          if (e.lengthComputable) {
            const pct = Math.round((e.loaded / e.total) * 100);
            setUploadProgress(pct);
          }
        });
        xhr.addEventListener("load", () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            try {
              const errData = JSON.parse(xhr.responseText);
              reject(new Error(errData.message || "Error al subir"));
            } catch {
              reject(new Error("Error al subir"));
            }
          }
        });
        xhr.addEventListener("error", () => reject(new Error("Error de red")));
        xhr.open(
          "POST",
          `http://localhost:4000/api/courses/${selectedCourse._id}/materials`
        );
        xhr.setRequestHeader("Authorization", `Bearer ${token}`);
        xhr.send(formData);
      });

      // Immediately open the modal with the most recent material so the teacher
      // can extract/approve context without waiting for the final analysis.
      const finalMats = await loadMaterials(selectedCourse._id);
      const recent = (finalMats || [])
        .filter((m: any) => m.unit === unit)
        .sort(
          (a: any, b: any) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )[0];

      // Clear form and stop spinner
      resetUploadForm();
      setUploading(false);

      if (recent) {
        // Open modal right away in 'upload' mode so teacher can extract/approve context
        setModalOpenMode("upload");
        setModalContent(recent.aiResult || {});
        setModalMaterial(recent);
        setModalOpen(true);
        // Inform teacher that analysis may still be running
        alert(
          "Material subido. El análisis final puede tardar; extrae y aprueba el contexto mientras tanto."
        );

        // Start background polling to update modal once analysis completes
        (async () => {
          const startTime = Date.now();
          const POLL_INTERVAL = 2000;
          const MAX_WAIT = 120000;
          let uploadedMaterial: any = null;

          while (Date.now() - startTime < MAX_WAIT) {
            await new Promise((r) => setTimeout(r, POLL_INTERVAL));
            const freshMats = await loadMaterials(selectedCourse._id);
            // Find the most recent material for this unit
            const candidate = freshMats
              .filter((m: any) => m.unit === unit)
              .sort(
                (a: any, b: any) =>
                  new Date(b.createdAt).getTime() -
                  new Date(a.createdAt).getTime()
              )[0];
            if (candidate && candidate.aiResult && candidate.aiResult.ok) {
              uploadedMaterial = candidate;
              break;
            }
          }

          if (uploadedMaterial && uploadedMaterial.aiResult) {
            // Update modal with completed analysis and switch modal into 'view'
            // mode so we don't re-run context extraction automatically.
            setModalContent(uploadedMaterial.aiResult);
            setModalMaterial(uploadedMaterial);
            setModalOpenMode("view");
            alert("✅ Análisis final completado");
          }
        })();
      } else {
        // Fallback: no recent material found
        alert(
          "Material subido, pero no se pudo localizar el material en el servidor. Revisa el historial en unos momentos."
        );
      }
    } catch (err: any) {
      setUploadError(err.message || "Error desconocido");
      setUploading(false);
    }
  };

  const [materials, setMaterials] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<
    "upload" | "history" | "students" | "analytics" | "myReports"
  >("upload");

  // --- Analytics state ---
  const [progressData, setProgressData] = useState<CourseProgress | null>(null);
  const [cohortData, setCohortData] = useState<CohortAnalytics | null>(null);
  const [progressLoading, setProgressLoading] = useState(false);
  // Deprecated unit filter (replaced by explicit evaluation selector)
  const [selectedEvalIndex, setSelectedEvalIndex] = useState<number | null>(
    null
  );
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);

  // Cohort analytics controls
  const [analyticsEvalName, setAnalyticsEvalName] = useState<string>("");
  const [analyticsSection, setAnalyticsSection] = useState<string>("");
  const [availableEvalNames, setAvailableEvalNames] = useState<string[]>([]);
  const [cohortLoading, setCohortLoading] = useState(false);

  // Fetch course progress analytics
  async function fetchCourseProgress() {
    if (!selectedCourse) return;
    try {
      setProgressLoading(true);
      setAnalyticsError(null);
      const token = localStorage.getItem("token") || "";
      const data = await getCourseProgress(selectedCourse._id, token);
      setProgressData(data);
    } catch (err: any) {
      setAnalyticsError(err?.message || "Error al cargar progreso del curso");
    } finally {
      setProgressLoading(false);
    }
  }

  // Fetch my AI feedback reports
  async function fetchMyReports() {
    try {
      setReportsLoading(true);
      const token = localStorage.getItem("token") || "";

      // Build query params
      const params = new URLSearchParams();
      if (reportsFilter !== "all") {
        params.append("status", reportsFilter);
      }
      if (selectedCourse) {
        params.append("courseId", selectedCourse._id);
      }

      const queryString = params.toString();
      const url = `http://localhost:4000/api/ai-feedback-reports/my-reports${
        queryString ? `?${queryString}` : ""
      }`;

      console.log("[fetchMyReports] Fetching from:", url);
      console.log("[fetchMyReports] Filter:", reportsFilter);
      console.log("[fetchMyReports] Course:", selectedCourse?._id);

      const [reportsRes, statsRes] = await Promise.all([
        fetch(url, { headers: { Authorization: `Bearer ${token}` } }),
        fetch("http://localhost:4000/api/ai-feedback-reports/stats/summary", {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      console.log(
        "[fetchMyReports] Reports response status:",
        reportsRes.status
      );
      console.log("[fetchMyReports] Stats response status:", statsRes.status);

      if (reportsRes.ok) {
        const data = await reportsRes.json();
        console.log("[fetchMyReports] Reports data:", data);
        // The endpoint returns { reports, totalCount, hasMore }, extract the reports array
        const reportsList = data.reports || data;
        setMyReports(Array.isArray(reportsList) ? reportsList : []);
      } else {
        const errorText = await reportsRes.text();
        console.error(
          "[fetchMyReports] Reports error:",
          reportsRes.status,
          errorText
        );
        setMyReports([]);
      }

      if (statsRes.ok) {
        const stats = await statsRes.json();
        console.log("[fetchMyReports] Stats data:", stats);
        setReportStats(stats);
      } else {
        const errorText = await statsRes.text();
        console.error(
          "[fetchMyReports] Stats error:",
          statsRes.status,
          errorText
        );
      }
    } catch (err) {
      console.error("Error fetching reports:", err);
      setMyReports([]);
    } finally {
      setReportsLoading(false);
    }
  }

  // Auto-refresh progress when course changes while on analytics tab
  useEffect(() => {
    if (activeTab === "analytics" && selectedCourse) {
      void fetchCourseProgress();
    }
    // Reset evaluation data when course changes
    setCohortData(null);
    setAnalyticsEvalName("");
    setAnalyticsSection("");
    // Load evaluation name suggestions for cohort analytics
    (async () => {
      try {
        if (!selectedCourse) return;
        const token = localStorage.getItem("token") || "";
        const res = await fetch(
          `http://localhost:4000/api/courses/${selectedCourse._id}/evaluations/suggest`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (res.ok) {
          const list = await res.json();
          setAvailableEvalNames(Array.isArray(list) ? list : []);
        } else {
          setAvailableEvalNames([]);
        }
      } catch {
        setAvailableEvalNames([]);
      }
    })();
  }, [selectedCourse]);

  // Fetch reports when entering myReports tab or filter changes
  useEffect(() => {
    if (activeTab === "myReports") {
      void fetchMyReports();
    }
  }, [activeTab, reportsFilter, selectedCourse]);

  // Student management state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [addingStudent, setAddingStudent] = useState(false);

  // Section management state
  const [selectedSection, setSelectedSection] = useState<string | null>(null);
  const [newSectionCode, setNewSectionCode] = useState("");
  const [addingSection, setAddingSection] = useState(false);
  const [sectionsModalOpen, setSectionsModalOpen] = useState(false);
  // Section modal search (only students already in this course)
  const [sectionSearchQuery, setSectionSearchQuery] = useState("");
  const [sectionSearchResults, setSectionSearchResults] = useState<any[]>([]);
  const [sectionSearching, setSectionSearching] = useState(false);
  // Section Excel import state
  const [importSection, setImportSection] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<any | null>(null);
  const [importingExcel, setImportingExcel] = useState(false);
  const [confirmingImport, setConfirmingImport] = useState(false);

  // Selected students for publishing evaluation
  const [selectedStudentsForPublish, setSelectedStudentsForPublish] = useState<
    string[]
  >([]);

  // Initialize student selection when modal opens
  useEffect(() => {
    if (modalMaterial) {
      // If evaluation already has published students, pre-select them
      if (
        modalMaterial.publishedToStudents &&
        Array.isArray(modalMaterial.publishedToStudents)
      ) {
        const studentIds = modalMaterial.publishedToStudents.map((s: any) =>
          typeof s === "string" ? s : s._id
        );
        setSelectedStudentsForPublish(studentIds);
      } else {
        // Default: select all enrolled students
        if (selectedCourse?.students) {
          setSelectedStudentsForPublish(
            selectedCourse.students.map((s: any) => s._id)
          );
        }
      }
    } else {
      // Clear selection when modal closes
      setSelectedStudentsForPublish([]);
    }
  }, [modalMaterial, selectedCourse]);

  // Search for students
  const searchStudents = async (query: string) => {
    if (!query || query.trim().length < 2) {
      setSearchResults([]);
      return;
    }

    setSearching(true);
    const token = localStorage.getItem("token");
    try {
      const res = await fetch(
        `http://localhost:4000/api/users/search?q=${encodeURIComponent(query)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        const students = (await res.json()) || [];
        students.sort((a: any, b: any) => {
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
        setSearchResults(students);
      } else {
        setSearchResults([]);
      }
    } catch (err) {
      console.error("Error searching students:", err);
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  // Add student to current course
  const addStudentToCourse = async (studentId: string) => {
    if (!selectedCourse) return;

    setAddingStudent(true);
    const token = localStorage.getItem("token");
    try {
      const res = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/students`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ studentId }),
        }
      );

      const data = await res.json();
      if (res.ok) {
        // Update local course with new student list
        setSelectedCourse({
          ...selectedCourse,
          students: data.students,
        });
        // Update courses list
        setCourses((prev) =>
          prev.map((c) =>
            c._id === selectedCourse._id ? { ...c, students: data.students } : c
          )
        );
        alert("Estudiante agregado exitosamente");
        setSearchQuery("");
        setSearchResults([]);
      } else {
        alert(data.message || "Error al agregar estudiante");
      }
    } catch (err) {
      console.error("Error adding student:", err);
      alert("Error al agregar estudiante");
    } finally {
      setAddingStudent(false);
    }
  };

  // Remove student from current course
  const removeStudentFromCourse = async (studentId: string) => {
    if (!selectedCourse) return;

    if (
      !confirm("¿Estás seguro de que deseas remover este estudiante del curso?")
    ) {
      return;
    }

    const token = localStorage.getItem("token");
    try {
      const res = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/students/${studentId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const data = await res.json();
      if (res.ok) {
        // Update local course with new student list
        setSelectedCourse({
          ...selectedCourse,
          students: data.students,
        });
        // Update courses list
        setCourses((prev) =>
          prev.map((c) =>
            c._id === selectedCourse._id ? { ...c, students: data.students } : c
          )
        );
        alert("Estudiante removido exitosamente");
      } else {
        alert(data.message || "Error al remover estudiante");
      }
    } catch (err) {
      console.error("Error removing student:", err);
      alert("Error al remover estudiante");
    }
  };

  // ===== SECCIÓN MANAGEMENT FUNCTIONS =====

  // Add new section to course
  const addSection = async () => {
    if (!selectedCourse || !newSectionCode.trim()) return;

    // Validate format: 001-D or 001-V
    if (!/^\d{3}-[DV]$/.test(newSectionCode)) {
      alert("Formato inválido. Usa el formato: 001-D o 001-V");
      return;
    }

    setAddingSection(true);
    const token = localStorage.getItem("token");
    try {
      const res = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/sections`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ sectionCode: newSectionCode }),
        }
      );

      const data = await res.json();
      if (res.ok) {
        setSelectedCourse(data);
        setCourses((prev) =>
          prev.map((c) => (c._id === selectedCourse._id ? data : c))
        );
        setNewSectionCode("");
        alert("Sección agregada exitosamente");
      } else {
        alert(data.message || "Error al agregar sección");
      }
    } catch (err) {
      console.error("Error adding section:", err);
      alert("Error al agregar sección");
    } finally {
      setAddingSection(false);
    }
  };

  // Remove section from course
  const removeSection = async (sectionCode: string) => {
    if (!selectedCourse) return;

    if (
      !confirm(
        `¿Estás seguro de que deseas eliminar la sección ${sectionCode}? Todos los estudiantes serán desincritos de esta sección.`
      )
    ) {
      return;
    }

    const token = localStorage.getItem("token");
    try {
      const res = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/sections/${sectionCode}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const data = await res.json();
      if (res.ok) {
        setSelectedCourse(data);
        setCourses((prev) =>
          prev.map((c) => (c._id === selectedCourse._id ? data : c))
        );
        if (selectedSection === sectionCode) {
          setSelectedSection(null);
        }
        alert("Sección eliminada exitosamente");
      } else {
        alert(data.message || "Error al eliminar sección");
      }
    } catch (err) {
      console.error("Error removing section:", err);
      alert("Error al eliminar sección");
    }
  };

  // Add student to section
  const addStudentToSection = async (
    studentId: string,
    sectionCode: string
  ) => {
    if (!selectedCourse) return;

    const token = localStorage.getItem("token");
    try {
      const res = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/sections/${sectionCode}/students`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ studentId }),
        }
      );

      const data = await res.json();
      if (res.ok) {
        setSelectedCourse(data);
        setCourses((prev) =>
          prev.map((c) => (c._id === selectedCourse._id ? data : c))
        );
        alert("Estudiante agregado a la sección exitosamente");
      } else {
        alert(data.message || "Error al agregar estudiante a la sección");
      }
    } catch (err) {
      console.error("Error adding student to section:", err);
      alert("Error al agregar estudiante a la sección");
    }
  };

  // Remove student from section
  const removeStudentFromSection = async (
    studentId: string,
    sectionCode: string
  ) => {
    if (!selectedCourse) return;

    if (
      !confirm(
        "¿Estás seguro de que deseas remover este estudiante de la sección?"
      )
    ) {
      return;
    }

    const token = localStorage.getItem("token");
    try {
      const res = await fetch(
        `http://localhost:4000/api/courses/${selectedCourse._id}/sections/${sectionCode}/students/${studentId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const data = await res.json();
      if (res.ok) {
        setSelectedCourse(data);
        setCourses((prev) =>
          prev.map((c) => (c._id === selectedCourse._id ? data : c))
        );
        alert("Estudiante removido de la sección exitosamente");
      } else {
        alert(data.message || "Error al remover estudiante de la sección");
      }
    } catch (err) {
      console.error("Error removing student from section:", err);
      alert("Error al remover estudiante de la sección");
    }
  };

  // ===== END SECCIÓN MANAGEMENT =====

  // Search only within current course students for the sections modal
  const searchStudentsInCourse = (query: string) => {
    setSectionSearchQuery(query);
    if (!selectedCourse) {
      setSectionSearchResults([]);
      return;
    }
    const q = String(query || "")
      .trim()
      .toLowerCase();
    if (q.length < 2) {
      setSectionSearchResults([]);
      return;
    }
    setSectionSearching(true);
    try {
      const list = (selectedCourse.students || []).filter((s: any) => {
        const nombre = `${s.nombre || ""} ${s.apellido || ""}`.toLowerCase();
        const correo = String(s.correo || "").toLowerCase();
        const rut = String(s.rut || "").toLowerCase();
        return (
          nombre.includes(q) || correo.includes(q) || (rut && rut.includes(q))
        );
      });
      setSectionSearchResults(list);
    } finally {
      setSectionSearching(false);
    }
  };

  return (
    <div className="teacher-page">
      <div className="teacher-banner">
        <div className="banner-left">
          <img src={logoDuoc} alt="Duoc" className="banner-logo duoc" />
        </div>
        <div
          className="banner-center"
          style={{ backgroundImage: `url(${coeviaWhite})` }}
        />
        <div className="banner-right">
          <div className="user-info">
            <div className="teacher-name">{teacherName || "Docente"}</div>
            <div className="teacher-role">Panel de Profesor</div>
          </div>
          <div className="actions-menu">
            <button className="ghost" onClick={() => setMenuOpen((s) => !s)}>
              <span>⚙</span>
            </button>
            {menuOpen && (
              <div className="menu-dropdown">
                <div className="menu-item">Mostrar lista de estudiantes</div>
                <div
                  className="menu-item"
                  onClick={() => {
                    setSectionsModalOpen(true);
                    setMenuOpen(false);
                  }}
                >
                  Gestionar Secciones
                </div>
                <div className="menu-item" onClick={handleLogout}>
                  Cerrar sesión
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="teacher-layout">
        <Sidebar
          items={courses}
          activeId={selectedCourse?._id}
          onOpenSections={(sectionCode?: string) => {
            setSectionsModalOpen(true);
            if (sectionCode) setSelectedSection(sectionCode);
          }}
          onSelect={async (it: any) => {
            setSelectedCourse(it);
            await loadMaterials(it._id);
          }}
        />

        <main className="teacher-main">
          {loading ? (
            <p className="muted">Cargando...</p>
          ) : courses.length === 0 ? (
            <p className="muted">No tienes ramos asignados</p>
          ) : selectedCourse ? (
            <div>
              {/* Course header */}
              <div style={{ marginBottom: 32 }}>
                <h1
                  style={{
                    fontSize: 32,
                    fontWeight: 700,
                    margin: 0,
                    color: "var(--text-dark)",
                    letterSpacing: "-0.5px",
                  }}
                >
                  {selectedCourse.title}
                </h1>
                <div
                  style={{
                    fontSize: 14,
                    color: "var(--text-light)",
                    marginTop: 6,
                    fontWeight: 500,
                  }}
                >
                  {selectedCourse.students?.length || 0} estudiantes inscritos
                </div>
              </div>

              {/* Tabs */}
              <div className="tabs-container">
                <button
                  className={`tab ${activeTab === "upload" ? "active" : ""}`}
                  onClick={() => setActiveTab("upload")}
                >
                  Subir evaluación
                </button>
                <button
                  className={`tab ${activeTab === "history" ? "active" : ""}`}
                  onClick={() => setActiveTab("history")}
                >
                  Historial ({materials.length})
                </button>
                <button
                  className={`tab ${activeTab === "students" ? "active" : ""}`}
                  onClick={() => setActiveTab("students")}
                >
                  Gestionar Estudiantes ({selectedCourse.students?.length || 0})
                </button>
                <button
                  className={`tab ${activeTab === "analytics" ? "active" : ""}`}
                  onClick={() => {
                    setActiveTab("analytics");
                    // Lazy load analytics when first entering tab
                    if (selectedCourse && !progressData && !progressLoading) {
                      void fetchCourseProgress();
                    }
                  }}
                >
                  Analíticas
                </button>
                <button
                  className={`tab ${activeTab === "myReports" ? "active" : ""}`}
                  onClick={() => setActiveTab("myReports")}
                >
                  Mis Reportes
                </button>
              </div>

              {/* Tab content: Upload */}
              {activeTab === "upload" && (
                <div className="tab-content">
                  {/* Welcome section */}
                  <div className="welcome-card">
                    <div className="welcome-inner">
                      <h2>Subir evaluación</h2>
                      <p>
                        Sube evaluaciones y rúbricas para que sean procesadas
                        por la IA. Asegúrate de tener tus archivos en formato
                        PDF o DOCX.
                      </p>
                      <ul>
                        <li>Formato permitido: PDF o DOCX</li>
                        <li>Tamaño máximo: 10MB por archivo</li>
                      </ul>
                    </div>
                  </div>

                  {/* Upload form */}
                  <div className="upload-form-section">
                    <div className="form-group">
                      <label>
                        Nombre de la evaluación (visible en historial y
                        analíticas)
                      </label>
                      <div style={{ position: "relative" }}>
                        <input
                          type="text"
                          value={evaluationName}
                          onChange={(e) => {
                            const v = e.target.value;
                            setEvaluationName(v);
                            setEvalNameQuery(v);
                            setShowEvalNameDropdown(true);
                          }}
                          onFocus={() => {
                            if (evaluationName.trim().length >= 2)
                              setShowEvalNameDropdown(true);
                          }}
                          onBlur={() => {
                            // small delay to allow click selection
                            setTimeout(
                              () => setShowEvalNameDropdown(false),
                              150
                            );
                          }}
                          placeholder="Ej: Evaluación Diagnóstica, Proyecto Final - Parte 1"
                        />
                        {showEvalNameDropdown &&
                          evalNameSuggestions.length > 0 && (
                            <div
                              style={{
                                position: "absolute",
                                top: "100%",
                                left: 0,
                                right: 0,
                                background: "#fff",
                                border: "1px solid var(--border)",
                                borderRadius: 6,
                                zIndex: 20,
                                maxHeight: 220,
                                overflowY: "auto",
                                boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
                              }}
                            >
                              {evalNameSuggestions.map((s) => (
                                <div
                                  key={s}
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    setEvaluationName(s);
                                    setEvalNameQuery(s);
                                    setShowEvalNameDropdown(false);
                                  }}
                                  style={{
                                    padding: "8px 12px",
                                    cursor: "pointer",
                                    fontSize: 13,
                                    borderBottom: "1px solid var(--border)",
                                    background:
                                      s === evaluationName
                                        ? "var(--surface)"
                                        : "transparent",
                                  }}
                                >
                                  {s}
                                </div>
                              ))}
                            </div>
                          )}
                        {showEvalNameDropdown && fetchingEvalNames && (
                          <div
                            style={{
                              position: "absolute",
                              top: "100%",
                              left: 0,
                              right: 0,
                              background: "#fff",
                              border: "1px solid var(--border)",
                              borderRadius: 6,
                              zIndex: 20,
                              padding: 8,
                              fontSize: 12,
                              color: "var(--text-light)",
                            }}
                          >
                            Buscando...
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="form-group">
                      <label>Unidad</label>
                      <select
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                      >
                        <option>Unidad 1</option>
                        <option>Unidad 2</option>
                        <option>Unidad 3</option>
                        <option>Unidad 4</option>
                        <option>Unidad 5</option>
                      </select>
                    </div>

                    {selectedCourse?.sections &&
                      selectedCourse.sections.length > 0 && (
                        <div className="form-group">
                          <label>Sección del curso</label>
                          <select
                            value={sectionCode}
                            onChange={(e) => setSectionCode(e.target.value)}
                          >
                            <option value="">-- Selecciona sección --</option>
                            {selectedCourse.sections.map((s: any) => (
                              <option key={s.code} value={s.code}>
                                {s.code}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                    <div className="form-group">
                      <label>Archivo de evaluación (pdf/docx)</label>
                      <input
                        key={`eval-${fileInputKey}`}
                        type="file"
                        accept=".pdf,.doc,.docx"
                        onChange={(e) =>
                          setEvaluationFile(e.target.files?.[0] || null)
                        }
                      />
                    </div>

                    <div className="form-group">
                      <label>Rúbrica (pdf/docx)</label>
                      <input
                        key={`rubric-${fileInputKey}`}
                        type="file"
                        accept=".pdf,.doc,.docx"
                        onChange={(e) =>
                          setRubricFile(e.target.files?.[0] || null)
                        }
                      />
                    </div>

                    <div className="form-group">
                      <label>Prompt para la IA (opcional)</label>
                      <textarea
                        value={aiPrompt}
                        onChange={(e) => setAiPrompt(e.target.value)}
                        placeholder="Describe cómo debe evaluar la IA: criterios, peso, fuentes de verdad, formato de respuesta, etc."
                      />
                    </div>

                    <div className="form-actions">
                      <button
                        className="btn-primary"
                        onClick={handleUpload}
                        disabled={uploading}
                      >
                        {uploading ? "Subiendo..." : "Subir"}
                      </button>
                      <button
                        className="btn-secondary"
                        onClick={() => {
                          resetUploadForm();
                          setSelectedCourse(null);
                          setMaterials([]);
                        }}
                      >
                        Cerrar
                      </button>
                    </div>

                    {uploadError && (
                      <div className="error-message">{uploadError}</div>
                    )}

                    {uploading && (
                      <>
                        <div className="upload-progress-bar">
                          <span style={{ width: `${uploadProgress}%` }} />
                        </div>
                        <div className="upload-status">
                          Subiendo {uploadProgress}%
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Tab content: History */}
              {activeTab === "history" && (
                <div className="tab-content">
                  {/* History section */}
                  {materials.length > 0 ? (
                    <div className="history-section">
                      {/* Group materials by section then unit */}
                      {(() => {
                        const sectionGroups: Record<string, any[]> = {};
                        for (const m of materials) {
                          const s = m.sectionCode || "Sin sección";
                          if (!sectionGroups[s]) sectionGroups[s] = [];
                          sectionGroups[s].push(m);
                        }
                        return Object.keys(sectionGroups).map((sectionName) => {
                          const byUnit: Record<string, any[]> = {};
                          for (const m of sectionGroups[sectionName]) {
                            const u = m.unit || "Sin unidad";
                            if (!byUnit[u]) byUnit[u] = [];
                            byUnit[u].push(m);
                          }
                          return (
                            <div
                              key={sectionName}
                              className="history-section-group"
                            >
                              <h3 style={{ marginTop: 24 }}>{sectionName}</h3>
                              {Object.keys(byUnit).map((unitName) => (
                                <div
                                  key={unitName}
                                  className="history-unit-group"
                                >
                                  <h4>{unitName}</h4>
                                  <ul>
                                    {byUnit[unitName].map((m, idx) => (
                                      <li key={idx} className="history-item">
                                        <div className="history-item-content">
                                          <div className="history-item-info">
                                            <div className="history-item-links">
                                              {m.evaluationUrl && (
                                                <a
                                                  href={m.evaluationUrl}
                                                  target="_blank"
                                                  rel="noreferrer"
                                                >
                                                  Evaluación
                                                </a>
                                              )}
                                              {m.rubricUrl && (
                                                <a
                                                  href={m.rubricUrl}
                                                  target="_blank"
                                                  rel="noreferrer"
                                                >
                                                  Rúbrica
                                                </a>
                                              )}
                                              {m.evaluationName && (
                                                <span
                                                  className="history-item-eval-name"
                                                  style={{ fontWeight: 600 }}
                                                >
                                                  {m.displayEvaluationName ||
                                                    m.evaluationName}
                                                </span>
                                              )}
                                              <span className="history-item-date">
                                                {new Date(
                                                  m.createdAt
                                                ).toLocaleString()}
                                              </span>
                                            </div>
                                            {m.aiResult ? (
                                              <div className="history-item-ai">
                                                <div className="ai-status">
                                                  Análisis disponible
                                                </div>
                                                <button
                                                  className="btn-link"
                                                  onClick={() => {
                                                    setModalOpenMode("view");
                                                    setModalContent(m.aiResult);
                                                    setModalMaterial(m);
                                                    setCurrentStatus(
                                                      m.status ||
                                                        "pending_review"
                                                    );
                                                    setModalOpen(true);
                                                  }}
                                                >
                                                  Ver análisis
                                                </button>
                                              </div>
                                            ) : (
                                              <div className="history-item-no-ai">
                                                Sin análisis AI aún
                                              </div>
                                            )}
                                          </div>
                                          <div className="history-item-actions">
                                            <PromptAnalyzer
                                              material={m}
                                              courseId={selectedCourse?._id}
                                              onDone={async () => {
                                                await loadMaterials(
                                                  selectedCourse._id
                                                );
                                              }}
                                            />
                                          </div>
                                        </div>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              ))}
                            </div>
                          );
                        });
                      })()}
                    </div>
                  ) : (
                    <div
                      style={{
                        padding: "40px 0",
                        textAlign: "center",
                        color: "var(--text-light)",
                      }}
                    >
                      <p>No hay análisis en el historial aún.</p>
                      <p style={{ fontSize: 14, marginTop: 8 }}>
                        Sube tu primera evaluación en la pestaña "Subir
                        evaluación".
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Tab content: Students Management */}
              {activeTab === "students" && (
                <div className="tab-content">
                  <div className="students-section">
                    <h3 style={{ marginBottom: 20 }}>Gestionar Estudiantes</h3>
                    {/* Exportar CSV */}
<div style={{ marginBottom: 20 }}>
  <button
    className="primary"
    onClick={() =>
      exportEvaluationToCSV(
        selectedCourse?.students?.map((s: any) => ({
          nombreCompleto: `${s.nombre} ${s.apellido}`,
          rut: s.rut || "-",
          nota: s.nota || "-",
          estado: s.estado || "Pendiente",
        })) || [],
        `estudiantes_${selectedCourse?.title || "curso"}.csv`
      )
    }
  >
    Exportar Estudiantes a CSV
  </button>
</div>
                    {/* Search students */}
                    <div
                      className="student-search-section"
                      style={{ marginBottom: 30 }}
                    >
                      <h4>Buscar y Agregar Estudiantes</h4>
                      <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
                        <input
                          type="text"
                          placeholder="Buscar por correo, RUT o nombre..."
                          value={searchQuery}
                          onChange={(e) => {
                            setSearchQuery(e.target.value);
                            searchStudents(e.target.value);
                          }}
                          style={{
                            flex: 1,
                            padding: "10px 12px",
                            border: "1px solid var(--border)",
                            borderRadius: "6px",
                            fontSize: "14px",
                          }}
                        />
                      </div>

                      {/* Search results */}
                      {searching && (
                        <div style={{ padding: "20px", textAlign: "center" }}>
                          <p style={{ color: "var(--text-light)" }}>
                            Buscando...
                          </p>
                        </div>
                      )}
                      {!searching && searchResults.length > 0 && (
                        <div
                          style={{
                            marginTop: 12,
                            border: "1px solid var(--border)",
                            borderRadius: "6px",
                            maxHeight: "300px",
                            overflowY: "auto",
                          }}
                        >
                          {searchResults.map((student) => {
                            const alreadyEnrolled = (
                              selectedCourse.students || []
                            ).some(
                              (s: any) =>
                                String(s._id || s) === String(student._id)
                            );
                            return (
                              <div
                                key={student._id}
                                style={{
                                  padding: "12px",
                                  borderBottom: "1px solid var(--border)",
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                }}
                              >
                                <div>
                                  <div style={{ fontWeight: 600 }}>
                                    {student.nombre} {student.apellido}
                                  </div>
                                  <div
                                    style={{
                                      fontSize: 13,
                                      color: "var(--text-light)",
                                      marginTop: 2,
                                    }}
                                  >
                                    {student.correo} | RUT: {student.rut}
                                  </div>
                                </div>
                                <button
                                  className="primary"
                                  onClick={() =>
                                    addStudentToCourse(student._id)
                                  }
                                  disabled={addingStudent || alreadyEnrolled}
                                  style={{
                                    padding: "6px 12px",
                                    fontSize: "13px",
                                  }}
                                >
                                  {alreadyEnrolled ? "Ya inscrito" : "Agregar"}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {!searching &&
                        searchQuery.length >= 2 &&
                        searchResults.length === 0 && (
                          <div
                            style={{
                              padding: "20px",
                              textAlign: "center",
                              color: "var(--text-light)",
                            }}
                          >
                            <p>
                              No se encontraron estudiantes con esa búsqueda.
                            </p>
                          </div>
                        )}
                    </div>

                    {/* Current students list - Organized by sections */}
                    <div className="current-students-section">
                      <h4>
                        Estudiantes Inscritos (
                        {selectedCourse.students?.length || 0})
                      </h4>
                      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                        <button
                          className="ghost"
                          style={{ padding: "6px 12px", fontSize: 13 }}
                          onClick={() => {
                            if (bulkCourseMode) {
                              setBulkCourseMode(false);
                              setBulkCourseSelected({});
                            } else {
                              setBulkCourseMode(true);
                              setBulkCourseSelected({});
                            }
                          }}
                        >
                          {bulkCourseMode
                            ? "Cancelar selección múltiple"
                            : "Eliminar varios"}
                        </button>
                        {bulkCourseMode && (
                          <button
                            className="ghost"
                            style={{ padding: "6px 12px", fontSize: 13 }}
                            onClick={() => setBulkCourseSelected({})}
                            disabled={bulkCourseRemoving}
                          >
                            Limpiar selección
                          </button>
                        )}
                      </div>
                      {selectedCourse.students &&
                      selectedCourse.students.length > 0 ? (
                        <>
                          {/* Group students by section */}
                          {(() => {
                            const sections = selectedCourse.sections || [];
                            const hasSections = sections.length > 0;

                            if (!hasSections) {
                              // No sections defined - show all students in one list
                              const sortedStudents = selectedCourse.students
                                .slice()
                                .sort((a: any, b: any) => {
                                  const aLast = (
                                    a.apellido || ""
                                  ).toLowerCase();
                                  const bLast = (
                                    b.apellido || ""
                                  ).toLowerCase();
                                  if (aLast < bLast) return -1;
                                  if (aLast > bLast) return 1;
                                  const aFirst = (a.nombre || "").toLowerCase();
                                  const bFirst = (b.nombre || "").toLowerCase();
                                  if (aFirst < bFirst) return -1;
                                  if (aFirst > bFirst) return 1;
                                  return 0;
                                });

                              return (
                                <div
                                  style={{
                                    marginTop: 12,
                                    border: "1px solid var(--border)",
                                    borderRadius: "6px",
                                  }}
                                >
                                  {sortedStudents.map(
                                    (student: any, idx: number) => (
                                      <StudentRow
                                        key={student._id || idx}
                                        student={student}
                                        isLast={
                                          idx === sortedStudents.length - 1
                                        }
                                        bulkCourseMode={bulkCourseMode}
                                        bulkCourseSelected={bulkCourseSelected}
                                        setBulkCourseSelected={
                                          setBulkCourseSelected
                                        }
                                        removeStudentFromCourse={
                                          removeStudentFromCourse
                                        }
                                      />
                                    )
                                  )}
                                </div>
                              );
                            }

                            // Group students by section
                            const studentsBySection: Record<string, any[]> = {};
                            const studentsWithoutSection: any[] = [];

                            sections.forEach((section: any) => {
                              studentsBySection[section.code] = [];
                            });

                            selectedCourse.students.forEach((student: any) => {
                              const studentSections = sections.filter(
                                (section: any) =>
                                  (section.students || []).some(
                                    (s: any) =>
                                      String(s._id || s) === String(student._id)
                                  )
                              );

                              if (studentSections.length === 0) {
                                studentsWithoutSection.push(student);
                              } else {
                                studentSections.forEach((section: any) => {
                                  if (
                                    !studentsBySection[section.code].some(
                                      (s: any) =>
                                        String(s._id) === String(student._id)
                                    )
                                  ) {
                                    studentsBySection[section.code].push(
                                      student
                                    );
                                  }
                                });
                              }
                            });

                            // Sort students within each section
                            Object.keys(studentsBySection).forEach(
                              (sectionCode) => {
                                studentsBySection[sectionCode].sort(
                                  (a: any, b: any) => {
                                    const aLast = (
                                      a.apellido || ""
                                    ).toLowerCase();
                                    const bLast = (
                                      b.apellido || ""
                                    ).toLowerCase();
                                    if (aLast < bLast) return -1;
                                    if (aLast > bLast) return 1;
                                    const aFirst = (
                                      a.nombre || ""
                                    ).toLowerCase();
                                    const bFirst = (
                                      b.nombre || ""
                                    ).toLowerCase();
                                    if (aFirst < bFirst) return -1;
                                    if (aFirst > bFirst) return 1;
                                    return 0;
                                  }
                                );
                              }
                            );

                            studentsWithoutSection.sort((a: any, b: any) => {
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

                            return (
                              <>
                                {sections.map((section: any) => {
                                  const sectionStudents =
                                    studentsBySection[section.code] || [];
                                  if (sectionStudents.length === 0) return null;

                                  return (
                                    <div
                                      key={section.code}
                                      style={{ marginBottom: 24 }}
                                    >
                                      <div
                                        style={{
                                          padding: "8px 12px",
                                          background:
                                            "var(--primary-light, #fac105b6)",
                                          borderRadius: "6px 6px 0 0",
                                          fontWeight: 600,
                                          fontSize: 14,
                                          display: "flex",
                                          justifyContent: "space-between",
                                          alignItems: "center",
                                          color: "var(--text-dark)",
                                        }}
                                      >
                                        <span>
                                          Sección {section.code} -{" "}
                                          {section.name}
                                        </span>
                                        <span
                                          style={{
                                            fontWeight: 400,
                                            fontSize: 13,
                                          }}
                                        >
                                          {sectionStudents.length} estudiante
                                          {sectionStudents.length !== 1
                                            ? "s"
                                            : ""}
                                        </span>
                                      </div>
                                      <div
                                        style={{
                                          border: "1px solid var(--border)",
                                          borderTop: "none",
                                          borderRadius: "0 0 6px 6px",
                                        }}
                                      >
                                        {sectionStudents.map(
                                          (student: any, idx: number) => (
                                            <StudentRow
                                              key={student._id || idx}
                                              student={student}
                                              isLast={
                                                idx ===
                                                sectionStudents.length - 1
                                              }
                                              bulkCourseMode={bulkCourseMode}
                                              bulkCourseSelected={
                                                bulkCourseSelected
                                              }
                                              setBulkCourseSelected={
                                                setBulkCourseSelected
                                              }
                                              removeStudentFromCourse={
                                                removeStudentFromCourse
                                              }
                                            />
                                          )
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}

                                {studentsWithoutSection.length > 0 && (
                                  <div style={{ marginBottom: 24 }}>
                                    <div
                                      style={{
                                        padding: "8px 12px",
                                        background: "var(--surface, #f3f4f6)",
                                        borderRadius: "6px 6px 0 0",
                                        fontWeight: 600,
                                        fontSize: 14,
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        color: "var(--text-light)",
                                      }}
                                    >
                                      <span>Sin Sección Asignada</span>
                                      <span
                                        style={{
                                          fontWeight: 400,
                                          fontSize: 13,
                                        }}
                                      >
                                        {studentsWithoutSection.length}{" "}
                                        estudiante
                                        {studentsWithoutSection.length !== 1
                                          ? "s"
                                          : ""}
                                      </span>
                                    </div>
                                    <div
                                      style={{
                                        border: "1px solid var(--border)",
                                        borderTop: "none",
                                        borderRadius: "0 0 6px 6px",
                                      }}
                                    >
                                      {studentsWithoutSection.map(
                                        (student: any, idx: number) => (
                                          <StudentRow
                                            key={student._id || idx}
                                            student={student}
                                            isLast={
                                              idx ===
                                              studentsWithoutSection.length - 1
                                            }
                                            bulkCourseMode={bulkCourseMode}
                                            bulkCourseSelected={
                                              bulkCourseSelected
                                            }
                                            setBulkCourseSelected={
                                              setBulkCourseSelected
                                            }
                                            removeStudentFromCourse={
                                              removeStudentFromCourse
                                            }
                                          />
                                        )
                                      )}
                                    </div>
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </>
                      ) : (
                        <div
                          style={{
                            padding: "40px 0",
                            textAlign: "center",
                            color: "var(--text-light)",
                          }}
                        >
                          <p>No hay estudiantes inscritos en este curso aún.</p>
                          <p style={{ fontSize: 14, marginTop: 8 }}>
                            Usa el buscador arriba para agregar estudiantes.
                          </p>
                        </div>
                      )}
                      {bulkCourseMode && (
                        <div
                          style={{
                            marginTop: 12,
                            padding: 12,
                            border: "1px solid var(--border)",
                            borderRadius: 8,
                            background: "var(--surface)",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 12,
                          }}
                        >
                          <div style={{ fontSize: 13 }}>
                            Seleccionados:{" "}
                            {
                              Object.values(bulkCourseSelected).filter(Boolean)
                                .length
                            }
                          </div>
                          <button
                            className="primary"
                            disabled={
                              bulkCourseRemoving ||
                              Object.values(bulkCourseSelected).filter(Boolean)
                                .length === 0
                            }
                            onClick={async () => {
                              const ids = Object.entries(bulkCourseSelected)
                                .filter(([_, v]) => v)
                                .map(([id]) => id);
                              if (ids.length === 0) return;
                              if (
                                !confirm(
                                  `¿Eliminar ${ids.length} estudiantes del curso (y borrar usuarios en dev)?`
                                )
                              )
                                return;
                              setBulkCourseRemoving(true);
                              try {
                                const token =
                                  localStorage.getItem("token") || "";
                                const resp = await fetch(
                                  `http://localhost:4000/api/courses/${selectedCourse._id}/students/bulk-remove`,
                                  {
                                    method: "POST",
                                    headers: {
                                      "Content-Type": "application/json",
                                      Authorization: `Bearer ${token}`,
                                    },
                                    body: JSON.stringify({ studentIds: ids }),
                                  }
                                );
                                const data = await resp.json();
                                if (!resp.ok)
                                  throw new Error(
                                    data.message ||
                                      "Error en eliminación múltiple curso"
                                  );
                                setSelectedCourse(data.course);
                                setCourses((prev) =>
                                  prev.map((c) =>
                                    c._id === data.course._id ? data.course : c
                                  )
                                );
                                alert(`Removidos del curso: ${data.removed}`);
                                setBulkCourseSelected({});
                                setBulkCourseMode(false);
                              } catch (err: any) {
                                alert(
                                  err.message || "Error al remover múltiples"
                                );
                              } finally {
                                setBulkCourseRemoving(false);
                              }
                            }}
                          >
                            {bulkCourseRemoving
                              ? "Eliminando..."
                              : "Remover seleccionados"}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Tab content: Analytics */}
              {activeTab === "analytics" && (
                <div className="tab-content">
                  <div className="analytics-section">
                    <h3 style={{ marginBottom: 20 }}>Analíticas del Curso</h3>
                    {!selectedCourse && (
                      <p style={{ color: "var(--text-light)" }}>
                        Selecciona un curso para ver analíticas.
                      </p>
                    )}
                    {selectedCourse && (
                      <>
                        {/* Error */}
                        {analyticsError && (
                          <div
                            className="error-box"
                            style={{ marginBottom: 16 }}
                          >
                            {analyticsError}
                          </div>
                        )}

                        {/* Progress Overview */}
                        <CourseProgressPanel
                          data={progressData}
                          loading={progressLoading}
                          onRefresh={() =>
                            selectedCourse && fetchCourseProgress()
                          }
                        />

                        {/* Individual Student Analysis */}
                        <div className="panel" style={{ marginBottom: 28 }}>
                          <div
                            className="panel-header"
                            style={{ marginBottom: 12 }}
                          >
                            <h4 style={{ margin: 0 }}>
                              Análisis Individual de Estudiante
                            </h4>
                            <p
                              style={{
                                margin: "4px 0 0 0",
                                fontSize: 13,
                                color: "var(--text-light)",
                              }}
                            >
                              Revisa el desempeño detallado de un estudiante en
                              una evaluación específica
                            </p>
                          </div>
                          <div
                            style={{
                              display: "flex",
                              gap: 12,
                              marginBottom: 16,
                            }}
                          >
                            <select
                              style={{
                                padding: "8px 12px",
                                borderRadius: 6,
                                minWidth: 280,
                                flex: 1,
                              }}
                              value={
                                selectedEvalIndex !== null
                                  ? String(selectedEvalIndex)
                                  : ""
                              }
                              onChange={(e) => {
                                const v = e.target.value;
                                setSelectedEvalIndex(
                                  v === "" ? null : Number(v)
                                );
                              }}
                            >
                              <option value="">
                                Selecciona una entrega de estudiante…
                              </option>
                              {materials.map((m, idx) => (
                                <option key={idx} value={idx}>
                                  {m.displayEvaluationName || m.evaluationName}
                                </option>
                              ))}
                            </select>
                          </div>
                          {!materials.length && (
                            <p
                              style={{
                                color: "var(--text-light)",
                                padding: "20px 0",
                              }}
                            >
                              No hay evaluaciones disponibles. Sube y publica
                              evaluaciones para ver análisis individuales.
                            </p>
                          )}
                          {selectedEvalIndex !== null &&
                            materials[selectedEvalIndex] && (
                              <div
                                style={{
                                  padding: 20,
                                  background: "var(--surface)",
                                  borderRadius: 8,
                                  border: "1px solid var(--border)",
                                }}
                              >
                                {(() => {
                                  const mat = materials[selectedEvalIndex];
                                  const parsed = mat?.aiResult?.parsed;
                                  const override = mat?.teacherOverride;
                                  const finalScore =
                                    override?.finalScore ??
                                    parsed?.finalScore ??
                                    0;
                                  const items =
                                    override?.items ?? parsed?.items ?? [];

                                  // Get student names
                                  const studentNames =
                                    Array.isArray(mat?.publishedToStudents) &&
                                    mat.publishedToStudents.length > 0
                                      ? mat.publishedToStudents
                                          .map(
                                            (s: any) =>
                                              s.fullName || s.nombre || ""
                                          )
                                          .filter(Boolean)
                                          .join(", ")
                                      : mat?.uploadedBy?.nombre || "Estudiante";

                                  // Check if we have valid data
                                  if (!parsed && !override) {
                                    return (
                                      <div
                                        style={{
                                          padding: 20,
                                          textAlign: "center",
                                          color: "var(--text-light)",
                                        }}
                                      >
                                        Esta evaluación no ha sido procesada
                                        todavía. Por favor, procesa la
                                        evaluación primero desde la pestaña de
                                        Historia.
                                      </div>
                                    );
                                  }

                                  if (
                                    !Array.isArray(items) ||
                                    items.length === 0
                                  ) {
                                    return (
                                      <div
                                        style={{
                                          padding: 20,
                                          textAlign: "center",
                                          color: "var(--text-light)",
                                        }}
                                      >
                                        No hay criterios de rúbrica disponibles
                                        para esta evaluación.
                                      </div>
                                    );
                                  }

                                  return (
                                    <IndividualStudentAnalysis
                                      data={{
                                        studentName: studentNames,
                                        evaluationName:
                                          mat?.evaluationName || "Evaluación",
                                        finalScore: finalScore,
                                        rubricItems: items.map((item: any) => ({
                                          criterion:
                                            item.criterion || "Sin criterio",
                                          evaluationAssessment:
                                            typeof item.evaluationAssessment ===
                                            "number"
                                              ? item.evaluationAssessment
                                              : typeof item.teacherScore ===
                                                "number"
                                              ? item.teacherScore
                                              : 0,
                                          weight: item.weight || undefined,
                                          feedback: item.comment || undefined,
                                        })),
                                        summary:
                                          parsed?.summary || override?.summary,
                                        strengths:
                                          parsed?.strengths ||
                                          override?.strengths,
                                        weaknesses:
                                          parsed?.weaknesses ||
                                          override?.weaknesses,
                                        suggestions:
                                          parsed?.suggestions ||
                                          override?.suggestions,
                                        publishedAt: mat?.publishedAt,
                                      }}
                                    />
                                  );
                                })()}
                              </div>
                            )}
                        </div>

                        {/* Cohort Comparison Analysis */}
                        <div className="panel" style={{ marginBottom: 28 }}>
                          <div
                            className="panel-header"
                            style={{ marginBottom: 12 }}
                          >
                            <h4 style={{ margin: 0 }}>
                              Análisis de Cohorte por Evaluación
                            </h4>
                            <p
                              style={{
                                margin: "4px 0 12px 0",
                                fontSize: 13,
                                color: "var(--text-light)",
                              }}
                            >
                              Compara el rendimiento de todos los estudiantes
                              que realizaron la misma evaluación
                            </p>
                            <div
                              style={{
                                display: "flex",
                                gap: 12,
                                alignItems: "center",
                              }}
                            >
                              <select
                                style={{
                                  padding: "6px 8px",
                                  borderRadius: 6,
                                  minWidth: 240,
                                }}
                                value={analyticsEvalName}
                                onChange={(e) =>
                                  setAnalyticsEvalName(e.target.value)
                                }
                              >
                                <option value="">Selecciona nombre…</option>
                                {availableEvalNames.map((n) => (
                                  <option key={n} value={n}>
                                    {n}
                                  </option>
                                ))}
                              </select>
                              {selectedCourse?.sections?.length > 0 && (
                                <select
                                  style={{
                                    padding: "6px 8px",
                                    borderRadius: 6,
                                    minWidth: 160,
                                  }}
                                  value={analyticsSection}
                                  onChange={(e) =>
                                    setAnalyticsSection(e.target.value)
                                  }
                                >
                                  <option value="">Todas las secciones</option>
                                  {selectedCourse.sections.map((s: any) => (
                                    <option key={s.code} value={s.code}>
                                      {s.code}
                                    </option>
                                  ))}
                                </select>
                              )}
                              <button
                                className="small-btn"
                                disabled={cohortLoading || !analyticsEvalName}
                                onClick={async () => {
                                  if (!selectedCourse || !analyticsEvalName)
                                    return;
                                  try {
                                    setCohortLoading(true);
                                    setAnalyticsError(null);
                                    const token =
                                      localStorage.getItem("token") || "";
                                    const data = await getCohortAnalytics(
                                      selectedCourse._id,
                                      {
                                        name: analyticsEvalName,
                                        section: analyticsSection || undefined,
                                      },
                                      token
                                    );
                                    setCohortData(data);
                                  } catch (err: any) {
                                    setAnalyticsError(
                                      err?.message ||
                                        "Error al cargar análisis por evaluación"
                                    );
                                  } finally {
                                    setCohortLoading(false);
                                  }
                                }}
                              >
                                {cohortLoading ? "Cargando..." : "Analizar"}
                              </button>
                            </div>
                          </div>
                          {!analyticsEvalName && (
                            <p style={{ color: "var(--text-light)" }}>
                              Selecciona un nombre de evaluación para ver el
                              comportamiento del grupo.
                            </p>
                          )}
                          {cohortLoading && (
                            <p style={{ color: "var(--text-light)" }}>
                              Procesando analítica...
                            </p>
                          )}
                          {cohortData && !cohortLoading && (
                            <>
                              <div
                                style={{
                                  display: "flex",
                                  gap: 20,
                                  flexWrap: "wrap",
                                  marginBottom: 16,
                                }}
                              >
                                <div className="metric-box">
                                  <div className="metric-label">Promedio</div>
                                  <div className="metric-value">
                                    {cohortData.stats.average?.toFixed(2) ??
                                      "-"}
                                  </div>
                                </div>
                                <div className="metric-box">
                                  <div className="metric-label">Mínima</div>
                                  <div className="metric-value">
                                    {cohortData.stats.min?.toFixed(2) ?? "-"}
                                  </div>
                                </div>
                                <div className="metric-box">
                                  <div className="metric-label">Máxima</div>
                                  <div className="metric-value">
                                    {cohortData.stats.max?.toFixed(2) ?? "-"}
                                  </div>
                                </div>
                                {/* Show both total submissions and unique students for clarity */}
                                <div className="metric-box">
                                  <div className="metric-label">Entregas</div>
                                  <div className="metric-value">
                                    {cohortData.stats.count}
                                  </div>
                                </div>
                                <div
                                  className="metric-box"
                                  title="Número de alumnos únicos en estas entregas (grupo o publicadas a estudiantes)"
                                >
                                  <div className="metric-label">Alumnos</div>
                                  <div className="metric-value">
                                    {Array.isArray(cohortData.submissions)
                                      ? (function () {
                                          const set = new Set<string>();
                                          cohortData.submissions.forEach(
                                            (s) => {
                                              if (
                                                Array.isArray(s.students) &&
                                                s.students.length > 0
                                              ) {
                                                s.students.forEach(
                                                  (st) =>
                                                    st.id &&
                                                    set.add(String(st.id))
                                                );
                                              } else if (s.uploaderName) {
                                                set.add(s.uploaderName);
                                              } else {
                                                set.add(`#${s.index}`);
                                              }
                                            }
                                          );
                                          return set.size;
                                        })()
                                      : 0}
                                  </div>
                                </div>
                              </div>
                              {/* Cohort summary and student scores */}
                              <div style={{ marginBottom: 20 }}>
                                <CohortSummaryPanel cohort={cohortData} />
                                <h5 style={{ margin: "12px 0" }}>
                                  Notas por estudiante
                                </h5>
                                <StudentScoresChart
                                  submissions={cohortData.submissions}
                                />
                              </div>

                              {/* Existing views retained */}
                              <div style={{ marginBottom: 20 }}>
                                <h5 style={{ margin: "12px 0" }}>
                                  Distribución de notas
                                </h5>
                                <ScoreDistributionChart
                                  buckets={
                                    cohortData.stats
                                      .distribution as unknown as DistributionBucket[]
                                  }
                                />
                              </div>
                              <div style={{ marginTop: 20 }}>
                                <h5 style={{ margin: "12px 0 8px 0" }}>
                                  Rendimiento por Criterio de Rúbrica
                                </h5>
                                <div
                                  style={{
                                    fontSize: 13,
                                    color: "var(--text-light)",
                                    marginBottom: 12,
                                    lineHeight: 1.5,
                                  }}
                                >
                                  Compara cómo todos los estudiantes rindieron
                                  en cada criterio de la evaluación "
                                  {cohortData.evaluationName}"
                                  {cohortData.sectionCode
                                    ? `, sección ${cohortData.sectionCode}`
                                    : ""}
                                  . Identifica criterios con bajo rendimiento
                                  promedio o alto riesgo para intervenir.
                                </div>
                                <CriteriaAveragesTable
                                  criteria={
                                    cohortData.criteria as unknown as CriterionStat[]
                                  }
                                />
                              </div>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Tab content: My Reports */}
              {activeTab === "myReports" && (
                <div className="tab-content">
                  <div className="analytics-section">
                    <h3 style={{ marginBottom: 20 }}>Mis Reportes de IA</h3>

                    {/* Stats Summary */}
                    {reportStats && (
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns:
                            "repeat(auto-fit, minmax(180px, 1fr))",
                          gap: 16,
                          marginBottom: 24,
                        }}
                      >
                        <div
                          style={{
                            padding: "20px",
                            background:
                              "linear-gradient(135deg, var(--accent)15, var(--accent)05)",
                            borderRadius: 12,
                            border: "1px solid var(--accent)30",
                            boxShadow: "0 2px 8px rgba(0,0,0,0.05)",
                          }}
                        >
                          <div
                            style={{
                              fontSize: 13,
                              color: "var(--text-light)",
                              marginBottom: 8,
                              fontWeight: 500,
                            }}
                          >
                            Total de Reportes
                          </div>
                          <div
                            style={{
                              fontSize: 32,
                              fontWeight: 700,
                              color: "var(--accent)",
                            }}
                          >
                            {reportStats.totalReports || 0}
                          </div>
                        </div>

                        <div
                          style={{
                            padding: "20px",
                            background:
                              "linear-gradient(135deg, #fb923c15, #fb923c05)",
                            borderRadius: 12,
                            border: "1px solid #fb923c30",
                            boxShadow: "0 2px 8px rgba(0,0,0,0.05)",
                          }}
                        >
                          <div
                            style={{
                              fontSize: 13,
                              color: "var(--text-light)",
                              marginBottom: 8,
                              fontWeight: 500,
                            }}
                          >
                            Pendientes
                          </div>
                          <div
                            style={{
                              fontSize: 32,
                              fontWeight: 700,
                              color: "#fb923c",
                            }}
                          >
                            {reportStats.pendingReports || 0}
                          </div>
                        </div>

                        <div
                          style={{
                            padding: "20px",
                            background:
                              "linear-gradient(135deg, #3b82f615, #3b82f605)",
                            borderRadius: 12,
                            border: "1px solid #3b82f630",
                            boxShadow: "0 2px 8px rgba(0,0,0,0.05)",
                          }}
                        >
                          <div
                            style={{
                              fontSize: 13,
                              color: "var(--text-light)",
                              marginBottom: 8,
                              fontWeight: 500,
                            }}
                          >
                            En Revisión
                          </div>
                          <div
                            style={{
                              fontSize: 32,
                              fontWeight: 700,
                              color: "#3b82f6",
                            }}
                          >
                            {reportStats.underReview || 0}
                          </div>
                        </div>

                        <div
                          style={{
                            padding: "20px",
                            background:
                              "linear-gradient(135deg, #10b98115, #10b98105)",
                            borderRadius: 12,
                            border: "1px solid #10b98130",
                            boxShadow: "0 2px 8px rgba(0,0,0,0.05)",
                          }}
                        >
                          <div
                            style={{
                              fontSize: 13,
                              color: "var(--text-light)",
                              marginBottom: 8,
                              fontWeight: 500,
                            }}
                          >
                            Resueltos
                          </div>
                          <div
                            style={{
                              fontSize: 32,
                              fontWeight: 700,
                              color: "#10b981",
                            }}
                          >
                            {reportStats.resolvedReports || 0}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Filter */}
                    <div style={{ marginBottom: 20 }}>
                      <label style={{ marginRight: 10, fontWeight: 600 }}>
                        Filtrar por estado:
                      </label>
                      <select
                        value={reportsFilter}
                        onChange={(e) => setReportsFilter(e.target.value)}
                        style={{ padding: "8px 12px", borderRadius: 6 }}
                      >
                        <option value="all">Todos</option>
                        <option value="pending">Pendientes</option>
                        <option value="under_review">En Revisión</option>
                        <option value="resolved">Resueltos</option>
                        <option value="dismissed">Desestimados</option>
                      </select>
                    </div>

                    {/* Loading state */}
                    {reportsLoading && (
                      <p
                        style={{
                          color: "var(--text-light)",
                          padding: "40px 0",
                          textAlign: "center",
                        }}
                      >
                        Cargando reportes...
                      </p>
                    )}

                    {/* Empty state */}
                    {!reportsLoading && myReports.length === 0 && (
                      <div
                        style={{
                          padding: "60px 20px",
                          textAlign: "center",
                          color: "var(--text-light)",
                          background: "var(--surface)",
                          borderRadius: 8,
                          border: "1px solid var(--border)",
                        }}
                      >
                        <p style={{ fontSize: 16, marginBottom: 8 }}>
                          No hay reportes aún
                        </p>
                        <p style={{ fontSize: 14 }}>
                          Cuando encuentres un error en el análisis de la IA,
                          usa el botón "Reportar error de IA" en el modal de
                          análisis.
                        </p>
                      </div>
                    )}

                    {/* Reports List */}
                    {!reportsLoading && myReports.length > 0 && (
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 16,
                        }}
                      >
                        {myReports.map((report: any) => {
                          const statusColors: any = {
                            pending: "var(--warning)",
                            under_review: "var(--info)",
                            resolved: "var(--success)",
                            dismissed: "var(--text-light)",
                          };

                          const statusLabels: any = {
                            pending: "Pendiente",
                            under_review: "En Revisión",
                            resolved: "Resuelto",
                            dismissed: "Desestimado",
                          };

                          const priorityColors: any = {
                            low: "#4ade80",
                            medium: "#fb923c",
                            high: "#f87171",
                            critical: "#dc2626",
                          };

                          const priorityLabels: any = {
                            low: "Baja",
                            medium: "Media",
                            high: "Alta",
                            critical: "Crítica",
                          };

                          const issueTypeLabels: any = {
                            incorrect_score: "Nota incorrecta",
                            incorrect_criteria_assessment:
                              "Evaluación de criterio incorrecta",
                            missing_context: "Falta contexto",
                            wrong_interpretation: "Interpretación errónea",
                            hallucination: "Alucinación",
                            other: "Otro",
                          };

                          return (
                            <div
                              key={report._id}
                              style={{
                                padding: 20,
                                background: "var(--card-bg)",
                                borderRadius: 8,
                                border: "1px solid var(--border)",
                              }}
                            >
                              {/* Header */}
                              <div
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "flex-start",
                                  marginBottom: 12,
                                }}
                              >
                                <div style={{ flex: 1 }}>
                                  <h4
                                    style={{
                                      margin: "0 0 4px 0",
                                      fontSize: 16,
                                    }}
                                  >
                                    {report.evaluationName ||
                                      "Evaluación sin nombre"}
                                  </h4>
                                  <div
                                    style={{
                                      fontSize: 13,
                                      color: "var(--text-light)",
                                    }}
                                  >
                                    {report.courseId?.title ||
                                      report.courseId?.name ||
                                      "Curso"}
                                    {report.courseId?.code &&
                                      ` (${report.courseId.code})`}
                                    {report.unit && ` • ${report.unit}`}
                                    {report.sectionCode &&
                                      ` • Sección ${report.sectionCode}`}
                                  </div>
                                </div>
                                <div
                                  style={{
                                    display: "flex",
                                    gap: 8,
                                    alignItems: "center",
                                  }}
                                >
                                  <span
                                    style={{
                                      padding: "4px 10px",
                                      borderRadius: 12,
                                      fontSize: 12,
                                      fontWeight: 600,
                                      background: `${
                                        statusColors[report.status]
                                      }15`,
                                      color: statusColors[report.status],
                                      border: `1px solid ${
                                        statusColors[report.status]
                                      }40`,
                                    }}
                                  >
                                    {statusLabels[report.status] ||
                                      report.status}
                                  </span>
                                  <span
                                    style={{
                                      padding: "4px 10px",
                                      borderRadius: 12,
                                      fontSize: 12,
                                      fontWeight: 600,
                                      background: `${
                                        priorityColors[report.priority]
                                      }15`,
                                      color: priorityColors[report.priority],
                                      border: `1px solid ${
                                        priorityColors[report.priority]
                                      }40`,
                                    }}
                                  >
                                    {priorityLabels[report.priority] ||
                                      report.priority}
                                  </span>
                                </div>
                              </div>

                              {/* Issue Type */}
                              <div style={{ marginBottom: 12 }}>
                                <strong
                                  style={{
                                    fontSize: 13,
                                    color: "var(--text-dark)",
                                  }}
                                >
                                  Tipo de problema:{" "}
                                </strong>
                                <span
                                  style={{
                                    fontSize: 13,
                                    color: "var(--text-light)",
                                  }}
                                >
                                  {issueTypeLabels[report.issueType] ||
                                    report.issueType}
                                </span>
                              </div>

                              {/* Description */}
                              <div style={{ marginBottom: 12 }}>
                                <strong
                                  style={{
                                    fontSize: 13,
                                    color: "var(--text-dark)",
                                    display: "block",
                                    marginBottom: 4,
                                  }}
                                >
                                  Descripción:
                                </strong>
                                <p
                                  style={{
                                    fontSize: 14,
                                    color: "var(--text-dark)",
                                    margin: 0,
                                    lineHeight: 1.5,
                                  }}
                                >
                                  {report.issueDescription}
                                </p>
                              </div>

                              {/* Affected Criteria */}
                              {report.affectedCriteria &&
                                report.affectedCriteria.length > 0 && (
                                  <div style={{ marginBottom: 12 }}>
                                    <strong
                                      style={{
                                        fontSize: 13,
                                        color: "var(--text-dark)",
                                      }}
                                    >
                                      Criterios afectados:{" "}
                                    </strong>
                                    <span
                                      style={{
                                        fontSize: 13,
                                        color: "var(--text-light)",
                                      }}
                                    >
                                      {report.affectedCriteria.join(", ")}
                                    </span>
                                  </div>
                                )}

                              {/* Admin Notes (if resolved) */}
                              {report.status === "resolved" &&
                                report.adminNotes && (
                                  <div
                                    style={{
                                      marginTop: 12,
                                      padding: 12,
                                      background: "var(--success)10",
                                      borderRadius: 6,
                                      border: "1px solid var(--success)30",
                                    }}
                                  >
                                    <strong
                                      style={{
                                        fontSize: 13,
                                        color: "var(--success)",
                                        display: "block",
                                        marginBottom: 4,
                                      }}
                                    >
                                      Respuesta del administrador:
                                    </strong>
                                    <p
                                      style={{
                                        fontSize: 13,
                                        color: "var(--text-dark)",
                                        margin: 0,
                                      }}
                                    >
                                      {report.adminNotes}
                                    </p>
                                    {report.resolution && (
                                      <p
                                        style={{
                                          fontSize: 13,
                                          color: "var(--text-light)",
                                          margin: "8px 0 0 0",
                                        }}
                                      >
                                        <strong>Resolución:</strong>{" "}
                                        {report.resolution}
                                      </p>
                                    )}
                                  </div>
                                )}

                              {/* Footer */}
                              <div
                                style={{
                                  marginTop: 12,
                                  paddingTop: 12,
                                  borderTop: "1px solid var(--border)",
                                  fontSize: 12,
                                  color: "var(--text-light)",
                                  display: "flex",
                                  justifyContent: "space-between",
                                }}
                              >
                                <span>
                                  Creado:{" "}
                                  {new Date(
                                    report.createdAt
                                  ).toLocaleDateString("es-ES", {
                                    year: "numeric",
                                    month: "short",
                                    day: "numeric",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </span>
                                {report.reviewedAt && (
                                  <span>
                                    Revisado:{" "}
                                    {new Date(
                                      report.reviewedAt
                                    ).toLocaleDateString("es-ES", {
                                      year: "numeric",
                                      month: "short",
                                      day: "numeric",
                                    })}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
              <div style={{ flex: 1 }}>
                <div className="welcome-card">
                  <div className="welcome-inner">
                    <div
                      className="welcome-logo"
                      style={{ backgroundImage: `url(${coeviaWhite})` }}
                    />
                    <h2>Bienvenido a COEVIA</h2>
                    <p style={{ maxWidth: 760 }}>
                      En este apartado puedes subir evaluaciones y sus rúbricas
                      para que sean procesadas por la plataforma. Antes de
                      subir, asegurate de tener tus archivos en formato PDF o
                      DOCX. Para poder subir documentos, primero debes
                      seleccionar una materia que tengas registrada en el
                      sistema desde la barra lateral izquierda. Luego, completa
                      la unidad y sube los archivos correspondientes.
                    </p>
                    <ul style={{ marginTop: 12 }}>
                      <li>Formato permitido: PDF o DOCX</li>
                      <li>Tamaño máximo por archivo: 10MB</li>
                      <li>
                        Sube primero la evaluación y opcionalmente la rúbrica
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Modal removed - course details now render inline in main area */}
      {/* Floating modal for AI analysis */}
      {modalOpen && (
        <div
          className="modal-overlay fade-in"
          onClick={() => {
            setModalOpen(false);
            setModalOpenMode(null);
          }}
        >
          <div
            className="modal scale-in"
            onClick={(e) => e.stopPropagation()}
            style={{
              display: "flex",
              flexDirection: "row",
              gap: "20px",
              maxWidth: "95vw",
              maxHeight: "90vh",
              width: "1400px",
              padding: 0,
            }}
          >
            {/* Main content area - Left panel */}
            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                minWidth: 0,
                backgroundColor: "var(--card-bg)",
                borderRadius: "12px",
                padding: "24px",
                overflow: "hidden",
              }}
            >
              <button
                className="modal-close-btn"
                onClick={async () => {
                  // Reload course BEFORE closing to get fresh data
                  await reloadCourse();
                  setModalOpen(false);
                  setModalOpenMode(null);
                  setModalMaterial(null);
                }}
                aria-label="Cerrar"
              >
                ×
              </button>

              <h3>Análisis AI</h3>

              <div style={{ marginTop: 20, flex: 1, overflow: "auto" }}>
                {modalContent ? (
                  <div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "flex-end",
                        gap: 8,
                      }}
                    >
                      <button
                        className="btn-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowRubricDetails((s) => !s);
                        }}
                      >
                        {showRubricDetails
                          ? "Ocultar desglose"
                          : "Mostrar desglose"}
                      </button>
                      {/* Debug toggle removed */}
                      {/* Botón Mostrar/Ocultar contexto removido (solo resultados) */}
                      {/* Context management buttons */}
                      {!(
                        modalMaterial &&
                        modalMaterial.aiResult &&
                        modalMaterial.aiResult.parsed &&
                        typeof modalMaterial.aiResult.parsed.finalScore ===
                          "number"
                      ) && (
                        <button
                          className="btn-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            runContextExtractForModal();
                          }}
                        >
                          {contextLoading
                            ? "Extrayendo..."
                            : "Extraer contexto"}
                        </button>
                      )}
                      <button
                        className="btn-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          // Try to load edited JSON from whichever context is available:
                          // 1) modalContent.context.parsed (recent extraction)
                          // 2) modalContent.contextApproved.context (approved by teacher)
                          // 3) modalMaterial.aiResult.contextApproved.context (fallback)
                          try {
                            let candidate: any = null;
                            if (
                              modalContent &&
                              modalContent.context &&
                              modalContent.context.parsed
                            ) {
                              candidate = modalContent.context.parsed;
                            } else if (
                              modalContent &&
                              modalContent.contextApproved &&
                              modalContent.contextApproved.context
                            ) {
                              candidate = modalContent.contextApproved.context;
                            } else if (
                              modalMaterial &&
                              modalMaterial.aiResult &&
                              modalMaterial.aiResult.contextApproved &&
                              modalMaterial.aiResult.contextApproved.context
                            ) {
                              candidate =
                                modalMaterial.aiResult.contextApproved.context;
                            }
                            if (candidate) {
                              setEditedContextJson(
                                JSON.stringify(candidate, null, 2)
                              );
                            } else {
                              // nothing available to edit
                              setEditedContextJson("");
                            }
                          } catch (err) {
                            setEditedContextJson("");
                          }
                        }}
                      >
                        Editar contexto
                      </button>
                      <button
                        className="btn-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          openOverrideEditor();
                        }}
                      >
                        Editar nota/feedback
                      </button>
                      <button
                        className="btn-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          setReportAIModalOpen(true);
                        }}
                        style={{
                          color: "var(--error-color, #ef4444)",
                        }}
                      >
                        Reportar error de IA
                      </button>
                      {/* Rubric management within analysis modal */}
                      {!modalMaterial?.aiResult?.rubricApproved && (
                        <>
                          <button
                            className="btn-link"
                            onClick={(e) => {
                              e.stopPropagation();
                              runRubricParseForModal();
                            }}
                          >
                            {rubricParsing ? "Parseando..." : "Parsear rúbrica"}
                          </button>
                          <button
                            className="btn-link"
                            onClick={(e) => {
                              e.stopPropagation();
                              approveRubricForModal();
                            }}
                            disabled={approvingRubric}
                          >
                            {approvingRubric
                              ? "Aprobando..."
                              : "Aprobar rúbrica"}
                          </button>
                        </>
                      )}
                    </div>

                    {/* Context preview / edit area */}
                    {modalContent &&
                      (modalContent.context ||
                        modalContent.contextApproved) && (
                        <div
                          className="modal-section"
                          style={{ marginTop: 12 }}
                        >
                          <strong>Contexto extraído</strong>
                          <div style={{ marginTop: 8 }}>
                            <div
                              style={{
                                fontSize: 13,
                                color: "var(--text-light)",
                              }}
                            >
                              Confianza:{" "}
                              <strong>
                                {(modalContent.context &&
                                  modalContent.context.parsed &&
                                  (modalContent.context.parsed.confidence ??
                                    modalContent.context.parsed
                                      ?.extractedContent?.confidence)) ??
                                  (modalContent.context &&
                                    modalContent.context.confidence) ??
                                  "-"}
                              </strong>
                            </div>

                            {/* If extractor returns extractedContent, render it */}
                            {modalContent.context &&
                              modalContent.context.parsed &&
                              modalContent.context.parsed.extractedContent && (
                                <div style={{ marginTop: 8 }}>
                                  <div
                                    style={{ fontSize: 13, fontWeight: 600 }}
                                  >
                                    Resumen de contenido
                                  </div>
                                  <div style={{ marginTop: 6, fontSize: 13 }}>
                                    {
                                      modalContent.context.parsed
                                        .extractedContent.summary
                                    }
                                  </div>

                                  {Array.isArray(
                                    modalContent.context.parsed.extractedContent
                                      .mainClaims
                                  ) && (
                                    <div style={{ marginTop: 8 }}>
                                      <div
                                        style={{
                                          fontSize: 13,
                                          fontWeight: 600,
                                        }}
                                      >
                                        Afirmaciones principales
                                      </div>
                                      <ul>
                                        {modalContent.context.parsed.extractedContent.mainClaims.map(
                                          (c: any, i: number) => (
                                            <li
                                              key={i}
                                              style={{ fontSize: 13 }}
                                            >
                                              {c}
                                            </li>
                                          )
                                        )}
                                      </ul>
                                    </div>
                                  )}

                                  {Array.isArray(
                                    modalContent.context.parsed.extractedContent
                                      .keyData
                                  ) && (
                                    <div style={{ marginTop: 8 }}>
                                      <div
                                        style={{
                                          fontSize: 13,
                                          fontWeight: 600,
                                        }}
                                      >
                                        Datos clave
                                      </div>
                                      <ul>
                                        {modalContent.context.parsed.extractedContent.keyData.map(
                                          (d: any, i: number) => (
                                            <li
                                              key={i}
                                              style={{ fontSize: 13 }}
                                            >
                                              {d}
                                            </li>
                                          )
                                        )}
                                      </ul>
                                    </div>
                                  )}

                                  {Array.isArray(
                                    modalContent.context.parsed.extractedContent
                                      .notableQuotes
                                  ) && (
                                    <div style={{ marginTop: 8 }}>
                                      <div
                                        style={{
                                          fontSize: 13,
                                          fontWeight: 600,
                                        }}
                                      >
                                        Citas relevantes
                                      </div>
                                      <ul>
                                        {modalContent.context.parsed.extractedContent.notableQuotes.map(
                                          (q: any, i: number) => (
                                            <li
                                              key={i}
                                              style={{ fontSize: 13 }}
                                            >
                                              <em>{q}</em>
                                            </li>
                                          )
                                        )}
                                      </ul>
                                    </div>
                                  )}

                                  {modalContent.context.parsed.extractedContent
                                    .structure && (
                                    <div style={{ marginTop: 8, fontSize: 13 }}>
                                      <div
                                        style={{
                                          fontSize: 13,
                                          fontWeight: 600,
                                        }}
                                      >
                                        Estructura del documento
                                      </div>
                                      <div style={{ marginTop: 6 }}>
                                        {
                                          modalContent.context.parsed
                                            .extractedContent.structure
                                        }
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}

                            {/* Backward-compatible: if old detectedCriteria exists, show it */}
                            {modalContent.context &&
                              modalContent.context.parsed &&
                              modalContent.context.parsed.detectedCriteria && (
                                <div style={{ marginTop: 8 }}>
                                  <div
                                    style={{ fontSize: 13, fontWeight: 600 }}
                                  >
                                    Criterios detectados (antiguo)
                                  </div>
                                  <ul>
                                    {modalContent.context.parsed.detectedCriteria.map(
                                      (c: any, i: number) => (
                                        <li key={i} style={{ fontSize: 13 }}>
                                          {c.fullName || c.code}
                                        </li>
                                      )
                                    )}
                                  </ul>
                                </div>
                              )}

                            <div style={{ marginTop: 8 }}>
                              <div style={{ fontSize: 13, fontWeight: 600 }}>
                                Editor de contexto (JSON)
                              </div>
                              <textarea
                                value={editedContextJson}
                                onChange={(e) =>
                                  setEditedContextJson(e.target.value)
                                }
                                placeholder="Edite el JSON del contexto detectado aquí..."
                                style={{
                                  width: "100%",
                                  minHeight: 120,
                                  marginTop: 6,
                                }}
                              />
                            </div>

                            <div
                              style={{ display: "flex", gap: 8, marginTop: 8 }}
                            >
                              <button
                                className="primary"
                                onClick={() => approveContextForModal(false)}
                                disabled={approving}
                              >
                                {approving
                                  ? "Aprobando..."
                                  : "Aprobar (usar extraído)"}
                              </button>
                              <button
                                className="primary"
                                onClick={() => approveContextForModal(true)}
                                disabled={approving || !editedContextJson}
                              >
                                {approving
                                  ? "Aprobando..."
                                  : "Aprobar (usar editado)"}
                              </button>
                              <button
                                className="secondary"
                                onClick={() => startFinalEvaluationForModal()}
                                disabled={
                                  startingEval ||
                                  !(
                                    modalContent &&
                                    (modalContent.contextApproved ||
                                      modalContent.context)
                                  )
                                }
                              >
                                {startingEval
                                  ? "Iniciando..."
                                  : "Iniciar evaluación final"}
                              </button>
                            </div>
                            {/* Visualización del contexto removida (solo resultados) */}
                          </div>
                        </div>
                      )}

                    {/* Override editor modal */}
                    {editingOverride && (
                      <div className="modal-section" style={{ marginTop: 16 }}>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            marginBottom: 12,
                          }}
                        >
                          <h3>Editar nota y feedback</h3>
                          <button
                            className="btn-link"
                            onClick={() => setEditingOverride(false)}
                            style={{ fontSize: 20, padding: 0 }}
                          >
                            ✕
                          </button>
                        </div>

                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 12,
                          }}
                        >
                          <div>
                            <label
                              style={{
                                fontSize: 14,
                                fontWeight: 600,
                                display: "block",
                                marginBottom: 4,
                              }}
                            >
                              Nota final (1.0 - 7.0)
                            </label>
                            <input
                              type="number"
                              min="1.0"
                              max="7.0"
                              step="0.1"
                              value={overrideFinalScore}
                              onChange={(e) =>
                                setOverrideFinalScore(e.target.value)
                              }
                              style={{
                                width: "100%",
                                padding: 8,
                                fontSize: 14,
                              }}
                            />
                          </div>

                          <div>
                            <label
                              style={{
                                fontSize: 14,
                                fontWeight: 600,
                                display: "block",
                                marginBottom: 4,
                              }}
                            >
                              Resumen
                            </label>
                            <textarea
                              value={overrideSummary}
                              onChange={(e) =>
                                setOverrideSummary(e.target.value)
                              }
                              rows={3}
                              style={{
                                width: "100%",
                                padding: 8,
                                fontSize: 14,
                              }}
                            />
                          </div>

                          <div>
                            <label
                              style={{
                                fontSize: 14,
                                fontWeight: 600,
                                display: "block",
                                marginBottom: 4,
                              }}
                            >
                              Fortalezas (una por línea)
                            </label>
                            <textarea
                              value={overrideStrengths}
                              onChange={(e) =>
                                setOverrideStrengths(e.target.value)
                              }
                              rows={3}
                              placeholder="Fortaleza 1&#10;Fortaleza 2&#10;Fortaleza 3"
                              style={{
                                width: "100%",
                                padding: 8,
                                fontSize: 14,
                              }}
                            />
                          </div>

                          <div>
                            <label
                              style={{
                                fontSize: 14,
                                fontWeight: 600,
                                display: "block",
                                marginBottom: 4,
                              }}
                            >
                              Debilidades (una por línea)
                            </label>
                            <textarea
                              value={overrideWeaknesses}
                              onChange={(e) =>
                                setOverrideWeaknesses(e.target.value)
                              }
                              rows={3}
                              placeholder="Debilidad 1&#10;Debilidad 2&#10;Debilidad 3"
                              style={{
                                width: "100%",
                                padding: 8,
                                fontSize: 14,
                              }}
                            />
                          </div>

                          <div>
                            <label
                              style={{
                                fontSize: 14,
                                fontWeight: 600,
                                display: "block",
                                marginBottom: 4,
                              }}
                            >
                              Sugerencias de mejora (una por línea)
                            </label>
                            <textarea
                              value={overrideSuggestions}
                              onChange={(e) =>
                                setOverrideSuggestions(e.target.value)
                              }
                              rows={3}
                              placeholder="Sugerencia 1&#10;Sugerencia 2&#10;Sugerencia 3"
                              style={{
                                width: "100%",
                                padding: 8,
                                fontSize: 14,
                              }}
                            />
                          </div>

                          <div>
                            <label
                              style={{
                                fontSize: 14,
                                fontWeight: 600,
                                display: "block",
                                marginBottom: 4,
                              }}
                            >
                              Comentario general
                            </label>
                            <textarea
                              value={overrideFeedback}
                              onChange={(e) =>
                                setOverrideFeedback(e.target.value)
                              }
                              rows={4}
                              style={{
                                width: "100%",
                                padding: 8,
                                fontSize: 14,
                              }}
                            />
                          </div>

                          <div
                            style={{ display: "flex", gap: 8, marginTop: 8 }}
                          >
                            <button
                              className="btn-primary"
                              onClick={saveTeacherOverride}
                              disabled={savingOverride}
                              style={{ flex: 1, padding: 10 }}
                            >
                              {savingOverride
                                ? "Guardando..."
                                : "Guardar cambios"}
                            </button>
                            <button
                              className="btn-secondary"
                              onClick={() => setEditingOverride(false)}
                              style={{ flex: 1, padding: 10 }}
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Two-column layout: main content + grade sidebar */}
                    <div className="modal-body">
                      {/* Main content column */}
                      <div className="modal-main">
                        {(modalMaterial?.teacherOverride?.summary ||
                          modalContent.parsed?.summary) && (
                          <div className="modal-section">
                            <strong>Resumen</strong>
                            {modalMaterial?.teacherOverride?.summary && (
                              <div
                                style={{
                                  fontSize: 12,
                                  color: "var(--accent)",
                                  marginBottom: 4,
                                }}
                              >
                                ✏️ Editado por docente
                              </div>
                            )}
                            <div
                              style={{
                                whiteSpace: "pre-wrap",
                                lineHeight: 1.6,
                                fontSize: 14,
                              }}
                            >
                              {modalMaterial?.teacherOverride?.summary ||
                                modalContent.parsed.summary}
                            </div>
                          </div>
                        )}

                        {(() => {
                          const overrideArr = Array.isArray(
                            modalMaterial?.teacherOverride?.strengths
                          )
                            ? modalMaterial?.teacherOverride?.strengths
                            : [];
                          const parsedArr = Array.isArray(
                            modalContent.parsed?.strengths
                          )
                            ? modalContent.parsed?.strengths
                            : [];
                          const toShow =
                            overrideArr.length > 0 ? overrideArr : parsedArr;
                          if (toShow.length === 0) return null;
                          return (
                            <div className="modal-section">
                              <strong>Fortalezas</strong>
                              {overrideArr.length > 0 && (
                                <div
                                  style={{
                                    fontSize: 12,
                                    color: "var(--accent)",
                                    marginBottom: 4,
                                  }}
                                >
                                  Editado por docente
                                </div>
                              )}
                              <ul>
                                {toShow.map((s: any, i: number) => (
                                  <li key={i}>{s}</li>
                                ))}
                              </ul>
                            </div>
                          );
                        })()}

                        {(() => {
                          const overrideArr = Array.isArray(
                            modalMaterial?.teacherOverride?.weaknesses
                          )
                            ? modalMaterial?.teacherOverride?.weaknesses
                            : [];
                          const parsedArr = Array.isArray(
                            modalContent.parsed?.weaknesses
                          )
                            ? modalContent.parsed?.weaknesses
                            : [];
                          const toShow =
                            overrideArr.length > 0 ? overrideArr : parsedArr;
                          if (toShow.length === 0) return null;
                          return (
                            <div className="modal-section">
                              <strong>Debilidades</strong>
                              {overrideArr.length > 0 && (
                                <div
                                  style={{
                                    fontSize: 12,
                                    color: "var(--accent)",
                                    marginBottom: 4,
                                  }}
                                >
                                  Editado por docente
                                </div>
                              )}
                              <ul>
                                {toShow.map((s: any, i: number) => (
                                  <li key={i}>{s}</li>
                                ))}
                              </ul>
                            </div>
                          );
                        })()}

                        {(() => {
                          const overrideArr = Array.isArray(
                            modalMaterial?.teacherOverride?.suggestions
                          )
                            ? modalMaterial?.teacherOverride?.suggestions
                            : [];
                          const parsedArr = Array.isArray(
                            modalContent.parsed?.suggestions
                          )
                            ? modalContent.parsed?.suggestions
                            : [];
                          const toShow =
                            overrideArr.length > 0 ? overrideArr : parsedArr;
                          if (toShow.length === 0) return null;
                          return (
                            <div className="modal-section">
                              <strong>Sugerencias</strong>
                              {overrideArr.length > 0 && (
                                <div
                                  style={{
                                    fontSize: 12,
                                    color: "var(--accent)",
                                    marginBottom: 4,
                                  }}
                                >
                                  Editado por docente
                                </div>
                              )}
                              <ul>
                                {toShow.map((s: any, i: number) => (
                                  <li key={i}>{s}</li>
                                ))}
                              </ul>
                            </div>
                          );
                        })()}

                        {(modalMaterial?.teacherOverride?.feedback ||
                          modalContent.parsed?.feedback) && (
                          <div className="modal-section">
                            <strong>Comentario general</strong>
                            {modalMaterial?.teacherOverride?.feedback && (
                              <div
                                style={{
                                  fontSize: 12,
                                  color: "var(--accent)",
                                  marginBottom: 4,
                                }}
                              >
                                Editado por docente
                              </div>
                            )}
                            <div
                              style={{
                                whiteSpace: "pre-wrap",
                                lineHeight: 1.6,
                                fontSize: 14,
                              }}
                            >
                              {modalMaterial?.teacherOverride?.feedback ||
                                modalContent.parsed?.feedback}
                            </div>
                          </div>
                        )}

                        {/* Sección de contexto usado removida (solo resultados visibles) */}

                        {/* Rubric items breakdown */}
                        {Array.isArray(modalContent.parsed?.items) &&
                          modalContent.parsed.items.length > 0 && (
                            <div className="modal-section">
                              <strong>Desglose por criterio</strong>
                              {showRubricDetails ? (
                                <div style={{ marginTop: 8 }}>
                                  {modalContent.parsed.items.map(
                                    (it: any, idx: number) => {
                                      // Try evaluationAssessment (new format) or score (old format)
                                      const score =
                                        typeof it.evaluationAssessment !==
                                        "undefined"
                                          ? it.evaluationAssessment
                                          : typeof it.score !== "undefined"
                                          ? it.score
                                          : null;

                                      return (
                                        <div
                                          key={idx}
                                          style={{
                                            borderBottom: "1px solid #eee",
                                            padding: "8px 0",
                                          }}
                                        >
                                          <div style={{ fontWeight: 700 }}>
                                            {it.criterion ||
                                              "Criterio " + (idx + 1)}
                                          </div>
                                          <div
                                            style={{
                                              fontSize: 13,
                                              color: "var(--text-light)",
                                              marginTop: 4,
                                            }}
                                          >
                                            Puntaje:{" "}
                                            <strong>
                                              {score !== null
                                                ? String(score)
                                                : "-"}
                                            </strong>
                                            {typeof it.teacherScore !==
                                              "undefined" && (
                                              <span
                                                style={{
                                                  marginLeft: 8,
                                                  fontSize: 12,
                                                }}
                                              >
                                                (Docente: {it.teacherScore})
                                              </span>
                                            )}
                                          </div>
                                          {it.expectedEvidence && (
                                            <div
                                              style={{
                                                marginTop: 6,
                                                fontSize: 12,
                                                color: "var(--text-light)",
                                                fontStyle: "italic",
                                              }}
                                            >
                                              Evidencia esperada:{" "}
                                              {it.expectedEvidence}
                                            </div>
                                          )}
                                          {it.comment && (
                                            <div
                                              style={{
                                                marginTop: 6,
                                                whiteSpace: "pre-wrap",
                                              }}
                                            >
                                              {it.comment}
                                            </div>
                                          )}
                                          {Array.isArray(
                                            it.suggestionsForTeacher
                                          ) &&
                                            it.suggestionsForTeacher.length >
                                              0 && (
                                              <div
                                                style={{
                                                  marginTop: 6,
                                                  fontSize: 12,
                                                  color: "var(--accent)",
                                                }}
                                              >
                                                💡 Sugerencias:{" "}
                                                {it.suggestionsForTeacher.join(
                                                  "; "
                                                )}
                                              </div>
                                            )}
                                        </div>
                                      );
                                    }
                                  )}
                                </div>
                              ) : (
                                <div
                                  style={{
                                    marginTop: 8,
                                    color: "var(--text-light)",
                                    fontSize: 13,
                                  }}
                                >
                                  Hay {modalContent.parsed.items.length}{" "}
                                  criterios evaluados. Usa "Mostrar desglose"
                                  para ver detalles.
                                </div>
                              )}
                            </div>
                          )}

                        {/* Debug panel removed as per request */}

                        {!modalContent.parsed && modalContent.body && (
                          <div
                            style={{
                              whiteSpace: "pre-wrap",
                              lineHeight: 1.6,
                              fontSize: 14,
                            }}
                          >
                            {String(modalContent.body)}
                          </div>
                        )}
                      </div>
                      {/* Grade sidebar column */}
                      <div className="modal-sidebar">
                        {gradeInfo && gradeInfo.grade != null ? (
                          <div className="grade-card">
                            <h4>Nota Final</h4>
                            <div
                              className="grade-value"
                              style={{
                                color: gradeInfo.passing
                                  ? "var(--success-color, #10b981)"
                                  : "var(--error-color, #ef4444)",
                              }}
                            >
                              {gradeInfo.grade.toFixed(2)}
                            </div>
                            <div className="grade-scale">Escala 0.1 - 7.0</div>
                            <div
                              className="grade-status"
                              style={{
                                color: gradeInfo.passing
                                  ? "var(--success-color, #10b981)"
                                  : "var(--error-color, #ef4444)",
                              }}
                            >
                              {gradeInfo.passing ? "✓ Aprobado" : "✗ Reprobado"}
                            </div>
                            <div
                              className="grade-source"
                              style={{
                                marginTop: 12,
                                fontSize: 12,
                                color: "var(--text-light)",
                              }}
                            >
                              Fuente: {gradeInfo.source}
                            </div>
                            {/* AI usage info (if available from parsed result) */}
                            {modalContent.parsed?.aiUsage && (
                              <div
                                className="ai-usage"
                                style={{ marginTop: 12 }}
                              >
                                <div
                                  style={{
                                    fontSize: 12,
                                    color: "var(--text-light)",
                                  }}
                                >
                                  Uso estimado de IA:{" "}
                                  <strong>
                                    {modalContent.parsed.aiUsage
                                      .aiUsagePercent ??
                                    modalContent.parsed.aiUsage
                                      .aiUsagePercent === 0
                                      ? String(
                                          modalContent.parsed.aiUsage
                                            .aiUsagePercent
                                        ) + "%"
                                      : "N/A"}
                                  </strong>
                                  {typeof modalContent.parsed.aiUsage
                                    .declaredByStudent === "boolean" && (
                                    <span
                                      style={{ marginLeft: 8, fontSize: 12 }}
                                    >
                                      {modalContent.parsed.aiUsage
                                        .declaredByStudent
                                        ? "(declared)"
                                        : ""}
                                    </span>
                                  )}
                                </div>
                                <div
                                  className="ai-usage-bar-wrapper"
                                  style={{ marginTop: 6 }}
                                >
                                  <div
                                    className="ai-usage-bar"
                                    style={{
                                      width: `${Math.min(
                                        Math.max(
                                          modalContent.parsed.aiUsage
                                            .aiUsagePercent || 0,
                                          0
                                        ),
                                        100
                                      )}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="grade-card">
                            <h4>Nota Final</h4>
                            <div
                              style={{
                                color: "var(--text-light)",
                                fontSize: 14,
                              }}
                            >
                              No se pudo calcular la nota
                            </div>
                          </div>
                        )}

                        {/* Status controls and publish button */}
                        <div className="grade-card" style={{ marginTop: 12 }}>
                          <h4>Estado de la evaluación</h4>
                          <select
                            value={currentStatus}
                            onChange={(e) => updateStatus(e.target.value)}
                            style={{
                              width: "100%",
                              padding: "8px",
                              marginTop: "8px",
                              fontSize: "14px",
                              borderRadius: "4px",
                              border: "1px solid var(--border-color)",
                              backgroundColor: "var(--card-bg)",
                              color: "var(--text-color)",
                            }}
                          >
                            <option value="pending_review">
                              Pendiente de revisión
                            </option>
                            <option value="published">Publicado</option>
                          </select>

                          {modalMaterial?.publishedAt && (
                            <div
                              style={{
                                marginTop: 8,
                                fontSize: 12,
                                color: "var(--text-light)",
                              }}
                            >
                              Publicado el:{" "}
                              {new Date(
                                modalMaterial.publishedAt
                              ).toLocaleString()}
                            </div>
                          )}
                        </div>

                        {/* Criteria list with bars */}
                        {modalContent.parsed?.items &&
                          modalContent.parsed.items.length > 0 && (
                            <div className="criteria-list">
                              <h4>Criterios</h4>
                              {modalContent.parsed.items.map(
                                (it: any, idx: number) => {
                                  // Try evaluationAssessment first (new format), fall back to score (old format)
                                  const score =
                                    typeof it.evaluationAssessment === "number"
                                      ? it.evaluationAssessment
                                      : typeof it.score === "number"
                                      ? it.score
                                      : 0;
                                  // evaluationAssessment is always 0-100 scale
                                  const pct = Math.min(Math.max(score, 0), 100);
                                  return (
                                    <div key={idx} className="criteria-item">
                                      <div className="criteria-name">
                                        {it.criterion || `Criterio ${idx + 1}`}
                                      </div>
                                      <div className="criteria-bar-wrapper">
                                        <div
                                          className="criteria-bar"
                                          style={{
                                            width: `${pct}%`,
                                          }}
                                        />
                                      </div>
                                      <div className="criteria-score">
                                        {score}
                                      </div>
                                    </div>
                                  );
                                }
                              )}
                            </div>
                          )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ color: "var(--text-light)", fontSize: 14 }}>
                    No hay contenido para mostrar
                  </div>
                )}
              </div>
            </div>

            {/* Right panel - Student selection */}
            <div
              style={{
                width: "340px",
                padding: "24px",
                display: "flex",
                flexDirection: "column",
                backgroundColor: "var(--card-bg)",
                borderRadius: "12px",
                overflow: "hidden",
              }}
            >
              <h4 style={{ margin: "0 0 12px 0", fontSize: 16 }}>
                Seleccionar estudiantes
              </h4>
              <div
                style={{
                  fontSize: 12,
                  color: "var(--text-light)",
                  marginBottom: 12,
                }}
              >
                Selecciona a qué estudiantes enviar esta evaluación
              </div>

              {(() => {
                // Filter students by material section if available
                const materialSection = modalMaterial?.sectionCode;
                let availableStudents = selectedCourse?.students || [];

                if (materialSection && selectedCourse?.sections) {
                  // Find the section and get its students
                  const section = selectedCourse.sections.find(
                    (s: any) => s.code === materialSection
                  );
                  if (section && section.students) {
                    const sectionStudentIds = section.students.map((s: any) =>
                      String(s._id || s)
                    );
                    availableStudents = availableStudents.filter(
                      (student: any) =>
                        sectionStudentIds.includes(String(student._id))
                    );
                  }
                }

                if (availableStudents.length === 0) {
                  return (
                    <div
                      style={{
                        fontSize: 13,
                        color: "var(--text-light)",
                        textAlign: "center",
                        padding: "32px 16px",
                      }}
                    >
                      {materialSection
                        ? `No hay estudiantes en la sección ${materialSection}`
                        : "No hay estudiantes inscritos en este curso"}
                    </div>
                  );
                }

                return (
                  <>
                    {materialSection && (
                      <div
                        style={{
                          padding: "8px 12px",
                          backgroundColor: "var(--primary-light, #ffbb00c7)",
                          borderRadius: 6,
                          marginBottom: 16,
                          fontSize: 13,
                          fontWeight: 500,
                        }}
                      >
                        Sección: {materialSection}
                      </div>
                    )}

                    {/* Student list with checkboxes */}
                    <div
                      style={{
                        flex: 1,
                        overflowY: "auto",
                        border: "1px solid var(--border)",
                        borderRadius: "6px",
                        backgroundColor: "var(--input-bg)",
                      }}
                    >
                      {availableStudents
                        .slice()
                        .sort((a: any, b: any) => {
                          const aLast = (a.apellido || "").toLowerCase();
                          const bLast = (b.apellido || "").toLowerCase();
                          if (aLast < bLast) return -1;
                          if (aLast > bLast) return 1;
                          const aFirst = (a.nombre || "").toLowerCase();
                          const bFirst = (b.nombre || "").toLowerCase();
                          if (aFirst < bFirst) return -1;
                          if (aFirst > bFirst) return 1;
                          return 0;
                        })
                        .map((student: any) => (
                          <label
                            key={student._id}
                            style={{
                              display: "flex",
                              alignItems: "flex-start",
                              padding: "10px 12px",
                              cursor: "pointer",
                              borderBottom:
                                "1px solid var(--border-light, #f3f4f6)",
                              backgroundColor:
                                selectedStudentsForPublish.includes(student._id)
                                  ? "var(--primary-light, rgba(5, 70, 248, 0.27))"
                                  : "transparent",
                              transition: "background-color 0.15s",
                            }}
                            onMouseEnter={(e) => {
                              if (
                                !selectedStudentsForPublish.includes(
                                  student._id
                                )
                              ) {
                                e.currentTarget.style.backgroundColor =
                                  "var(--surface)";
                              }
                            }}
                            onMouseLeave={(e) => {
                              if (
                                !selectedStudentsForPublish.includes(
                                  student._id
                                )
                              ) {
                                e.currentTarget.style.backgroundColor =
                                  "transparent";
                              }
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={selectedStudentsForPublish.includes(
                                student._id
                              )}
                              onChange={() =>
                                toggleStudentSelection(student._id)
                              }
                              style={{
                                marginRight: "10px",
                                marginTop: "2px",
                                cursor: "pointer",
                                flexShrink: 0,
                              }}
                            />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{
                                  fontSize: "13px",
                                  fontWeight: 500,
                                  color: "var(--text-color)",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {student.nombre} {student.apellido}
                              </div>
                              <div
                                style={{
                                  fontSize: "11px",
                                  color: "var(--text-light)",
                                  marginTop: 2,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {student.correo}
                              </div>
                            </div>
                          </label>
                        ))}
                    </div>

                    {/* Selection counter and publish button */}
                    <div
                      style={{
                        marginTop: 12,
                        fontSize: 12,
                        color: "var(--text-light)",
                        textAlign: "center",
                        marginBottom: 12,
                      }}
                    >
                      {selectedStudentsForPublish.length} de{" "}
                      {availableStudents.length} seleccionados
                    </div>

                    <button
                      className="btn-primary"
                      onClick={publishToStudent}
                      disabled={
                        publishing ||
                        currentStatus === "published" ||
                        selectedStudentsForPublish.length === 0
                      }
                      style={{
                        width: "100%",
                        padding: "12px",
                        fontSize: "14px",
                        fontWeight: 600,
                      }}
                    >
                      {publishing
                        ? "Publicando..."
                        : `Publicar a ${
                            selectedStudentsForPublish.length
                          } estudiante${
                            selectedStudentsForPublish.length !== 1 ? "s" : ""
                          }`}
                    </button>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Gestión de Secciones */}
      {sectionsModalOpen && selectedCourse && (
        <div
          className="modal-overlay fade-in"
          onClick={() => setSectionsModalOpen(false)}
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
          }}
        >
          <div
            className="modal scale-in"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "var(--card-bg)",
              borderRadius: 12,
              maxWidth: "900px",
              width: "90vw",
              maxHeight: "85vh",
              overflow: "auto",
              padding: 32,
              position: "relative",
            }}
          >
            <button
              className="modal-close-btn"
              onClick={() => setSectionsModalOpen(false)}
              aria-label="Cerrar"
              style={{
                position: "absolute",
                top: 16,
                right: 16,
                background: "transparent",
                border: "none",
                fontSize: 32,
                cursor: "pointer",
                color: "var(--text-light)",
                lineHeight: 1,
                padding: 0,
                width: 40,
                height: 40,
              }}
            >
              ×
            </button>

            <h2 style={{ marginBottom: 8, fontSize: 24 }}>
              Gestionar Secciones - {selectedCourse.title}
            </h2>
            <p style={{ color: "var(--text-light)", marginBottom: 24 }}>
              Crea y gestiona las secciones de tu curso. Asigna estudiantes a
              cada sección.
            </p>

            {/* Add new section */}
            <div
              style={{
                marginBottom: 32,
                padding: 24,
                background: "var(--surface)",
                borderRadius: 8,
                border: "1px solid var(--border)",
              }}
            >
              <h3 style={{ marginBottom: 16, fontSize: 18 }}>
                Agregar Nueva Sección
              </h3>
              <div
                style={{ display: "flex", gap: 12, alignItems: "flex-start" }}
              >
                <div style={{ flex: 1 }}>
                  <input
                    type="text"
                    placeholder="Ej: 001-D, 002-V"
                    value={newSectionCode}
                    onChange={(e) =>
                      setNewSectionCode(e.target.value.toUpperCase())
                    }
                    style={{
                      width: "100%",
                      padding: "12px 16px",
                      border: "1px solid var(--border)",
                      borderRadius: "6px",
                      fontSize: "14px",
                    }}
                    onKeyPress={(e) => {
                      if (e.key === "Enter" && newSectionCode.trim()) {
                        addSection();
                      }
                    }}
                  />
                  <div
                    style={{
                      fontSize: 12,
                      color: "var(--text-light)",
                      marginTop: 8,
                    }}
                  >
                    Formato: 3 dígitos + guión + D (Diurna) o V (Vespertina)
                  </div>
                </div>
                <button
                  className="primary"
                  onClick={addSection}
                  disabled={addingSection || !newSectionCode.trim()}
                  style={{
                    padding: "12px 24px",
                    whiteSpace: "nowrap",
                  }}
                >
                  {addingSection ? "Agregando..." : "+ Agregar"}
                </button>
              </div>
            </div>

            {/* Sections list */}
            <div>
              <h3 style={{ marginBottom: 16, fontSize: 18 }}>
                Secciones Actuales ({selectedCourse.sections?.length || 0})
              </h3>

              {selectedCourse.sections && selectedCourse.sections.length > 0 ? (
                <div style={{ display: "grid", gap: 16 }}>
                  {selectedCourse.sections.map((section: any) => (
                    <div
                      key={section.code || section._id}
                      style={{
                        border: "1px solid var(--border)",
                        borderRadius: 8,
                        padding: 20,
                        background: "var(--card-bg)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginBottom: 12,
                        }}
                      >
                        <div>
                          <h4
                            style={{ margin: 0, fontSize: 16, fontWeight: 600 }}
                          >
                            Sección {section.code}
                          </h4>
                          <div
                            style={{
                              fontSize: 13,
                              color: "var(--text-light)",
                              marginTop: 4,
                            }}
                          >
                            {section.code.endsWith("-D")
                              ? "Diurna"
                              : "Vespertina"}{" "}
                            • {section.students?.length || 0} estudiantes
                            inscritos
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button
                            className="ghost"
                            onClick={() => {
                              setImportSection(
                                importSection === section.code
                                  ? null
                                  : section.code
                              );
                              setImportPreview(null);
                            }}
                            style={{ padding: "8px 12px", fontSize: 13 }}
                          >
                            Importar Estudiantes (Excel)
                          </button>
                          <button
                            className="ghost"
                            onClick={() => {
                              if (bulkRemoveSection === section.code) {
                                setBulkRemoveSection(null);
                                setBulkSelected({});
                              } else {
                                setBulkRemoveSection(section.code);
                                setBulkSelected({});
                              }
                            }}
                            style={{ padding: "8px 12px", fontSize: 13 }}
                          >
                            {bulkRemoveSection === section.code
                              ? "Cancelar selección"
                              : "Eliminar varios"}
                          </button>
                          <button
                            className="ghost"
                            onClick={() => removeSection(section.code)}
                            style={{
                              padding: "8px 16px",
                              color: "var(--error-color, #ef4444)",
                              fontSize: 13,
                            }}
                          >
                            Eliminar
                          </button>
                        </div>
                      </div>

                      {importSection === section.code && (
                        <div
                          style={{
                            marginTop: 8,
                            padding: 12,
                            border: "1px dashed var(--border)",
                            borderRadius: 8,
                            background: "var(--surface)",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              gap: 8,
                              alignItems: "center",
                            }}
                          >
                            <input
                              type="file"
                              accept=".xlsx,.xls"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file || !selectedCourse) return;
                                setImportingExcel(true);
                                setImportPreview(null);
                                try {
                                  const token =
                                    localStorage.getItem("token") || "";
                                  const fd = new FormData();
                                  fd.append("file", file);
                                  const resp = await fetch(
                                    `http://localhost:4000/api/courses/${selectedCourse._id}/sections/${section.code}/upload-students`,
                                    {
                                      method: "POST",
                                      headers: {
                                        Authorization: `Bearer ${token}`,
                                      },
                                      body: fd,
                                    }
                                  );
                                  const data = await resp.json();
                                  if (!resp.ok)
                                    throw new Error(
                                      data.message || "Error al procesar Excel"
                                    );
                                  setImportPreview(data.preview || null);
                                } catch (err: any) {
                                  alert(
                                    err.message || "Error al importar Excel"
                                  );
                                  setImportPreview(null);
                                } finally {
                                  setImportingExcel(false);
                                }
                              }}
                            />
                            {importingExcel && (
                              <span
                                style={{
                                  fontSize: 13,
                                  color: "var(--text-light)",
                                }}
                              >
                                Procesando archivo...
                              </span>
                            )}
                          </div>
                          {importPreview && (
                            <div style={{ marginTop: 12 }}>
                              <div style={{ fontSize: 14, marginBottom: 8 }}>
                                Vista previa:
                                <strong>
                                  {" "}
                                  {importPreview.counts.new_user}
                                </strong>{" "}
                                nuevos,
                                <strong>
                                  {" "}
                                  {importPreview.counts.existing_user}
                                </strong>{" "}
                                existentes,
                                <strong>
                                  {" "}
                                  {importPreview.counts.error_format}
                                </strong>{" "}
                                errores
                              </div>
                              <div
                                style={{
                                  maxHeight: 220,
                                  overflowY: "auto",
                                  border: "1px solid var(--border)",
                                  borderRadius: 6,
                                }}
                              >
                                {(importPreview.items || []).map(
                                  (it: any, idx: number) => (
                                    <div
                                      key={idx}
                                      style={{
                                        display: "flex",
                                        justifyContent: "space-between",
                                        padding: "8px 10px",
                                        borderBottom: "1px solid var(--border)",
                                        fontSize: 13,
                                        background:
                                          it.status === "error_format"
                                            ? "#fff2f2"
                                            : it.status === "new_user"
                                            ? "#f0fff4"
                                            : "#f5f7ff",
                                      }}
                                    >
                                      <div>
                                        <div style={{ fontWeight: 600 }}>
                                          {it.nombre} {it.apellido}
                                        </div>
                                        <div
                                          style={{ color: "var(--text-light)" }}
                                        >
                                          RUT: {it.rut}{" "}
                                          {it.correo ? `• ${it.correo}` : ""}
                                        </div>
                                      </div>
                                      <div>
                                        {it.status === "error_format" && (
                                          <span style={{ color: "#ef4444" }}>
                                            Error: {it.reason}
                                          </span>
                                        )}
                                        {it.status === "new_user" && (
                                          <span style={{ color: "#059669" }}>
                                            Nuevo usuario
                                          </span>
                                        )}
                                        {it.status === "existing_user" && (
                                          <span style={{ color: "#2563eb" }}>
                                            Usuario existente
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  )
                                )}
                              </div>
                              <div
                                style={{
                                  display: "flex",
                                  gap: 8,
                                  marginTop: 10,
                                }}
                              >
                                <button
                                  className="primary"
                                  disabled={
                                    confirmingImport ||
                                    (importPreview.counts.error_format ?? 0) > 0
                                  }
                                  onClick={async () => {
                                    if (!selectedCourse || !importPreview)
                                      return;
                                    if (
                                      (importPreview.counts.error_format ?? 0) >
                                        0 &&
                                      !confirm(
                                        "Hay filas con error. ¿Continuar sólo con válidas?"
                                      )
                                    )
                                      return;
                                    setConfirmingImport(true);
                                    try {
                                      const token =
                                        localStorage.getItem("token") || "";
                                      const payload = {
                                        items: (
                                          importPreview.items || []
                                        ).filter(
                                          (it: any) =>
                                            it.status === "new_user" ||
                                            it.status === "existing_user"
                                        ),
                                      };
                                      const resp = await fetch(
                                        `http://localhost:4000/api/courses/${selectedCourse._id}/sections/${section.code}/confirm-students`,
                                        {
                                          method: "POST",
                                          headers: {
                                            "Content-Type": "application/json",
                                            Authorization: `Bearer ${token}`,
                                          },
                                          body: JSON.stringify(payload),
                                        }
                                      );
                                      const data = await resp.json();
                                      if (!resp.ok)
                                        throw new Error(
                                          data.message || "Error al confirmar"
                                        );
                                      // Update course with returned object
                                      setSelectedCourse(data.course);
                                      setCourses((prev) =>
                                        prev.map((c) =>
                                          c._id === data.course._id
                                            ? data.course
                                            : c
                                        )
                                      );
                                      setImportPreview(null);
                                      setImportSection(null);
                                      alert(
                                        `Creado: ${data.created}, Inscrito: ${data.enrolled}`
                                      );
                                    } catch (err: any) {
                                      alert(
                                        err.message || "Error al confirmar"
                                      );
                                    } finally {
                                      setConfirmingImport(false);
                                    }
                                  }}
                                >
                                  {confirmingImport
                                    ? "Confirmando..."
                                    : "Confirmar Registro"}
                                </button>
                                <button
                                  className="ghost"
                                  onClick={() => {
                                    setImportPreview(null);
                                  }}
                                >
                                  Limpiar
                                </button>
                                <button
                                  className="ghost"
                                  onClick={() => {
                                    setImportSection(null);
                                    setImportPreview(null);
                                  }}
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Students in this section */}
                      {section.students && section.students.length > 0 ? (
                        <div
                          style={{
                            marginTop: 12,
                            display: "grid",
                            gap: 8,
                          }}
                        >
                          {section.students
                            .slice()
                            .sort((a: any, b: any) => {
                              const aLast = (a.apellido || "").toLowerCase();
                              const bLast = (b.apellido || "").toLowerCase();
                              if (aLast < bLast) return -1;
                              if (aLast > bLast) return 1;
                              const aFirst = (a.nombre || "").toLowerCase();
                              const bFirst = (b.nombre || "").toLowerCase();
                              if (aFirst < bFirst) return -1;
                              if (aFirst > bFirst) return 1;
                              return 0;
                            })
                            .map((student: any) => (
                              <div
                                key={student._id || student}
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                  padding: "8px 12px",
                                  background: "var(--surface)",
                                  borderRadius: 6,
                                  fontSize: 13,
                                }}
                              >
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 8,
                                  }}
                                >
                                  {bulkRemoveSection === section.code && (
                                    <input
                                      type="checkbox"
                                      checked={!!bulkSelected[student._id]}
                                      onChange={(e) => {
                                        setBulkSelected((prev) => ({
                                          ...prev,
                                          [student._id]: e.target.checked,
                                        }));
                                      }}
                                    />
                                  )}
                                  <span style={{ fontWeight: 500 }}>
                                    {student.nombre} {student.apellido}
                                  </span>
                                  <span
                                    style={{
                                      color: "var(--text-light)",
                                      marginLeft: 8,
                                    }}
                                  >
                                    {student.correo}
                                  </span>
                                </div>
                                <button
                                  className="ghost"
                                  onClick={() =>
                                    removeStudentFromSection(
                                      student._id,
                                      section.code
                                    )
                                  }
                                  style={{
                                    padding: "4px 8px",
                                    fontSize: 12,
                                    color: "var(--error-color, #ef4444)",
                                  }}
                                  disabled={bulkRemoveSection === section.code}
                                >
                                  Remover
                                </button>
                              </div>
                            ))}
                        </div>
                      ) : (
                        <div
                          style={{
                            padding: "16px",
                            textAlign: "center",
                            color: "var(--text-light)",
                            fontSize: 13,
                            background: "var(--surface)",
                            borderRadius: 6,
                            marginTop: 12,
                          }}
                        >
                          No hay estudiantes en esta sección
                        </div>
                      )}

                      {bulkRemoveSection === section.code && (
                        <div
                          style={{
                            marginTop: 12,
                            padding: 12,
                            border: "1px solid var(--border)",
                            borderRadius: 8,
                            background: "var(--surface)",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 12,
                          }}
                        >
                          <div style={{ fontSize: 13 }}>
                            Seleccionados:{" "}
                            {Object.values(bulkSelected).filter(Boolean).length}
                          </div>
                          <div style={{ display: "flex", gap: 8 }}>
                            <button
                              className="ghost"
                              onClick={() => setBulkSelected({})}
                              disabled={bulkRemoving}
                            >
                              Limpiar selección
                            </button>
                            <button
                              className="primary"
                              disabled={
                                bulkRemoving ||
                                Object.values(bulkSelected).filter(Boolean)
                                  .length === 0
                              }
                              onClick={async () => {
                                const ids = Object.entries(bulkSelected)
                                  .filter(([_, v]) => v)
                                  .map(([id]) => id);
                                if (ids.length === 0) return;
                                if (
                                  !confirm(
                                    `¿Eliminar ${ids.length} estudiantes de la sección ${section.code}?`
                                  )
                                )
                                  return;
                                setBulkRemoving(true);
                                try {
                                  const token =
                                    localStorage.getItem("token") || "";
                                  const resp = await fetch(
                                    `http://localhost:4000/api/courses/${selectedCourse._id}/sections/${section.code}/students/bulk-remove`,
                                    {
                                      method: "POST",
                                      headers: {
                                        "Content-Type": "application/json",
                                        Authorization: `Bearer ${token}`,
                                      },
                                      body: JSON.stringify({ studentIds: ids }),
                                    }
                                  );
                                  const data = await resp.json();
                                  if (!resp.ok)
                                    throw new Error(
                                      data.message ||
                                        "Error en eliminación múltiple"
                                    );
                                  setSelectedCourse(data.course);
                                  setCourses((prev) =>
                                    prev.map((c) =>
                                      c._id === data.course._id
                                        ? data.course
                                        : c
                                    )
                                  );
                                  alert(`Removidos: ${data.removed}`);
                                  setBulkSelected({});
                                  setBulkRemoveSection(null);
                                } catch (err: any) {
                                  alert(
                                    err.message || "Error al remover múltiples"
                                  );
                                } finally {
                                  setBulkRemoving(false);
                                }
                              }}
                            >
                              {bulkRemoving
                                ? "Eliminando..."
                                : "Remover seleccionados"}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Add student to section button */}
                      <button
                        onClick={() => {
                          setSelectedSection(section.code);
                          // Aquí podrías abrir un sub-modal o expandir una sección de búsqueda
                        }}
                        style={{
                          marginTop: 12,
                          padding: "8px 12px",
                          fontSize: 13,
                          background: "transparent",
                          border: "1px dashed var(--border)",
                          borderRadius: 6,
                          cursor: "pointer",
                          width: "100%",
                          color: "var(--accent)",
                        }}
                      >
                        + Agregar estudiantes a esta sección
                      </button>

                      {selectedSection === section.code && (
                        <div
                          style={{
                            marginTop: 12,
                            border: "1px solid var(--border)",
                            borderRadius: 8,
                            padding: 12,
                          }}
                        >
                          <div style={{ display: "flex", gap: 8 }}>
                            <input
                              type="text"
                              placeholder="Buscar por correo, RUT o nombre..."
                              value={sectionSearchQuery}
                              onChange={(e) => {
                                searchStudentsInCourse(e.target.value);
                              }}
                              style={{
                                flex: 1,
                                padding: "10px 12px",
                                border: "1px solid var(--border)",
                                borderRadius: 6,
                                fontSize: 14,
                              }}
                            />
                            <button
                              className="ghost"
                              onClick={() => {
                                setSectionSearchQuery("");
                                setSectionSearchResults([]);
                                setSelectedSection(null);
                              }}
                              style={{ padding: "10px 12px" }}
                            >
                              Cerrar
                            </button>
                          </div>

                          {sectionSearching && (
                            <div style={{ padding: 12, textAlign: "center" }}>
                              <span style={{ color: "var(--text-light)" }}>
                                Buscando...
                              </span>
                            </div>
                          )}

                          {!sectionSearching &&
                            sectionSearchResults.length > 0 && (
                              <div
                                style={{
                                  marginTop: 8,
                                  maxHeight: 240,
                                  overflowY: "auto",
                                  borderTop: "1px solid var(--border)",
                                }}
                              >
                                {sectionSearchResults.map(
                                  (stu: any, idx: number) => {
                                    // Verificar si ya está en alguna sección del curso
                                    const enrolledSection = (
                                      selectedCourse.sections || []
                                    ).find((s: any) =>
                                      (s.students || []).some(
                                        (sid: any) =>
                                          String(sid._id || sid) ===
                                          String(stu._id)
                                      )
                                    );
                                    const alreadyHere =
                                      enrolledSection &&
                                      enrolledSection.code === section.code;
                                    const inOther =
                                      enrolledSection &&
                                      enrolledSection.code !== section.code;
                                    return (
                                      <div
                                        key={stu._id || idx}
                                        style={{
                                          display: "flex",
                                          justifyContent: "space-between",
                                          alignItems: "center",
                                          padding: "10px 0",
                                          borderBottom:
                                            "1px solid var(--border)",
                                        }}
                                      >
                                        <div>
                                          <div style={{ fontWeight: 600 }}>
                                            {stu.nombre} {stu.apellido}
                                          </div>
                                          <div
                                            style={{
                                              fontSize: 12,
                                              color: "var(--text-light)",
                                            }}
                                          >
                                            {stu.correo}{" "}
                                            {inOther &&
                                              `• Ya está en ${enrolledSection.code}`}
                                          </div>
                                        </div>
                                        <button
                                          className={
                                            alreadyHere || inOther
                                              ? "ghost"
                                              : "primary"
                                          }
                                          disabled={alreadyHere || inOther}
                                          onClick={async () => {
                                            await addStudentToSection(
                                              stu._id,
                                              section.code
                                            );
                                            setSectionSearchQuery("");
                                            setSectionSearchResults([]);
                                          }}
                                          style={{
                                            padding: "6px 12px",
                                            fontSize: 13,
                                          }}
                                        >
                                          {alreadyHere
                                            ? "Ya en la sección"
                                            : inOther
                                            ? "En otra sección"
                                            : "Agregar"}
                                        </button>
                                      </div>
                                    );
                                  }
                                )}
                              </div>
                            )}

                          {!sectionSearching &&
                            sectionSearchQuery.length >= 2 &&
                            sectionSearchResults.length === 0 && (
                              <div
                                style={{
                                  padding: 12,
                                  color: "var(--text-light)",
                                  textAlign: "center",
                                }}
                              >
                                No se encontraron estudiantes
                              </div>
                            )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  style={{
                    padding: "60px 20px",
                    textAlign: "center",
                    color: "var(--text-light)",
                    background: "var(--surface)",
                    borderRadius: 8,
                  }}
                >
                  <p style={{ fontSize: 16, marginBottom: 8 }}>
                    No hay secciones creadas aún
                  </p>
                  <p style={{ fontSize: 14 }}>
                    Usa el formulario arriba para crear tu primera sección
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* AI Error Report Modal */}
      <ReportAIErrorModal
        isOpen={reportAIModalOpen}
        onClose={() => setReportAIModalOpen(false)}
        material={modalMaterial}
        courseId={selectedCourse?._id || ""}
        onReportSubmitted={() => {
          console.log("Report submitted successfully");
          // Reload reports if we're on that tab
          if (activeTab === "myReports") {
            void fetchMyReports();
          }
        }}
      />
    </div>
  );
}
