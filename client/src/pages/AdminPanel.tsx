import React, { useEffect, useState } from "react";
import "../pages/styles/RegisterStyle.css";
import "../pages/styles/AdminStyle.css";
import logoDuoc from "../assets/logo-duoc.png";
import coeviaWhite from "../assets/COEVIA_LOGO_BLANCO.png";
import AIQueryModal, { type AIQueryParams } from "../components/AIQueryModal";
import AIResultModal, { type AIResultData } from "../components/AIResultModal";
import ReportResolutionModal from "../components/ReportResolutionModal";

type User = {
  _id: string;
  nombre: string;
  apellido: string;
  correo: string;
  rut?: string;
  perfil?: string;
  active?: boolean;
};

type Course = {
  _id: string;
  title: string;
  code?: string;
  teacherCount?: number;
  studentCount?: number;
  materialsCount?: number;
  teachers?: {
    _id: string;
    nombre?: string;
    apellido?: string;
    correo?: string;
  }[];
};

type AIFeedbackReport = {
  _id: string;
  status: string;
  priority?: string;
  issueType?: string;
  issueDescription?: string;
  createdAt?: string;
  reportedBy?: {
    _id?: string;
    nombre?: string;
    apellido?: string;
    correo?: string;
  };
  courseId?: { _id?: string; title?: string; code?: string } | string;
};

type Settings = {
  defaultDuration?: number;
  allowedFormats?: string[];
  maxUploadMb?: number;
  language?: string;
  policyText?: string;
};

type Metrics = {
  evaluationsCount?: number;
  usersCount?: number;
  errorsLast24h?: number;
  loginsToday?: number;
  [key: string]: unknown;
};

type HistoryEntry = {
  _id?: string;
  type?: string;
  entityId?: string;
  entityType?: string;
  // backend returns `user` with `nombre` and `correo` fields; keep `email` for compatibility
  user?: { nombre?: string; correo?: string; email?: string };
  createdAt?: string;
};
const AdminPanel: React.FC = () => {
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [reports, setReports] = useState<AIFeedbackReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  // Validation state
  const [selectedCourseId, setSelectedCourseId] = useState<string>("");
  const [courseMaterials, setCourseMaterials] = useState<any[]>([]);
  const [loadingMaterials, setLoadingMaterials] = useState(false);
  const [queryOpen, setQueryOpen] = useState(false);
  const [queryMaterial, setQueryMaterial] = useState<any | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [resultData, setResultData] = useState<AIResultData | null>(null);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [historyList, setHistoryList] = useState<HistoryEntry[]>([]);
  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const token = localStorage.getItem("token");
  const [usersError, setUsersError] = useState<string | null>(null);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [resolutionOpen, setResolutionOpen] = useState(false);
  const [resolutionReportId, setResolutionReportId] = useState<
    string | undefined
  >(undefined);
  const [coursesError, setCoursesError] = useState<string | null>(null);

  const [tab, setTab] = useState<
    | "dashboard"
    | "users"
    | "settings"
    | "metrics"
    | "history"
    | "reportes"
    | "validacion"
    | "cursos"
  >("dashboard");
  const [users, setUsers] = useState<User[]>([]);

  useEffect(() => {
    if (tab === "users") loadUsers();
    if (tab === "reportes") loadReports();
    if (tab === "cursos") loadCourses();
    if (tab === "settings") loadSettings();
    if (tab === "metrics" || tab === "dashboard") loadMetrics();
    if (tab === "history") loadHistory();
    if (tab === "validacion") {
      if (courses.length === 0) loadCourses();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  async function loadUsers() {
    setLoadingUsers(true);
    try {
      // Primary: try the explicit admin endpoint (newer server versions)
      const res = await fetch("/api/users/all", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const j = await res.json();
        setUsers(j.users || []);
      } else {
        // Fallback: older server might not expose /api/users/all — use search endpoint to list students
        console.warn(
          "/api/users/all no disponible, intentando fallback /api/users/search?q="
        );
        const res2 = await fetch("/api/users/search?q=", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res2.ok) throw new Error("Error cargando usuarios por fallback");
        const list = await res2.json();
        // /api/users/search returns an array of users
        setUsers(Array.isArray(list) ? list : list.users || []);
        alert(
          "Nota: el servidor en ejecución no expone el endpoint completo de administración. Mostrando solo estudiantes (fallback). Para ver todos los usuarios, actualiza/reinicia el servidor a la última versión."
        );
      }
    } catch (e: unknown) {
      // show error in UI rather than alert/console only
      const msg = e instanceof Error ? e.message : String(e);
      setUsersError(msg || "Error desconocido al cargar usuarios");
      console.error(e);
    } finally {
      setLoadingUsers(false);
    }
  }

  /* Admin: reports */
  async function loadReports() {
    setLoadingReports(true);
    try {
      const res = await fetch("/api/ai-feedback-reports?limit=100", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Error cargando reportes IA");
      const j = await res.json();
      setReports(Array.isArray(j.reports) ? j.reports : []);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setReportsError(msg || "Error desconocido al cargar reportes IA");
      console.error(e);
    } finally {
      setLoadingReports(false);
    }
  }

  /* Admin: courses */
  async function loadCourses() {
    setLoadingCourses(true);
    try {
      const res = await fetch("/api/admin/courses", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Error cargando cursos");
      const j = await res.json();
      setCourses(Array.isArray(j.courses) ? j.courses : []);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setCoursesError(msg || "Error desconocido al cargar cursos");
      console.error(e);
    } finally {
      setLoadingCourses(false);
    }
  }

  async function loadMaterialsForCourse(courseId: string) {
    if (!courseId) return;
    setLoadingMaterials(true);
    try {
      const res = await fetch(`/api/courses/${courseId}/materials`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Error cargando materiales");
      const list = await res.json();
      setCourseMaterials(Array.isArray(list) ? list : []);
    } catch (e) {
      console.error(e);
      setCourseMaterials([]);
    } finally {
      setLoadingMaterials(false);
    }
  }

  /* Admin: settings */
  async function loadSettings() {
    setLoadingSettings(true);
    try {
      const res = await fetch("/api/admin/settings", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("No hay endpoint de settings");
      const j = await res.json();
      setSettingsForm(j.settings || null);
    } catch (e) {
      console.warn("settings endpoint no disponible", e);
      setSettingsForm(null);
    } finally {
      setLoadingSettings(false);
    }
  }
  async function saveSettings(newSettings: Partial<Settings>) {
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ settings: newSettings }),
      });
      if (!res.ok) throw new Error("falló guardar settings");
      await loadSettings();
      alert("Configuración guardada");
    } catch (e) {
      console.error(e);
      alert("No se pudo guardar la configuración");
    }
  }

  /* Admin: metrics */
  async function loadMetrics() {
    setLoadingMetrics(true);
    try {
      const res = await fetch("/api/admin/metrics", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("no metrics");
      const j = await res.json();
      setMetrics(j);
    } catch (e) {
      console.warn("metrics endpoint no disponible", e);
      setMetrics(null);
    } finally {
      setLoadingMetrics(false);
    }
  }

  /* Admin: history */
  async function loadHistory() {
    setLoadingHistory(true);
    try {
      const res = await fetch("/api/admin/history", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("no history");
      const j = await res.json();
      setHistoryList(j.history || []);
    } catch (e) {
      console.warn("history endpoint no disponible", e);
      setHistoryList([]);
    } finally {
      setLoadingHistory(false);
    }
  }

  async function viewHistoryDetails(id: string) {
    try {
      const res = await fetch(`/api/admin/history/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("no details");
      const j = await res.json();
      alert(JSON.stringify(j, null, 2));
    } catch (e) {
      console.error(e);
      alert("No se pudo obtener detalles del historial");
    }
  }

  /* Admin: create/edit user local form state and submit */
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [creating, setCreating] = useState(false);
  // Controlled form state for user create/edit
  const [userForm, setUserForm] = useState<
    Partial<User & { password?: string }>
  >({ perfil: "Estudiante" });
  const [userFormErrors, setUserFormErrors] = useState<Record<string, string>>(
    {}
  );

  // Controlled form state for settings
  const [settingsForm, setSettingsForm] = useState<Settings | null>(null);
  const [settingsErrors, setSettingsErrors] = useState<Record<string, string>>(
    {}
  );

  async function submitUserForm(form: Partial<User> & { password?: string }) {
    try {
      if (editingUser) {
        const res = await fetch(`/api/admin/users/${editingUser._id}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(form),
        });
        if (!res.ok) throw new Error("update failed");
        setEditingUser(null);
        await loadUsers();
        alert("Usuario actualizado");
      } else {
        const res = await fetch("/api/admin/users", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(form),
        });
        if (!res.ok) throw new Error("create failed");
        setCreating(false);
        await loadUsers();
        alert("Usuario creado");
      }
    } catch (e) {
      console.error(e);
      alert("No se pudo guardar el usuario");
    }
  }

  function validateUserForm(form: Partial<User & { password?: string }>) {
    const errs: Record<string, string> = {};
    if (!form.nombre || form.nombre.trim().length === 0)
      errs.nombre = "Nombre es obligatorio";
    if (!form.correo || !/^\S+@\S+\.\S+$/.test(form.correo))
      errs.correo = "Correo inválido";
    if (!editingUser && (!form.password || form.password.length < 8))
      errs.password =
        "La contraseña debe tener al menos 8 caracteres (letras y números)";
    return errs;
  }

  // Course creation form
  const [courseForm, setCourseForm] = useState<{
    title?: string;
    code?: string;
    teacherIds?: string[];
  }>({});
  const [creatingCourse, setCreatingCourse] = useState(false);
  const docentes = users.filter((u) => u.perfil === "Docente");

  async function submitCourseForm() {
    try {
      const res = await fetch("/api/admin/courses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(courseForm),
      });
      if (!res.ok) throw new Error("falló crear curso");
      setCreatingCourse(false);
      setCourseForm({});
      await loadCourses();
      alert("Curso creado");
    } catch (e) {
      console.error(e);
      alert("No se pudo crear el curso");
    }
  }

  async function changePerfil(userId: string, perfil: string) {
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ perfil }),
      });
      if (!res.ok) throw new Error("falló actualización");
      await loadUsers();
    } catch (e) {
      console.error(e);
      alert("No se pudo actualizar el perfil");
    }
  }

  async function deleteUser(userId: string) {
    if (!confirm("¿Eliminar usuario? Esta acción es irreversible.")) return;
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("falló eliminación");
      await loadUsers();
    } catch (e) {
      console.error(e);
      alert("No se pudo eliminar el usuario");
    }
  }

  async function toggleUserActive(userId: string, active: boolean) {
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ active }),
      });
      if (!res.ok) throw new Error("failed toggle");
      await loadUsers();
    } catch (e) {
      console.error(e);
      alert("No se pudo cambiar el estado del usuario");
    }
  }

  return (
    <div>
      <div className="admin-container">
        {/* Banner header - reuse TeacherPanel banner classes so CSS shows logos correctly */}
        <div className="teacher-banner">
          <div className="banner-left">
            <img src={logoDuoc} alt="Duoc" className="banner-logo duoc" />
          </div>
          <div
            className="banner-center"
            style={{ backgroundImage: `url(${coeviaWhite})` }}
          />
          <div className="banner-right" />
        </div>
        <div className="admin-header-body">
          <h1>Panel de Administrador</h1>
          <div
            style={{
              marginBottom: 16,
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <button
              className={`ghost`}
              onClick={() => setTab("dashboard")}
              disabled={tab === "dashboard"}
            >
              Panel
            </button>
            <button
              className={`ghost`}
              onClick={() => setTab("users")}
              disabled={tab === "users"}
            >
              Usuarios
            </button>
            <button
              className={`ghost`}
              onClick={() => setTab("settings")}
              disabled={tab === "settings"}
            >
              Configuración
            </button>
            <button
              className={`ghost`}
              onClick={() => setTab("metrics")}
              disabled={tab === "metrics"}
            >
              Métricas
            </button>
            <button
              className={`ghost`}
              onClick={() => setTab("history")}
              disabled={tab === "history"}
            >
              Historial
            </button>
            <button
              className={`ghost`}
              onClick={() => setTab("reportes")}
              disabled={tab === "reportes"}
            >
              Reportes IA
            </button>
            <button
              className={`ghost`}
              onClick={() => setTab("validacion")}
              disabled={tab === "validacion"}
            >
              Validación IA
            </button>
            <button
              className={`ghost`}
              onClick={() => setTab("cursos")}
              disabled={tab === "cursos"}
            >
              Cursos
            </button>
          </div>
        </div>
        {tab === "users" && (
          <div className="admin-section">
            <h2>Usuarios</h2>
            {usersError && (
              <div
                style={{
                  background: "var(--info-bg)",
                  border: "1px solid var(--accent)",
                  padding: 12,
                  marginBottom: 12,
                }}
              >
                <strong>No fue posible cargar los usuarios</strong>
                <div style={{ marginTop: 6 }}>
                  Intenta recargar la página o reiniciar el servidor.
                </div>
                <div style={{ marginTop: 8 }}>
                  <button
                    onClick={() => {
                      setUsersError(null);
                      loadUsers();
                    }}
                  >
                    Reintentar
                  </button>
                </div>
              </div>
            )}
            {loadingUsers ? (
              <p>Cargando usuarios...</p>
            ) : (
              <div>
                <div style={{ marginBottom: 12 }}>
                  <button
                    className="ghost"
                    onClick={() => {
                      setCreating(true);
                      setEditingUser(null);
                      setUserForm({ perfil: "Estudiante" });
                      setUserFormErrors({});
                    }}
                  >
                    Crear usuario
                  </button>
                </div>
                {(creating || editingUser) && (
                  <div
                    style={{
                      marginBottom: 12,
                      padding: 12,
                      border: "1px solid var(--surface)",
                      borderRadius: 8,
                    }}
                  >
                    <h4>{editingUser ? "Editar usuario" : "Crear usuario"}</h4>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: 8,
                      }}
                    >
                      <input
                        placeholder="Nombre"
                        value={userForm.nombre || ""}
                        onChange={(e) =>
                          setUserForm({ ...userForm, nombre: e.target.value })
                        }
                      />
                      <input
                        placeholder="Apellido"
                        value={userForm.apellido || ""}
                        onChange={(e) =>
                          setUserForm({ ...userForm, apellido: e.target.value })
                        }
                      />
                      <input
                        placeholder="Correo"
                        value={userForm.correo || ""}
                        onChange={(e) =>
                          setUserForm({ ...userForm, correo: e.target.value })
                        }
                      />
                      <input
                        placeholder="RUT"
                        value={userForm.rut || ""}
                        onChange={(e) =>
                          setUserForm({ ...userForm, rut: e.target.value })
                        }
                      />
                      <select
                        value={userForm.perfil || "Estudiante"}
                        onChange={(e) =>
                          setUserForm({ ...userForm, perfil: e.target.value })
                        }
                      >
                        <option>Estudiante</option>
                        <option>Docente</option>
                        <option>Administrador</option>
                      </select>
                      <input
                        placeholder="Contraseña (solo para crear)"
                        value={userForm.password || ""}
                        onChange={(e) =>
                          setUserForm({ ...userForm, password: e.target.value })
                        }
                      />
                    </div>
                    {Object.keys(userFormErrors).length > 0 && (
                      <div style={{ color: "var(--danger)", marginTop: 8 }}>
                        {Object.values(userFormErrors).map((m, i) => (
                          <div key={i}>{m}</div>
                        ))}
                      </div>
                    )}
                    <div style={{ marginTop: 8 }}>
                      <button
                        className="ghost"
                        onClick={() => {
                          const errs = validateUserForm(userForm);
                          setUserFormErrors(errs);
                          if (Object.keys(errs).length === 0)
                            submitUserForm(userForm);
                        }}
                      >
                        {editingUser ? "Guardar" : "Crear"}
                      </button>
                      <button
                        className="ghost"
                        style={{ marginLeft: 8 }}
                        onClick={() => {
                          setCreating(false);
                          setEditingUser(null);
                          setUserForm({ perfil: "Estudiante" });
                          setUserFormErrors({});
                        }}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th>Nombre</th>
                      <th>Correo</th>
                      <th>RUT</th>
                      <th>Perfil</th>
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u._id} style={{ borderTop: "1px solid #eee" }}>
                        <td>
                          {u.nombre} {u.apellido}
                        </td>
                        <td>{u.correo}</td>
                        <td>{u.rut}</td>
                        <td>{u.perfil}</td>
                        <td>
                          <select
                            defaultValue={u.perfil}
                            onChange={(e) =>
                              changePerfil(u._id, e.target.value)
                            }
                          >
                            <option value="Estudiante">Estudiante</option>
                            <option value="Docente">Docente</option>
                            <option value="Administrador">Administrador</option>
                          </select>
                          <button
                            onClick={() => {
                              setEditingUser(u);
                              setUserForm({ ...u });
                              setCreating(false);
                              window.scrollTo({ top: 0, behavior: "smooth" });
                            }}
                            style={{ marginLeft: 8 }}
                          >
                            Editar
                          </button>
                          <button
                            onClick={() => toggleUserActive(u._id, !u.active)}
                            style={{ marginLeft: 8 }}
                          >
                            {u.active ? "Desactivar" : "Activar"}
                          </button>
                          <button
                            onClick={() => deleteUser(u._id)}
                            style={{ marginLeft: 8 }}
                          >
                            Eliminar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === "dashboard" && (
          <div className="admin-section">
            <h2>Estado global</h2>
            {metrics ? (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(200px,1fr))",
                  gap: 12,
                }}
              >
                <div
                  className="small-card"
                  style={{ padding: 12, border: "1px solid var(--surface)" }}
                >
                  <div style={{ fontSize: 12, color: "var(--text-light)" }}>
                    Evaluaciones
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>
                    {metrics.evaluationsCount ?? "-"}
                  </div>
                </div>
                <div
                  className="small-card"
                  style={{ padding: 12, border: "1px solid var(--surface)" }}
                >
                  <div style={{ fontSize: 12, color: "var(--text-light)" }}>
                    Usuarios
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>
                    {metrics.usersCount ?? "-"}
                  </div>
                </div>
                <div
                  className="small-card"
                  style={{ padding: 12, border: "1px solid var(--surface)" }}
                >
                  <div style={{ fontSize: 12, color: "var(--text-light)" }}>
                    Errores recientes
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>
                    {metrics.errorsLast24h ?? "-"}
                  </div>
                </div>
                <div
                  className="small-card"
                  style={{ padding: 12, border: "1px solid var(--surface)" }}
                >
                  <div style={{ fontSize: 12, color: "var(--text-light)" }}>
                    Accesos hoy
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 700 }}>
                    {metrics.loginsToday ?? "-"}
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <p>
                  No hay métricas disponibles en el servidor. Puedes revisar la
                  pestaña "Métricas" para intentar cargarlas.
                </p>
              </div>
            )}
          </div>
        )}

        {tab === "reportes" && (
          <div className="admin-section">
            <h2>Reportes IA</h2>
            {reportsError && (
              <div
                style={{
                  background: "#fff4e6",
                  border: "1px solid #ffd8a8",
                  padding: 12,
                  marginBottom: 12,
                }}
              >
                <strong>No fue posible cargar los reportes</strong>
                <div style={{ marginTop: 6 }}>
                  Intenta recargar la página o verifica el servidor.
                </div>
                <div style={{ marginTop: 8 }}>
                  <button
                    onClick={() => {
                      setReportsError(null);
                      loadReports();
                    }}
                  >
                    Reintentar
                  </button>
                </div>
              </div>
            )}
            {loadingReports ? (
              <p>Cargando reportes...</p>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th>Curso</th>
                    <th>Estado</th>
                    <th>Prioridad</th>
                    <th>Tipo</th>
                    <th>Descripción</th>
                    <th>Docente</th>
                    <th>Fecha</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map((r) => (
                    <tr key={r._id} style={{ borderTop: "1px solid #eee" }}>
                      <td>
                        {typeof r.courseId === "object"
                          ? r.courseId?.title || "-"
                          : "-"}
                      </td>
                      <td>{r.status}</td>
                      <td>{r.priority}</td>
                      <td>{r.issueType}</td>
                      <td style={{ maxWidth: 280 }}>
                        <div style={{ whiteSpace: "pre-wrap" }}>
                          {r.issueDescription?.slice(0, 120) || "-"}
                        </div>
                      </td>
                      <td>
                        {r.reportedBy
                          ? `${r.reportedBy.nombre} ${r.reportedBy.apellido}`
                          : "-"}
                      </td>
                      <td>
                        {r.createdAt
                          ? new Date(r.createdAt).toLocaleDateString()
                          : "-"}
                      </td>
                      <td>
                        <button
                          className="ghost"
                          onClick={() => {
                            setResolutionReportId(r._id);
                            setResolutionOpen(true);
                          }}
                          disabled={
                            r.status === "resolved" || r.status === "dismissed"
                          }
                        >
                          {r.status === "resolved" ? "Ver" : "Resolver"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === "cursos" && (
          <div className="admin-section">
            <h2>Cursos</h2>
            <div style={{ marginBottom: 12 }}>
              <button
                className="ghost"
                onClick={() => {
                  setCreatingCourse(true);
                  setCourseForm({});
                }}
                disabled={creatingCourse}
              >
                Nuevo curso
              </button>
              <button
                className="ghost"
                style={{ marginLeft: 8 }}
                onClick={() => loadCourses()}
              >
                Refrescar
              </button>
            </div>
            {creatingCourse && (
              <div
                style={{
                  border: "1px solid var(--surface)",
                  padding: 12,
                  borderRadius: 8,
                  marginBottom: 16,
                }}
              >
                <h4>Crear curso</h4>
                <input
                  placeholder="Título"
                  value={courseForm.title || ""}
                  onChange={(e) =>
                    setCourseForm({ ...courseForm, title: e.target.value })
                  }
                  style={{ marginBottom: 8 }}
                />
                <input
                  placeholder="Código (opcional)"
                  value={courseForm.code || ""}
                  onChange={(e) =>
                    setCourseForm({ ...courseForm, code: e.target.value })
                  }
                  style={{ marginBottom: 8 }}
                />
                <div style={{ marginBottom: 8 }}>
                  <label style={{ fontSize: 12 }}>Docentes</label>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))",
                      gap: 4,
                      marginTop: 4,
                    }}
                  >
                    {docentes.map((d) => {
                      const selected = (courseForm.teacherIds || []).includes(
                        d._id
                      );
                      return (
                        <button
                          key={d._id}
                          className="ghost"
                          style={{
                            background: selected
                              ? "var(--accent)"
                              : "var(--panel-bg)",
                            color: selected ? "#fff" : undefined,
                          }}
                          onClick={() => {
                            const current = courseForm.teacherIds || [];
                            setCourseForm({
                              ...courseForm,
                              teacherIds: selected
                                ? current.filter((x) => x !== d._id)
                                : [...current, d._id],
                            });
                          }}
                        >
                          {d.nombre} {d.apellido}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <button className="ghost" onClick={submitCourseForm}>
                    Crear
                  </button>
                  <button
                    className="ghost"
                    style={{ marginLeft: 8 }}
                    onClick={() => {
                      setCreatingCourse(false);
                      setCourseForm({});
                    }}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
            {coursesError && (
              <div
                style={{
                  background: "#fff4e6",
                  border: "1px solid #ffd8a8",
                  padding: 12,
                  marginBottom: 12,
                }}
              >
                <strong>No fue posible cargar los cursos</strong>
                <div style={{ marginTop: 6 }}>
                  Verifica el servidor e intenta nuevamente.
                </div>
                <div style={{ marginTop: 8 }}>
                  <button
                    onClick={() => {
                      setCoursesError(null);
                      loadCourses();
                    }}
                  >
                    Reintentar
                  </button>
                </div>
              </div>
            )}
            {loadingCourses ? (
              <p>Cargando cursos...</p>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th>Título</th>
                    <th>Código</th>
                    <th>Docentes</th>
                    <th>#Docentes</th>
                    <th>#Estudiantes</th>
                    <th>#Materiales</th>
                  </tr>
                </thead>
                <tbody>
                  {courses.map((c) => (
                    <tr key={c._id} style={{ borderTop: "1px solid #eee" }}>
                      <td>{c.title}</td>
                      <td>{c.code}</td>
                      <td>
                        {(c.teachers || []).map((t) => (
                          <div key={t._id}>
                            {t.nombre} {t.apellido}
                          </div>
                        ))}
                      </td>
                      <td>{c.teacherCount}</td>
                      <td>{c.studentCount}</td>
                      <td>{c.materialsCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
        {tab === "settings" && (
          <div className="admin-section">
            <h2>Configuración general</h2>
            {loadingSettings ? (
              <p>Cargando configuración...</p>
            ) : settingsForm ? (
              <div style={{ maxWidth: 760 }}>
                <div style={{ marginBottom: 12 }}>
                  <label>Duración por defecto (min):</label>
                  <input
                    type="number"
                    value={settingsForm.defaultDuration ?? 60}
                    onChange={(e) =>
                      setSettingsForm({
                        ...(settingsForm || {}),
                        defaultDuration: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div style={{ marginBottom: 12 }}>
                  <label>Formatos permitidos (csv separado):</label>
                  <input
                    value={(
                      settingsForm.allowedFormats || ["pdf", "docx"]
                    ).join(",")}
                    onChange={(e) =>
                      setSettingsForm({
                        ...(settingsForm || {}),
                        allowedFormats: String(e.target.value)
                          .split(",")
                          .map((s) => s.trim()),
                      })
                    }
                  />
                </div>
                <div style={{ marginBottom: 12 }}>
                  <label>Tamaño máximo (MB):</label>
                  <input
                    type="number"
                    value={settingsForm.maxUploadMb ?? 10}
                    onChange={(e) =>
                      setSettingsForm({
                        ...(settingsForm || {}),
                        maxUploadMb: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div style={{ marginBottom: 12 }}>
                  <label>Idioma por defecto:</label>
                  <input
                    value={settingsForm.language || "es"}
                    onChange={(e) =>
                      setSettingsForm({
                        ...(settingsForm || {}),
                        language: e.target.value,
                      })
                    }
                  />
                </div>
                <div style={{ marginBottom: 12 }}>
                  <label>Políticas / notas:</label>
                  <textarea
                    value={settingsForm.policyText || ""}
                    onChange={(e) =>
                      setSettingsForm({
                        ...(settingsForm || {}),
                        policyText: e.target.value,
                      })
                    }
                    rows={4}
                  />
                </div>
                <div>
                  <button
                    className="primary"
                    onClick={() => {
                      // simple validation
                      const errs: Record<string, string> = {};
                      if (
                        !settingsForm ||
                        (settingsForm.defaultDuration || 0) <= 0
                      )
                        errs.defaultDuration = "Duración debe ser mayor que 0";
                      if (!settingsForm || (settingsForm.maxUploadMb || 0) <= 0)
                        errs.maxUploadMb = "Tamaño máximo debe ser mayor que 0";
                      setSettingsErrors(errs);
                      if (Object.keys(errs).length === 0 && settingsForm) {
                        saveSettings(settingsForm);
                      }
                    }}
                  >
                    Guardar configuración
                  </button>
                  {Object.keys(settingsErrors).length > 0 && (
                    <div style={{ color: "var(--danger)", marginTop: 8 }}>
                      {Object.values(settingsErrors).map((m, i) => (
                        <div key={i}>{m}</div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div>
                <p>
                  No hay un endpoint de configuración disponible en este
                  servidor. Puedes implementar `/api/admin/settings` para
                  administrar la configuración global.
                </p>
              </div>
            )}
          </div>
        )}

        {tab === "metrics" && (
          <div className="admin-section">
            <h2>Métricas</h2>
            {loadingMetrics ? (
              <p>Cargando métricas...</p>
            ) : metrics ? (
              <div style={{ maxWidth: 900 }}>
                <pre style={{ whiteSpace: "pre-wrap" }}>
                  {JSON.stringify(metrics, null, 2)}
                </pre>
              </div>
            ) : (
              <p>
                No se encontraron métricas. Implementa `/api/admin/metrics`.
              </p>
            )}
          </div>
        )}

        {tab === "history" && (
          <div className="admin-section">
            <h2>Historial</h2>
            {loadingHistory ? (
              <p>Cargando historial...</p>
            ) : historyList && historyList.length > 0 ? (
              <div>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th>Tipo</th>
                      <th>Entidad</th>
                      <th>Usuario</th>
                      <th>Fecha</th>
                      <th>Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyList.map((h) => (
                      <tr
                        key={h._id || Math.random()}
                        style={{ borderTop: "1px solid #eee" }}
                      >
                        <td>{h.type}</td>
                        <td>{h.entityId || h.entityType}</td>
                        <td>
                          {h.user?.nombre ||
                            h.user?.correo ||
                            h.user?.email ||
                            "-"}
                        </td>
                        <td>
                          {h.createdAt
                            ? new Date(h.createdAt).toLocaleString()
                            : "-"}
                        </td>
                        <td>
                          <button
                            className="ghost"
                            onClick={() => viewHistoryDetails(h._id || "")}
                          >
                            Ver
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No hay historial disponible.</p>
            )}
          </div>
        )}

        {tab === "validacion" && (
          <div className="admin-section">
            <h2>Validación del Modelo (Admin)</h2>
            <div
              style={{
                display: "flex",
                gap: 8,
                alignItems: "center",
                marginBottom: 12,
              }}
            >
              <select
                value={selectedCourseId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setSelectedCourseId(cid);
                  if (cid) loadMaterialsForCourse(cid);
                }}
              >
                <option value="">Selecciona un curso</option>
                {courses.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.title} {c.code ? `(${c.code})` : ""}
                  </option>
                ))}
              </select>
              {selectedCourseId && (
                <button
                  className="ghost"
                  onClick={() => loadMaterialsForCourse(selectedCourseId)}
                >
                  Refrescar materiales
                </button>
              )}
            </div>
            {selectedCourseId ? (
              loadingMaterials ? (
                <p>Cargando materiales...</p>
              ) : courseMaterials.length === 0 ? (
                <p>No hay materiales en este curso.</p>
              ) : (
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th>Unidad</th>
                      <th>Evaluación</th>
                      <th>Subido</th>
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {courseMaterials.map((m: any) => (
                      <tr key={m.index} style={{ borderTop: "1px solid #eee" }}>
                        <td>{m.unit || "General"}</td>
                        <td>{m.evaluationName || "(sin nombre)"}</td>
                        <td>
                          {m.createdAt
                            ? new Date(m.createdAt).toLocaleString()
                            : "-"}
                        </td>
                        <td>
                          <button
                            className="ghost"
                            onClick={() => {
                              setQueryMaterial(m);
                              setQueryOpen(true);
                            }}
                          >
                            Consultar IA
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            ) : (
              <p>
                Selecciona un curso para listar materiales y consultarlos con la
                IA.
              </p>
            )}

            <AIQueryModal
              isOpen={queryOpen}
              onClose={() => setQueryOpen(false)}
              onSubmit={async (params: AIQueryParams) => {
                if (!selectedCourseId || !queryMaterial) return;
                const res = await fetch(
                  `/api/courses/${selectedCourseId}/materials/${queryMaterial.index}/analyze`,
                  {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                      prompt: params.prompt,
                      model: params.model,
                      temperature: params.temperature,
                      topK: params.topK,
                      topP: params.topP,
                      maxOutputTokens: params.maxOutputTokens,
                      candidateCount: params.candidateCount,
                    }),
                  }
                );
                if (!res.ok) {
                  const j = await res.json().catch(() => ({}));
                  throw new Error(j.message || "Error al analizar");
                }
                // Parse result and show immediately in modal
                const j = await res.json();
                const ai = j?.material?.aiResult;
                if (ai) {
                  // Prepare a compact result payload for the modal
                  const payload: AIResultData = {
                    ok: ai.ok,
                    status: ai.status,
                    model: ai.model,
                    analyzedAt: ai.analyzedAt,
                    promptUsed: ai.promptUsed,
                    parsed: ai.parsed,
                    rawText: ai?.raw?.rawText,
                  };
                  setResultData(payload);
                  setResultOpen(true);
                }
                // Refresh materials in the background
                await loadMaterialsForCourse(selectedCourseId);
                // Optionally run forensics (don’t block showing the result)
                if (params.runForensics) {
                  try {
                    const rf = await fetch(
                      `/api/courses/${selectedCourseId}/materials/${queryMaterial.index}/analyze/forensics`,
                      {
                        headers: { Authorization: `Bearer ${token}` },
                        method: "POST",
                      }
                    );
                    if (rf.ok) {
                      await loadMaterialsForCourse(selectedCourseId);
                    }
                  } catch (e) {
                    console.warn("forensics failed", e);
                  }
                }
              }}
            />
            <AIResultModal
              isOpen={resultOpen}
              onClose={() => setResultOpen(false)}
              result={resultData}
            />
          </div>
        )}
      </div>
      {/* Global modals (render regardless of active tab) */}
      <ReportResolutionModal
        isOpen={resolutionOpen}
        reportId={resolutionReportId}
        onClose={() => setResolutionOpen(false)}
        onResolved={() => {
          loadReports();
        }}
      />
    </div>
  );
};

export default AdminPanel;
