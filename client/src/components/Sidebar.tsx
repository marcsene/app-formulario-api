import React from "react";
import "../pages/styles/TeacherPanel.css";
import "./Sidebar.css";

type Item = any;

type Props = {
  items: Item[];
  activeId?: string | null;
  onSelect: (item: Item) => void;
  onOpenSections?: (sectionCode?: string) => void;
  // Student mode: show only the student's own section
  currentUserId?: string;
  onlyStudentOwnSection?: boolean;
};

const IconCourse = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <rect
      x="3"
      y="6"
      width="18"
      height="12"
      rx="2"
      stroke="#0f172a"
      strokeWidth="1.2"
      fill="#fff3b0"
    />
    <path d="M6 10h12" stroke="#0f172a" strokeWidth="1" strokeLinecap="round" />
  </svg>
);

const Sidebar: React.FC<Props> = ({
  items,
  activeId,
  onSelect,
  onOpenSections,
  currentUserId,
  onlyStudentOwnSection,
}) => {
  const activeCourse = items.find((it) => String(it._id) === String(activeId));
  const allSections = (activeCourse && activeCourse.sections) || [];
  const visibleSections =
    onlyStudentOwnSection && currentUserId
      ? allSections.filter((s: any) =>
          (s.students || []).some(
            (sid: any) => String(sid._id || sid) === String(currentUserId)
          )
        )
      : allSections;
  return (
    <aside className="teacher-sidebar">
      <div className="brand">
        <img src="/" alt="" style={{ display: "none" }} />
        <div style={{ fontWeight: 700 }}>Materias</div>
      </div>

      <nav className="nav-list" role="list">
        {items.map((it) => {
          const active = activeId && String(activeId) === String(it._id);
          return (
            <div
              key={it._id}
              role="listitem"
              tabIndex={0}
              className={`nav-item ${active ? "active" : ""}`}
              onClick={() => onSelect(it)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") onSelect(it);
              }}
            >
              <div className="nav-icon">
                <IconCourse />
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ fontWeight: 700 }}>{it.title}</div>
                <div style={{ fontSize: 12, color: "#6b7280" }}>
                  Alumnos: {it.students?.length || 0}
                </div>
              </div>
            </div>
          );
        })}
      </nav>

      <div style={{ marginTop: 12, padding: 12 }}>
        <h4 style={{ margin: "8px 0" }}>Secciones</h4>
        {!activeCourse || visibleSections.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            {onOpenSections
              ? "No hay secciones. Usa ‘Gestionar Secciones’."
              : "No tienes sección asignada."}
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {visibleSections.map((s: any) => (
              <button
                key={s.code || s._id}
                onClick={() => onOpenSections && onOpenSections(s.code)}
                style={{
                  textAlign: "left",
                  background: "transparent",
                  border: `1px solid var(--border)`,
                  color: "var(--text-dark)",
                  borderRadius: 8,
                  padding: "8px 10px",
                  cursor: "pointer",
                }}
                title={`Abrir sección ${s.code}`}
              >
                <div style={{ fontWeight: 600 }}>Sección {s.code}</div>
                <div style={{ fontSize: 12, color: "var(--text-light)" }}>
                  {s.students?.length || 0} estudiantes
                </div>
              </button>
            ))}
          </div>
        )}
        {onOpenSections && (
          <div style={{ marginTop: 8 }}>
            <button
              onClick={() => onOpenSections && onOpenSections()}
              style={{
                width: "100%",
                background: "var(--card-bg)",
                color: "var(--text-dark)",
                border: `1px dashed var(--border)`,
                padding: "8px 10px",
                borderRadius: 8,
                cursor: "pointer",
              }}
            >
              Gestionar Secciones
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};

export default Sidebar;
