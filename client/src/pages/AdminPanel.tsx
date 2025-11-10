import React, { useEffect, useState } from "react";

type User = {
  _id: string;
  nombre: string;
  apellido: string;
  correo: string;
  rut?: string;
  perfil?: string;
};

type Evaluation = {
  label?: string;
  finalScore?: number;
  scorePercent?: number;
  feedback?: string;
  published?: boolean;
  publishedAt?: string | Date;
};

type GradeEntry = {
  student?: { _id?: string; nombre?: string; apellido?: string; correo?: string; rut?: string };
  evaluations: Evaluation[];
};

type Section = {
  sectionId: string;
  courseId?: string | null;
  courseTitle?: string;
  code?: string;
  title?: string;
  gradebook: GradeEntry[];
};

const AdminPanel: React.FC = () => {
  const [tab, setTab] = useState<"users" | "evals">("users");
  const [users, setUsers] = useState<User[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [sections, setSections] = useState<Section[]>([]);
  const [loadingEvals, setLoadingEvals] = useState(false);

  const token = localStorage.getItem("token");

  useEffect(() => {
    if (tab === "users") loadUsers();
    if (tab === "evals") loadEvals();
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
        console.warn("/api/users/all no disponible, intentando fallback /api/users/search?q=");
        const res2 = await fetch("/api/users/search?q=", { headers: { Authorization: `Bearer ${token}` } });
        if (!res2.ok) throw new Error("Error cargando usuarios por fallback");
        const list = await res2.json();
        // /api/users/search returns an array of users
        setUsers(Array.isArray(list) ? list : list.users || []);
        alert("Nota: el servidor en ejecución no expone el endpoint completo de administración. Mostrando solo estudiantes (fallback). Para ver todos los usuarios, actualiza/reinicia el servidor a la última versión.");
      }
    } catch (e) {
      console.error(e);
      alert("No se pudieron cargar los usuarios. Revisa la consola.");
    } finally {
      setLoadingUsers(false);
    }
  }

  async function loadEvals() {
    setLoadingEvals(true);
    try {
      const res = await fetch("/api/admin/evaluations", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Error cargando evaluaciones");
      const j = await res.json();
      setSections(j.sections || []);
    } catch (e) {
      console.error(e);
      alert("No se pudieron cargar evaluaciones. Revisa la consola.");
    } finally {
      setLoadingEvals(false);
    }
  }

  async function changePerfil(userId: string, perfil: string) {
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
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

  return (
    <div style={{ padding: 24 }}>
      <h1>Panel de Administrador</h1>
      <div style={{ marginBottom: 16 }}>
        <button onClick={() => setTab("users")} disabled={tab === "users"} style={{ marginRight: 8 }}>
          Usuarios
        </button>
        <button onClick={() => setTab("evals")} disabled={tab === "evals"}>
          Evaluaciones / Feedbacks
        </button>
      </div>

      {tab === "users" && (
        <div>
          <h2>Usuarios</h2>
          {loadingUsers ? (
            <p>Cargando usuarios...</p>
          ) : (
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
                    <td>{u.nombre} {u.apellido}</td>
                    <td>{u.correo}</td>
                    <td>{u.rut}</td>
                    <td>{u.perfil}</td>
                    <td>
                      <select defaultValue={u.perfil} onChange={(e) => changePerfil(u._id, e.target.value)}>
                        <option value="Estudiante">Estudiante</option>
                        <option value="Docente">Docente</option>
                        <option value="Administrador">Administrador</option>
                      </select>
                      <button onClick={() => deleteUser(u._id)} style={{ marginLeft: 8 }}>Eliminar</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === "evals" && (
        <div>
          <h2>Evaluaciones y feedbacks</h2>
          {loadingEvals ? (
            <p>Cargando evaluaciones...</p>
          ) : (
            <div>
              {sections.map((s) => (
                <div key={s.sectionId} style={{ border: "1px solid #ddd", padding: 12, marginBottom: 12 }}>
                  <strong>{s.courseTitle} — {s.code} {s.title}</strong>
                  <div style={{ marginTop: 8 }}>
                    <table style={{ width: "100%" }}>
                      <thead>
                        <tr>
                          <th>Estudiante</th>
                          <th>Evaluación</th>
                          <th>Nota</th>
                          <th>Feedback</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.gradebook.map((g: GradeEntry) => (
                          <tr key={g.student?._id || Math.random()}>
                            <td>{g.student ? `${g.student.nombre} ${g.student.apellido}` : "(sin datos)"}</td>
                            <td>
                              {g.evaluations && g.evaluations.length > 0 ? (
                                g.evaluations.map((ev: Evaluation, i: number) => (
                                  <div key={i}>{ev.label}</div>
                                ))
                              ) : (
                                <em>No hay evaluaciones</em>
                              )}
                            </td>
                            <td>
                              {g.evaluations && g.evaluations.length > 0 ? (
                                g.evaluations.map((ev: Evaluation, i: number) => (
                                  <div key={i}>{ev.finalScore ?? ev.scorePercent ?? "-"}</div>
                                ))
                              ) : "-"}
                            </td>
                            <td>
                              {g.evaluations && g.evaluations.length > 0 ? (
                                g.evaluations.map((ev: Evaluation, i: number) => (
                                  <div key={i}>{ev.feedback || "(sin feedback)"}</div>
                                ))
                              ) : "-"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AdminPanel;