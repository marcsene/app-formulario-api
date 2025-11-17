import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import "../pages/styles/TeacherPanel.css";
import logoDuoc from "../assets/logo-duoc.png";
import coeviaWhite from "../assets/COEVIA_LOGO_BLANCO.png";
import Sidebar from "../components/Sidebar";
import IndividualStudentAnalysisStudent from "../components/analytics/IndividualStudentAnalysisStudent";

export default function StudentPanel() {
  const navigate = useNavigate();

  // State
  const [courses, setCourses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [studentName, setStudentName] = useState<string | null>(null);
  const [selectedCourse, setSelectedCourse] = useState<any | null>(null);

  // Modal state for viewing evaluations
  const [modalOpen, setModalOpen] = useState(false);
  const [modalContent, setModalContent] = useState<any>(null);
  const [modalMaterial, setModalMaterial] = useState<any>(null);

  // State for analysis view
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [selectedEvaluation, setSelectedEvaluation] = useState<any | null>(
    null
  );

  // Fetch courses where student is enrolled
  useEffect(() => {
    const token = localStorage.getItem("token");
    const userId = localStorage.getItem("userId");
    if (!token || !userId) {
      setLoading(false);
      return;
    }

    // Fetch user info to get student name
    fetch(`http://localhost:4000/api/users/${userId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((user) => {
        if (user.nombre) {
          setStudentName(`${user.nombre} ${user.apellido || ""}`.trim());
        }
      })
      .catch((err) => console.error("Error fetching user:", err));

    // Fetch courses where student is enrolled
    fetch(`http://localhost:4000/api/courses`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((allCourses) => {
        // Filter courses where this student is in the students array
        const enrolledCourses = (allCourses || []).filter((course: any) =>
          (course.students || []).some(
            (s: any) => String(s._id || s) === String(userId)
          )
        );
        setCourses(enrolledCourses);
        setLoading(false);
      })
      .catch((err) => {
        console.error("Error fetching courses:", err);
        setLoading(false);
      });
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("userId");
    localStorage.removeItem("userPerfil");
    navigate("/");
  };

  // Load materials for selected course
  const loadMaterials = async (courseId: string) => {
    const token = localStorage.getItem("token");
    try {
      const res = await fetch(
        `http://localhost:4000/api/courses/${courseId}/materials`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const mats = await res.json();
      const course = courses.find((c) => c._id === courseId);
      if (course) {
        setSelectedCourse({ ...course, materials: mats || [] });
      }
    } catch (err) {
      console.error("Error loading materials:", err);
    }
  };

  // Handle course selection
  const handleCourseSelect = (course: any) => {
    setSelectedCourse(course);
    loadMaterials(course._id);
  };

  // Calculate grade info from AI result
  const gradeInfo = useMemo(() => {
    if (!modalMaterial) return null;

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
      grade = 1.0 + (parsed.scorePercent / 100) * 6.0;
      source = "scorePercent";
    } else if (typeof parsed.score === "number") {
      grade = 1.0 + (parsed.score / 100) * 6.0;
      source = "score";
    } else if (Array.isArray(parsed.items) && parsed.items.length > 0) {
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
        grade = 1.0 + (avg / 100) * 6.0;
        source = "itemsAvg";
      }
    }

    const passing = grade != null ? grade >= 4.0 : null;
    return { grade, source, passing };
  }, [modalContent, modalMaterial]);

  if (loading) {
    return (
      <div style={{ padding: 50, textAlign: "center" }}>
        <p>Cargando...</p>
      </div>
    );
  }

  return (
    <div className="teacher-page">
      {/* Banner igual que TeacherPanel */}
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
            <div className="teacher-name">{studentName || "Estudiante"}</div>
            <div className="teacher-role">Panel de Estudiante</div>
          </div>
          <div className="actions-menu">
            <button className="ghost" onClick={handleLogout}>
              Cerrar sesión
            </button>
          </div>
        </div>
      </div>

      {/* Layout con sidebar y contenido principal */}
      <div className="teacher-layout">
        <Sidebar
          items={courses}
          activeId={selectedCourse?._id || null}
          onSelect={handleCourseSelect}
          // Only show the student's own section for the active course
          onlyStudentOwnSection
          currentUserId={localStorage.getItem("userId") || undefined}
        />

        <main className="teacher-main">
          {courses.length === 0 ? (
            <div style={{ padding: "40px 0", textAlign: "center" }}>
              <p style={{ color: "var(--text-light)" }}>
                No estás inscrito en ningún curso aún. Tu docente debe agregarte
                a un curso.
              </p>
            </div>
          ) : !selectedCourse ? (
            <div style={{ padding: "40px 0" }}>
              <h2 style={{ fontSize: 24, fontWeight: 600, marginBottom: 12 }}>
                Bienvenido/a, {studentName || "Estudiante"}
              </h2>
              <p style={{ color: "var(--text-light)" }}>
                Selecciona un curso del menú lateral para ver tus evaluaciones.
              </p>
            </div>
          ) : (
            <div>
              {/* Tabs for switching between views */}
              <div
                style={{
                  marginBottom: 24,
                  borderBottom: "2px solid var(--border)",
                }}
              >
                <div style={{ display: "flex", gap: 32 }}>
                  <button
                    onClick={() => setShowAnalysis(false)}
                    style={{
                      padding: "12px 0",
                      background: "transparent",
                      border: "none",
                      borderBottom: !showAnalysis
                        ? "3px solid var(--accent)"
                        : "3px solid transparent",
                      fontSize: 16,
                      fontWeight: 600,
                      color: !showAnalysis
                        ? "var(--text-dark)"
                        : "var(--text-light)",
                      cursor: "pointer",
                      marginBottom: -2,
                      transition: "all 0.2s",
                    }}
                  >
                    Historial de Evaluaciones
                  </button>
                  <button
                    onClick={() => setShowAnalysis(true)}
                    style={{
                      padding: "12px 0",
                      background: "transparent",
                      border: "none",
                      borderBottom: showAnalysis
                        ? "3px solid var(--accent)"
                        : "3px solid transparent",
                      fontSize: 16,
                      fontWeight: 600,
                      color: showAnalysis
                        ? "var(--text-dark)"
                        : "var(--text-light)",
                      cursor: "pointer",
                      marginBottom: -2,
                      transition: "all 0.2s",
                    }}
                  >
                    Análisis Individual
                  </button>
                </div>
              </div>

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
                {selectedCourse.code && (
                  <div
                    style={{
                      fontSize: 14,
                      color: "var(--text-light)",
                      marginTop: 6,
                      fontWeight: 500,
                    }}
                  >
                    Código: {selectedCourse.code}
                  </div>
                )}
              </div>

              {!showAnalysis ? (
                /* Historial view */
                <div className="history-section">
                  <h3>Mis Evaluaciones</h3>
                  {(() => {
                    const userId = localStorage.getItem("userId");
                    console.log("[STUDENT DEBUG] Current userId:", userId);
                    console.log(
                      "[STUDENT DEBUG] Total materials:",
                      selectedCourse.materials?.length
                    );

                    const publishedMaterials = (
                      selectedCourse.materials || []
                    ).filter((m: any, index: number) => {
                      console.log(`[STUDENT DEBUG] Material ${index}:`, {
                        unit: m.unit,
                        evaluation: m.evaluation,
                        status: m.status,
                        hasAiResult: !!m.aiResult,
                        publishedToStudents: m.publishedToStudents,
                        publishedAt: m.publishedAt,
                      });

                      // Must be published and have aiResult
                      if (m.status !== "published" || !m.aiResult) {
                        console.log(
                          `[STUDENT DEBUG] Material ${index} REJECTED: status="${
                            m.status
                          }", hasAiResult=${!!m.aiResult}`
                        );
                        return false;
                      }

                      // If publishedToStudents exists and has items, check if current user is in the list
                      if (
                        m.publishedToStudents &&
                        Array.isArray(m.publishedToStudents)
                      ) {
                        const isIncluded = m.publishedToStudents.some(
                          (id: any) => {
                            const studentId = String(id._id || id);
                            const match = studentId === String(userId);
                            console.log("[STUDENT DEBUG] Comparing:", {
                              studentId,
                              userId,
                              match,
                            });
                            return match;
                          }
                        );
                        console.log(
                          `[STUDENT DEBUG] Material ${index} - Is user in publishedToStudents?`,
                          isIncluded
                        );
                        return isIncluded;
                      }

                      // If publishedToStudents doesn't exist or is empty, show to all enrolled students (legacy behavior)
                      console.log(
                        `[STUDENT DEBUG] Material ${index} - No publishedToStudents, showing to all (legacy)`
                      );
                      return true;
                    });

                    console.log(
                      "[STUDENT DEBUG] Filtered materials count:",
                      publishedMaterials.length
                    );

                    if (publishedMaterials.length === 0) {
                      return (
                        <div
                          style={{
                            padding: "40px 0",
                            textAlign: "center",
                            color: "var(--text-light)",
                          }}
                        >
                          <p>No tienes evaluaciones publicadas aún.</p>
                        </div>
                      );
                    }

                    // Group by unit
                    const byUnit = publishedMaterials.reduce(
                      (acc: any, m: any) => {
                        const u = m.unit || "Sin unidad";
                        if (!acc[u]) acc[u] = [];
                        acc[u].push(m);
                        return acc;
                      },
                      {}
                    );

                    return Object.keys(byUnit)
                      .sort()
                      .map((unitName) => (
                        <div key={unitName} className="history-unit">
                          <h4 className="unit-title">{unitName}</h4>
                          <ul className="history-list">
                            {byUnit[unitName].map((m: any, idx: number) => (
                              <li key={idx} className="history-item">
                                <div className="history-item-content">
                                  <div className="history-item-files">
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
                                      Publicado:{" "}
                                      {new Date(
                                        m.publishedAt || m.createdAt
                                      ).toLocaleString()}
                                    </span>
                                  </div>

                                  <div className="history-item-ai">
                                    <div className="ai-status">
                                      Evaluación disponible
                                    </div>
                                    <button
                                      className="btn-link"
                                      onClick={() => {
                                        setModalContent(m.aiResult);
                                        setModalMaterial(m);
                                        setModalOpen(true);
                                      }}
                                    >
                                      Ver mi evaluación
                                    </button>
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
                /* Analysis view */
                <div>
                  <div style={{ marginBottom: 24 }}>
                    <h3
                      style={{ fontSize: 20, fontWeight: 600, marginBottom: 8 }}
                    >
                      Análisis Individual de Estudiante
                    </h3>
                    <p style={{ color: "var(--text-light)", fontSize: 14 }}>
                      Revisa el desempeño detallado de un estudiante en una
                      evaluación específica
                    </p>
                  </div>

                  {/* Evaluation selector */}
                  {(() => {
                    const userId = localStorage.getItem("userId");
                    const publishedMaterials = (
                      selectedCourse.materials || []
                    ).filter((m: any) => {
                      if (m.status !== "published" || !m.aiResult) return false;
                      if (
                        m.publishedToStudents &&
                        Array.isArray(m.publishedToStudents)
                      ) {
                        return m.publishedToStudents.some(
                          (id: any) => String(id._id || id) === String(userId)
                        );
                      }
                      return true;
                    });

                    console.log(
                      "[ANALYSIS DEBUG] All published materials:",
                      publishedMaterials
                    );

                    if (publishedMaterials.length === 0) {
                      return (
                        <div
                          style={{
                            padding: "40px 0",
                            textAlign: "center",
                            color: "var(--text-light)",
                          }}
                        >
                          <p>
                            No tienes evaluaciones publicadas para analizar.
                          </p>
                        </div>
                      );
                    }

                    return (
                      <>
                        <div style={{ marginBottom: 24 }}>
                          <label
                            style={{
                              display: "block",
                              marginBottom: 8,
                              fontWeight: 500,
                            }}
                          >
                            Selecciona una evaluación:
                          </label>
                          <select
                            value={
                              selectedEvaluation
                                ? String(
                                    selectedEvaluation.index ||
                                      selectedEvaluation._id ||
                                      ""
                                  )
                                : ""
                            }
                            onChange={(e) => {
                              const value = e.target.value;
                              const material = publishedMaterials.find(
                                (m: any) =>
                                  String(m._id || m.index || "") === value
                              );
                              console.log(
                                "[ANALYSIS DEBUG] Looking for value:",
                                value
                              );
                              console.log(
                                "[ANALYSIS DEBUG] Selected material:",
                                material
                              );
                              console.log(
                                "[ANALYSIS DEBUG] aiResult:",
                                material?.aiResult
                              );
                              console.log(
                                "[ANALYSIS DEBUG] parsed:",
                                material?.aiResult?.parsed
                              );
                              console.log(
                                "[ANALYSIS DEBUG] items:",
                                material?.aiResult?.parsed?.items
                              );
                              console.log(
                                "[ANALYSIS DEBUG] finalScore:",
                                material?.aiResult?.parsed?.finalScore
                              );
                              console.log(
                                "[ANALYSIS DEBUG] teacherOverride:",
                                material?.teacherOverride
                              );
                              setSelectedEvaluation(material || null);
                            }}
                            style={{
                              width: "100%",
                              maxWidth: 500,
                              padding: "10px 12px",
                              border: "1px solid var(--border)",
                              borderRadius: 8,
                              fontSize: 14,
                              background: "var(--input-bg)",
                              color: "var(--text-dark)",
                            }}
                          >
                            <option value="">
                              -- Selecciona una evaluación --
                            </option>
                            {publishedMaterials.map((m: any, idx: number) => {
                              const evalName =
                                m.evaluationName ||
                                m.evaluation ||
                                m.unit ||
                                "Sin nombre";
                              const unitInfo = m.unit ? `${m.unit}` : "";
                              const dateInfo = m.publishedAt
                                ? new Date(m.publishedAt).toLocaleDateString()
                                : "";
                              const uniqueKey = m._id || m.index || idx;
                              return (
                                <option
                                  key={uniqueKey}
                                  value={String(uniqueKey)}
                                >
                                  {evalName} {unitInfo && `- ${unitInfo}`}{" "}
                                  {dateInfo && `(${dateInfo})`}
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        {/* Show debug info */}

                        {selectedEvaluation &&
                        selectedEvaluation.aiResult &&
                        selectedEvaluation.aiResult.parsed ? (
                          <IndividualStudentAnalysisStudent
                            studentName={studentName || "Estudiante"}
                            evaluationName={
                              selectedEvaluation.evaluationName ||
                              selectedEvaluation.evaluation ||
                              selectedEvaluation.unit ||
                              "Evaluación"
                            }
                            finalScore={
                              selectedEvaluation.teacherOverride?.finalScore ??
                              selectedEvaluation.aiResult.parsed?.finalScore ??
                              (() => {
                                const parsed =
                                  selectedEvaluation.aiResult.parsed;
                                if (typeof parsed?.scorePercent === "number") {
                                  return (
                                    1.0 + (parsed.scorePercent / 100) * 6.0
                                  );
                                }
                                if (typeof parsed?.score === "number") {
                                  return 1.0 + (parsed.score / 100) * 6.0;
                                }
                                if (
                                  Array.isArray(parsed?.items) &&
                                  parsed.items.length > 0
                                ) {
                                  const vals = parsed.items
                                    .map((it: any) =>
                                      typeof it.evaluationAssessment ===
                                      "number"
                                        ? it.evaluationAssessment
                                        : typeof it.score === "number"
                                        ? it.score
                                        : null
                                    )
                                    .filter((v: any) => v != null);
                                  if (vals.length > 0) {
                                    const avg =
                                      vals.reduce(
                                        (a: number, b: number) => a + b,
                                        0
                                      ) / vals.length;
                                    return 1.0 + (avg / 100) * 6.0;
                                  }
                                }
                                return 4.0;
                              })()
                            }
                            criteria={
                              selectedEvaluation.aiResult.parsed?.items?.map(
                                (item: any) => ({
                                  criterion: item.criterion || "Sin nombre",
                                  score:
                                    typeof item.evaluationAssessment ===
                                    "number"
                                      ? item.evaluationAssessment
                                      : typeof item.score === "number"
                                      ? item.score
                                      : 0,
                                  comment: item.comment || "",
                                  maxScore: 100,
                                })
                              ) || []
                            }
                          />
                        ) : selectedEvaluation ? (
                          <div
                            style={{
                              padding: 20,
                              background: "var(--error-bg)",
                              borderRadius: 8,
                              color: "var(--error-text)",
                              marginTop: 16,
                            }}
                          >
                            <strong>Error:</strong> Esta evaluación no tiene
                            datos de análisis completos.
                            <div style={{ marginTop: 8, fontSize: 12 }}>
                              aiResult:{" "}
                              {selectedEvaluation.aiResult
                                ? "existe"
                                : "no existe"}
                              <br />
                              parsed:{" "}
                              {selectedEvaluation.aiResult?.parsed
                                ? "existe"
                                : "no existe"}
                              <br />
                              Verifica que la evaluación haya sido procesada
                              correctamente por la IA.
                            </div>
                          </div>
                        ) : null}
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Modal for viewing evaluation results */}
      {modalOpen && modalContent && (
        <div
          className="modal-backdrop"
          onClick={() => setModalOpen(false)}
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
              borderRadius: 8,
              maxWidth: "90vw",
              maxHeight: "90vh",
              overflow: "auto",
              position: "relative",
            }}
          >
            <button
              className="modal-close-btn"
              onClick={() => setModalOpen(false)}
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

            <h3 style={{ marginBottom: 20 }}>Resultados de tu Evaluación</h3>

            <div style={{ display: "flex", gap: 24 }}>
              {/* Main content column */}
              <div style={{ flex: 1, minWidth: 0 }}>
                {(modalMaterial?.teacherOverride?.summary ||
                  modalContent.parsed?.summary) && (
                  <div style={{ marginBottom: 24 }}>
                    <strong style={{ display: "block", marginBottom: 8 }}>
                      Resumen
                    </strong>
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

                {((modalMaterial?.teacherOverride?.strengths &&
                  modalMaterial.teacherOverride.strengths.length > 0) ||
                  (Array.isArray(modalContent.parsed?.strengths) &&
                    modalContent.parsed.strengths.length > 0)) && (
                  <div style={{ marginBottom: 24 }}>
                    <strong style={{ display: "block", marginBottom: 8 }}>
                      Fortalezas
                    </strong>
                    {modalMaterial?.teacherOverride?.strengths && (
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
                    <ul style={{ paddingLeft: 20 }}>
                      {(
                        modalMaterial?.teacherOverride?.strengths ||
                        modalContent.parsed?.strengths ||
                        []
                      ).map((s: any, i: number) => (
                        <li key={i} style={{ marginBottom: 4 }}>
                          {s}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {((modalMaterial?.teacherOverride?.weaknesses &&
                  modalMaterial.teacherOverride.weaknesses.length > 0) ||
                  (Array.isArray(modalContent.parsed?.weaknesses) &&
                    modalContent.parsed.weaknesses.length > 0)) && (
                  <div style={{ marginBottom: 24 }}>
                    <strong style={{ display: "block", marginBottom: 8 }}>
                      Áreas de Mejora
                    </strong>
                    {modalMaterial?.teacherOverride?.weaknesses && (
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
                    <ul style={{ paddingLeft: 20 }}>
                      {(
                        modalMaterial?.teacherOverride?.weaknesses ||
                        modalContent.parsed?.weaknesses ||
                        []
                      ).map((s: any, i: number) => (
                        <li key={i} style={{ marginBottom: 4 }}>
                          {s}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {((modalMaterial?.teacherOverride?.suggestions &&
                  modalMaterial.teacherOverride.suggestions.length > 0) ||
                  (Array.isArray(modalContent.parsed?.suggestions) &&
                    modalContent.parsed.suggestions.length > 0)) && (
                  <div style={{ marginBottom: 24 }}>
                    <strong style={{ display: "block", marginBottom: 8 }}>
                      Sugerencias de Mejora
                    </strong>
                    {modalMaterial?.teacherOverride?.suggestions && (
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
                    <ul style={{ paddingLeft: 20 }}>
                      {(
                        modalMaterial?.teacherOverride?.suggestions ||
                        modalContent.parsed?.suggestions ||
                        []
                      ).map((s: any, i: number) => (
                        <li key={i} style={{ marginBottom: 4 }}>
                          {s}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {(modalMaterial?.teacherOverride?.feedback ||
                  modalContent.parsed?.feedback) && (
                  <div style={{ marginBottom: 24 }}>
                    <strong style={{ display: "block", marginBottom: 8 }}>
                      Comentario del Docente
                    </strong>
                    {modalMaterial?.teacherOverride?.feedback && (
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
                      {modalMaterial?.teacherOverride?.feedback ||
                        modalContent.parsed?.feedback}
                    </div>
                  </div>
                )}

                {/* Rubric items breakdown */}
                {Array.isArray(modalContent.parsed?.items) &&
                  modalContent.parsed.items.length > 0 && (
                    <div style={{ marginBottom: 24 }}>
                      <strong style={{ display: "block", marginBottom: 12 }}>
                        Desglose por Criterio
                      </strong>
                      <div>
                        {modalContent.parsed.items.map(
                          (it: any, idx: number) => {
                            const score =
                              typeof it.evaluationAssessment !== "undefined"
                                ? it.evaluationAssessment
                                : typeof it.score !== "undefined"
                                ? it.score
                                : null;

                            return (
                              <div
                                key={idx}
                                style={{
                                  borderBottom: "1px solid #eee",
                                  padding: "12px 0",
                                }}
                              >
                                <div
                                  style={{ fontWeight: 600, marginBottom: 4 }}
                                >
                                  {it.criterion || "Criterio " + (idx + 1)}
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
                                    {score !== null ? String(score) : "-"}
                                  </strong>
                                </div>
                                {it.comment && (
                                  <div
                                    style={{
                                      marginTop: 6,
                                      whiteSpace: "pre-wrap",
                                      fontSize: 14,
                                    }}
                                  >
                                    {it.comment}
                                  </div>
                                )}
                              </div>
                            );
                          }
                        )}
                      </div>
                    </div>
                  )}
              </div>

              {/* Grade sidebar */}
              <div style={{ width: 300, flexShrink: 0 }}>
                {gradeInfo && gradeInfo.grade != null ? (
                  <div
                    style={{
                      background: "#f9fafb",
                      borderRadius: 8,
                      padding: 20,
                      marginBottom: 20,
                    }}
                  >
                    <h4 style={{ margin: "0 0 12px 0", fontSize: 16 }}>
                      Nota Final
                    </h4>
                    <div
                      style={{
                        fontSize: 48,
                        fontWeight: 700,
                        textAlign: "center",
                        margin: "16px 0",
                        color: gradeInfo.passing
                          ? "var(--success-color, #10b981)"
                          : "var(--error-color, #ef4444)",
                      }}
                    >
                      {gradeInfo.grade.toFixed(1)}
                    </div>
                    <div
                      style={{
                        textAlign: "center",
                        fontSize: 12,
                        color: "var(--text-light)",
                        marginBottom: 12,
                      }}
                    >
                      Escala 1.0 - 7.0
                    </div>
                    <div
                      style={{
                        textAlign: "center",
                        fontWeight: 600,
                        fontSize: 14,
                        color: gradeInfo.passing
                          ? "var(--success-color, #10b981)"
                          : "var(--error-color, #ef4444)",
                      }}
                    >
                      {gradeInfo.passing ? "✓ Aprobado" : "✗ Reprobado"}
                    </div>
                    {gradeInfo.source === "Editado por docente" && (
                      <div
                        style={{
                          marginTop: 12,
                          fontSize: 12,
                          color: "var(--accent)",
                          textAlign: "center",
                        }}
                      >
                        ✏️ Nota editada por el docente
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    style={{
                      background: "#f9fafb",
                      borderRadius: 8,
                      padding: 20,
                      marginBottom: 20,
                    }}
                  >
                    <h4 style={{ margin: "0 0 12px 0", fontSize: 16 }}>
                      Nota Final
                    </h4>
                    <div
                      style={{
                        color: "var(--text-light)",
                        fontSize: 14,
                        textAlign: "center",
                      }}
                    >
                      No disponible
                    </div>
                  </div>
                )}

                {/* Criteria list with bars */}
                {modalContent.parsed?.items &&
                  modalContent.parsed.items.length > 0 && (
                    <div>
                      <h4 style={{ margin: "0 0 16px 0", fontSize: 16 }}>
                        Criterios
                      </h4>
                      {modalContent.parsed.items.map((it: any, idx: number) => {
                        const score =
                          typeof it.evaluationAssessment === "number"
                            ? it.evaluationAssessment
                            : typeof it.score === "number"
                            ? it.score
                            : 0;
                        const pct = Math.min(Math.max(score, 0), 100);
                        return (
                          <div
                            key={idx}
                            style={{
                              marginBottom: 16,
                            }}
                          >
                            <div
                              style={{
                                fontSize: 13,
                                fontWeight: 500,
                                marginBottom: 4,
                                color: "var(--text-dark)",
                              }}
                            >
                              {it.criterion || `Criterio ${idx + 1}`}
                            </div>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                              }}
                            >
                              <div
                                style={{
                                  flex: 1,
                                  height: 8,
                                  background: "#e5e7eb",
                                  borderRadius: 4,
                                  overflow: "hidden",
                                }}
                              >
                                <div
                                  style={{
                                    height: "100%",
                                    width: `${pct}%`,
                                    background:
                                      pct >= 60
                                        ? "#10b981"
                                        : pct >= 40
                                        ? "#f59e0b"
                                        : "#ef4444",
                                    transition: "width 0.3s ease",
                                  }}
                                />
                              </div>
                              <div
                                style={{
                                  fontSize: 13,
                                  fontWeight: 600,
                                  minWidth: 35,
                                  textAlign: "right",
                                }}
                              >
                                {score}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
