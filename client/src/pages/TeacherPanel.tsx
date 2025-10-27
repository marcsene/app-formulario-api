import React, { useEffect, useState, useMemo, memo } from "react";
import "../pages/styles/RegisterStyle.css";
import "../pages/styles/TeacherPanel.css";
import "../pages/styles/TeacherPanelForm.css";
import logoDuoc from "../assets/logo-duoc.png";
import coeviaWhite from "../assets/COEVIA_LOGO_BLANCO.png";
import Sidebar from "../components/Sidebar";
import { useNavigate } from "react-router-dom";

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
  const [evaluationFile, setEvaluationFile] = useState<File | null>(null);
  const [rubricFile, setRubricFile] = useState<File | null>(null);
  const [aiPrompt, setAiPrompt] = useState<string>("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  // Key to force file input reset when clearing form
  const [fileInputKey, setFileInputKey] = useState(0);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalContent, setModalContent] = useState<any>(null);
  const [showRubricDetails, setShowRubricDetails] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  // Memoize heavy stringification and extractor output only when debug panel is open
  const rawExtractor = useMemo(() => {
    if (!showDebug || !modalContent || !modalContent.body) return null;
    try {
      return modalContent.body._extractor
        ? String(modalContent.body._extractor)
        : null;
    } catch (e) {
      return null;
    }
  }, [modalContent, showDebug]);

  const rawBodyString = useMemo(() => {
    if (!showDebug || !modalContent || !modalContent.body) return null;
    try {
      return JSON.stringify(modalContent.body, null, 2);
    } catch (e) {
      try {
        return String(modalContent.body);
      } catch (ee) {
        return null;
      }
    }
  }, [modalContent, showDebug]);

  // Compute a final grade to display in the sidebar.
  // Logic:
  // - If parsed.finalScore exists and is numeric, use it (assumed 0.1-7.0 scale)
  // - Else if parsed.scorePercent exists (0-100), map linearly to 1.0-7.0 using Chilean formula
  // - Else if parsed.score exists (0-100), map linearly to 1.0-7.0
  // - Else if parsed.items with evaluationAssessment exist, calculate average and map
  // - Passing threshold: 4.0
  const gradeInfo = useMemo(() => {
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
  }, [modalContent]);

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
      setMaterials(data || []);
      return data || [];
    } catch (err) {
      console.error(err);
      setMaterials([]);
      return [];
    }
  }

  const handleUpload = async () => {
    if (!selectedCourse || !evaluationFile || !rubricFile) {
      setUploadError("Por favor selecciona curso, evaluación y rúbrica.");
      return;
    }
    setUploading(true);
    setUploadError(null);
    setUploadProgress(0);

    try {
      const token = localStorage.getItem("token");
      const formData = new FormData();
      formData.append("unit", unit);
      formData.append("evaluation", evaluationFile);
      formData.append("rubric", rubricFile);
      if (aiPrompt.trim()) formData.append("aiPrompt", aiPrompt.trim());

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

      // Poll for AI result for up to 120s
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
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )[0];
        if (candidate && candidate.aiResult && candidate.aiResult.ok) {
          uploadedMaterial = candidate;
          break;
        }
      }

      // Clear form after successful upload and analysis
      resetUploadForm();
      setUploading(false);

      if (uploadedMaterial && uploadedMaterial.aiResult) {
        alert("✅ Material subido y analizado exitosamente");
        // Auto-open modal
        setModalContent(uploadedMaterial.aiResult);
        setModalOpen(true);
      } else {
        alert(
          "Material subido, pero el análisis aún no está listo. Revisa el historial en unos momentos."
        );
      }
    } catch (err: any) {
      setUploadError(err.message || "Error desconocido");
      setUploading(false);
    }
  };

  const [materials, setMaterials] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<"upload" | "history">("upload");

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
                <div className="menu-item">Secciones</div>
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
                      <label>Unidad</label>
                      <select
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                      >
                        <option>Unidad 1</option>
                        <option>Unidad 2</option>
                        <option>Unidad 3</option>
                      </select>
                    </div>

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
                      {/* Group materials by unit */}
                      {(() => {
                        const groups: Record<string, any[]> = {};
                        for (const m of materials) {
                          const u = m.unit || "Sin unidad";
                          if (!groups[u]) groups[u] = [];
                          groups[u].push(m);
                        }
                        return Object.keys(groups).map((unitName) => (
                          <div key={unitName} className="history-unit-group">
                            <h4>{unitName}</h4>
                            <ul>
                              {groups[unitName].map((m, idx) => (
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
                                              setModalContent(m.aiResult);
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
                        ));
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
                    <p
                      className="muted"
                      style={{ maxWidth: 760, color: "#000000ff" }}
                    >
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
          onClick={() => setModalOpen(false)}
        >
          <div className="modal scale-in" onClick={(e) => e.stopPropagation()}>
            <button
              className="modal-close-btn"
              onClick={() => setModalOpen(false)}
              aria-label="Cerrar"
            >
              ×
            </button>

            <h3>Análisis AI</h3>

            <div style={{ marginTop: 20 }}>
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
                    <button
                      className="btn-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowDebug((s) => !s);
                      }}
                    >
                      {showDebug ? "Ocultar debug" : "Mostrar debug"}
                    </button>
                  </div>

                  {/* Two-column layout: main content + grade sidebar */}
                  <div className="modal-body">
                    {/* Main content column */}
                    <div className="modal-main">
                      {modalContent.parsed?.summary && (
                        <div className="modal-section">
                          <strong>Resumen</strong>
                          <div
                            style={{
                              whiteSpace: "pre-wrap",
                              lineHeight: 1.6,
                              fontSize: 14,
                            }}
                          >
                            {modalContent.parsed.summary}
                          </div>
                        </div>
                      )}

                      {Array.isArray(modalContent.parsed?.strengths) &&
                        modalContent.parsed.strengths.length > 0 && (
                          <div className="modal-section">
                            <strong>Fortalezas</strong>
                            <ul>
                              {modalContent.parsed.strengths.map(
                                (s: any, i: number) => (
                                  <li key={i}>{s}</li>
                                )
                              )}
                            </ul>
                          </div>
                        )}

                      {Array.isArray(modalContent.parsed?.weaknesses) &&
                        modalContent.parsed.weaknesses.length > 0 && (
                          <div className="modal-section">
                            <strong>Debilidades</strong>
                            <ul>
                              {modalContent.parsed.weaknesses.map(
                                (s: any, i: number) => (
                                  <li key={i}>{s}</li>
                                )
                              )}
                            </ul>
                          </div>
                        )}

                      {Array.isArray(modalContent.parsed?.suggestions) &&
                        modalContent.parsed.suggestions.length > 0 && (
                          <div className="modal-section">
                            <strong>Sugerencias</strong>
                            <ul>
                              {modalContent.parsed.suggestions.map(
                                (s: any, i: number) => (
                                  <li key={i}>{s}</li>
                                )
                              )}
                            </ul>
                          </div>
                        )}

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
                                Hay {modalContent.parsed.items.length} criterios
                                evaluados. Usa "Mostrar desglose" para ver
                                detalles.
                              </div>
                            )}
                          </div>
                        )}

                      {/* Debug / raw output section */}
                      {showDebug && (
                        <div
                          className="modal-section"
                          style={{ marginTop: 12 }}
                        >
                          <strong>Debug / Raw</strong>
                          <div
                            style={{
                              marginTop: 8,
                              fontSize: 13,
                              color: "var(--text-light)",
                            }}
                          >
                            <div style={{ marginBottom: 8 }}>
                              <strong>Prompt usado:</strong>
                              <div
                                style={{ whiteSpace: "pre-wrap", marginTop: 6 }}
                              >
                                {modalContent.promptUsed || "(no disponible)"}
                              </div>
                            </div>

                            {modalContent.body &&
                              modalContent.body._extractor && (
                                <div style={{ marginBottom: 8 }}>
                                  <strong>Extractor output:</strong>
                                  <pre
                                    style={{
                                      whiteSpace: "pre-wrap",
                                      background: "#fafafa",
                                      padding: 8,
                                      borderRadius: 4,
                                    }}
                                  >
                                    {String(modalContent.body._extractor)}
                                  </pre>
                                </div>
                              )}

                            <div>
                              <strong>Raw body:</strong>
                              <pre
                                style={{
                                  whiteSpace: "pre-wrap",
                                  background: "#fafafa",
                                  padding: 8,
                                  borderRadius: 4,
                                }}
                              >
                                {(() => {
                                  try {
                                    return JSON.stringify(
                                      modalContent.body,
                                      null,
                                      2
                                    );
                                  } catch (e) {
                                    return String(modalContent.body);
                                  }
                                })()}
                              </pre>
                            </div>
                          </div>
                        </div>
                      )}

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
                            <div className="ai-usage" style={{ marginTop: 12 }}>
                              <div
                                style={{
                                  fontSize: 12,
                                  color: "var(--text-light)",
                                }}
                              >
                                Uso estimado de IA:{" "}
                                <strong>
                                  {modalContent.parsed.aiUsage.aiUsagePercent ??
                                  modalContent.parsed.aiUsage.aiUsagePercent ===
                                    0
                                    ? String(
                                        modalContent.parsed.aiUsage
                                          .aiUsagePercent
                                      ) + "%"
                                    : "N/A"}
                                </strong>
                                {typeof modalContent.parsed.aiUsage
                                  .declaredByStudent === "boolean" && (
                                  <span style={{ marginLeft: 8, fontSize: 12 }}>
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
                            style={{ color: "var(--text-light)", fontSize: 14 }}
                          >
                            No se pudo calcular la nota
                          </div>
                        </div>
                      )}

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
        </div>
      )}
    </div>
  );
}
