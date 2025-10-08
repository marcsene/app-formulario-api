import { useEffect, useState } from "react";
import "../pages/styles/RegisterStyle.css";

export default function TeacherPanel() {
  const [courses, setCourses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('token');
    const userId = localStorage.getItem('userId');
    if (!token || !userId) {
      setLoading(false);
      return;
    }

    // fetch courses for logged in teacher
    fetch(`http://localhost:4000/api/courses?teacher=${userId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((list) => setCourses(list))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="register-page">
      <div className="card">
        <header className="card-header">
          <h2>Panel docente</h2>
          <p className="muted">Tus ramos y alumnos</p>
        </header>

        <div style={{ padding: 12 }}>
          {loading ? (
            <p className="muted">Cargando...</p>
          ) : courses.length === 0 ? (
            <p className="muted">No tienes ramos asignados</p>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {courses.map((c) => (
                <div key={c._id} className="card" style={{ padding: 12 }}>
                  <h3>{c.title}</h3>
                  <p className="muted">Alumnos inscritos: {c.students?.length || 0}</p>
                  {c.students?.length > 0 && (
                    <div style={{ marginTop: 8 }}>
                      <strong>Lista de alumnos</strong>
                      <ul>
                        {c.students.map((s: any) => (
                          <li key={s._id}>{s.nombre} {s.apellido} — {s.correo}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
