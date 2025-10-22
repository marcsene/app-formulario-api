import { useEffect, useState } from "react";
import "../pages/styles/RegisterStyle.css";
import "../pages/styles/TeacherPanel.css";
import logoDuoc from "../assets/logo-duoc.png";
import coeviaWhite from "../assets/COEVIA_LOGO_BLANCO.png";
import Sidebar from "../components/Sidebar";
import { useNavigate } from "react-router-dom";

export default function TeacherPanel() {
  const [courses, setCourses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [teacherName, setTeacherName] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState<any | null>(null);
  const [unit, setUnit] = useState("Unidad 1");
  const [evaluationFile, setEvaluationFile] = useState<File | null>(null);
  const [rubricFile, setRubricFile] = useState<File | null>(null);
  const [aiPrompt, setAiPrompt] = useState<string>("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const navigate = useNavigate();

  useEffect(() => {
    const token = localStorage.getItem("token");
    const userId = localStorage.getItem("userId");
    if (!token || !userId) {
      setLoading(false);
      return;
    }

    // fetch courses for logged in teacher
    fetch(`http://localhost:4000/api/courses?teacher=${userId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((list) => {
        setCourses(list || []);
        // derive teacher name from populated teachers in courses if available
        for (const c of list || []) {
          if (c.teachers && c.teachers.length > 0) {
            const me = c.teachers.find(
              (t: any) => String(t._id) === String(userId)
            );
            if (me) {
              setTeacherName(`${me.nombre} ${me.apellido}`);
              break;
            }
          }
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  // Logout helper (used in menu)
  function handleLogout() {
    localStorage.removeItem("token");
    localStorage.removeItem("userId");
    localStorage.removeItem("userPerfil");
    navigate("/");
  }

  // Upload handler (moved out of useEffect)
  async function handleUpload() {
    if (!selectedCourse) return;
    setUploadError(null);
    if (!evaluationFile && !rubricFile) {
      setUploadError("Selecciona al menos un archivo para subir");
      return;
    }
    const token = localStorage.getItem("token");
    if (!token) {
      setUploadError("No autorizado");
      return;
    }

    const allowed = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/msword",
    ];
    const maxBytes = 10 * 1024 * 1024;
    if (evaluationFile) {
      if (
        !allowed.includes(evaluationFile.type) &&
        !evaluationFile.name.match(/\.pdf$|\.docx?$|\.PDF$|\.DOCX?$/)
      ) {
        setUploadError(
          "Tipo de archivo de evaluación no permitido (usa pdf/docx)"
        );
        return;
      }
      if (evaluationFile.size > maxBytes) {
        setUploadError("Archivo de evaluación excede 10MB");
        return;
      }
    }
    if (rubricFile) {
      if (
        !allowed.includes(rubricFile.type) &&
        !rubricFile.name.match(/\.pdf$|\.docx?$|\.PDF$|\.DOCX?$/)
      ) {
        setUploadError(
          "Tipo de archivo de rúbrica no permitido (usa pdf/docx)"
        );
        return;
      }
      if (rubricFile.size > maxBytes) {
        setUploadError("Archivo de rúbrica excede 10MB");
        return;
      }
    }

    const fd = new FormData();
    fd.append("unit", unit);
    if (aiPrompt && aiPrompt.trim().length > 0) fd.append("aiPrompt", aiPrompt);
    if (evaluationFile) fd.append("evaluationFile", evaluationFile);
    if (rubricFile) fd.append("rubricFile", rubricFile);

    // Use XHR to get progress events
    try {
      setUploading(true);
      setUploadProgress(0);
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(
          "POST",
          `http://localhost:4000/api/courses/${selectedCourse._id}/materials`
        );
        xhr.setRequestHeader("Authorization", `Bearer ${token}`);
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) {
            const pct = Math.round((e.loaded / e.total) * 100);
            setUploadProgress(pct);
          }
        };
        xhr.onload = async () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              // success: keep the course selected, clear file inputs
              setSelectedCourse(null);
              setEvaluationFile(null);
              setRubricFile(null);
              // re-fetch courses
              const userId = localStorage.getItem("userId");
              const listRes = await fetch(
                `http://localhost:4000/api/courses?teacher=${userId}`,
                { headers: { Authorization: `Bearer ${token}` } }
              );
              const newList = await listRes.json();
              setCourses(newList || []);
              await loadMaterials(selectedCourse._id);
              resolve();
            } catch (err) {
              reject(err);
            }
          } else {
            let msg = "Error al subir";
            try {
              const d = JSON.parse(xhr.responseText);
              msg = d.message || msg;
            } catch (e) {}
            reject(new Error(msg));
          }
        };
        xhr.onerror = () => reject(new Error("Error de red en la subida"));
        xhr.send(fd);
      });
    } catch (err: any) {
      setUploadError(err.message || "Error al subir");
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  }

  async function loadMaterials(courseId: string) {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(
        `http://localhost:4000/api/courses/${courseId}/materials`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) return [];
      const data = await res.json();
      return setMaterials(data || []);
    } catch (err) {
      console.error(err);
      return setMaterials([]);
    }
  }

  const [materials, setMaterials] = useState<any[]>([]);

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
          <div style={{ textAlign: "left" }}>
            <div className="teacher-name">{teacherName || "Docente"}</div>
            <div className="actions-menu">
              <button className="ghost" onClick={() => setMenuOpen((s) => !s)}>
                Funciones ▾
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
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="card" style={{ padding: 18, borderRadius: 12 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 16,
                  }}
                >
                  {/* Left: course info and welcome card */}
                  <div style={{ flex: 1, minWidth: 360 }}>
                    <h2 style={{ margin: 0 }}>{selectedCourse.title}</h2>
                    <div style={{ color: "#6b7280", marginTop: 6 }}>
                      Alumnos inscritos: {selectedCourse.students?.length || 0}
                    </div>

                    <div className="welcome-card" style={{ marginTop: 12 }}>
                      <div className="welcome-inner">
                        <div
                          className="welcome-logo"
                          style={{ backgroundImage: `url(${coeviaWhite})` }}
                        />
                        <h2>Bienvenido a COEVIA</h2>
                        <p className="muted" style={{ maxWidth: 680 }}>
                          En este panel puedes subir evaluaciones y sus rúbricas
                          para que sean procesadas por la plataforma. Antes de
                          subir, asegúrate de tener tus archivos en formato PDF
                          o DOCX. Primero selecciona la materia en la barra
                          izquierda, luego completa la unidad y sube los
                          archivos.
                        </p>
                        <ul style={{ marginTop: 12 }}>
                          <li>Formato permitido: PDF o DOCX</li>
                          <li>Tamaño máximo por archivo: 10MB</li>
                          <li>
                            Sube primero la evaluación y opcionalmente la
                            rúbrica
                          </li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* Right: upload form and actions */}
                  <div
                    style={{
                      width: 380,
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <select
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                      style={{
                        background: "#cfb000a4",
                        borderRadius: 6,
                        padding: 6,
                        color: "black",
                      }}
                    >
                      <option>Unidad 1</option>
                      <option>Unidad 2</option>
                      <option>Unidad 3</option>
                    </select>

                    <div>
                      <label>Archivo de evaluación (pdf/docx)</label>
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx"
                        onChange={(e) =>
                          setEvaluationFile(e.target.files?.[0] || null)
                        }
                      />
                    </div>

                    <div>
                      <label>Rúbrica (pdf/docx)</label>
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx"
                        onChange={(e) =>
                          setRubricFile(e.target.files?.[0] || null)
                        }
                      />
                    </div>

                    <div>
                      <label>Prompt para la IA</label>
                      <textarea
                        value={aiPrompt}
                        onChange={(e) => setAiPrompt(e.target.value)}
                        placeholder="Describa cómo debe evaluar la IA: criterios, peso, fuentes de verdad, formato de respuesta, etc."
                        style={{
                          width: "100%",
                          minHeight: 120,
                          padding: 4,
                          borderRadius: 6,
                        }}
                      />
                    </div>

                    <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                      <button
                        className="primary"
                        onClick={handleUpload}
                        disabled={uploading}
                      >
                        {uploading ? "Subiendo..." : "Subir"}
                      </button>
                      <button
                        className="ghost"
                        onClick={() => {
                          setSelectedCourse(null);
                          setMaterials([]);
                        }}
                      >
                        Cerrar
                      </button>
                    </div>

                    {uploadError && <div className="error">{uploadError}</div>}

                    {uploading && (
                      <>
                        <div className="upload-progress" aria-hidden>
                          <i style={{ width: `${uploadProgress}%` }} />
                        </div>
                        <div className="upload-meta">
                          Subiendo {uploadProgress}%
                        </div>
                      </>
                    )}

                    {materials.length > 0 && (
                      <div style={{ marginTop: 12 }}>
                        <strong>Materiales subidos</strong>
                        <ul>
                          {materials.map((m, idx) => (
                            <li key={idx}>
                              {m.unit} —
                              {m.evaluationUrl && (
                                <a
                                  href={m.evaluationUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {" "}
                                  Evaluación
                                </a>
                              )}
                              {m.rubricUrl && (
                                <a
                                  style={{ marginLeft: 8 }}
                                  href={m.rubricUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {" "}
                                  Rúbrica
                                </a>
                              )}
                              <span style={{ marginLeft: 8, color: "#666" }}>
                                {new Date(m.createdAt).toLocaleString()}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              </div>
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
    </div>
  );
}
