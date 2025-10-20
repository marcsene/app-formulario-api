import React from "react";
import "../pages/styles/TeacherPanel.css";
import "./Sidebar.css";

type Item = any;

type Props = {
  items: Item[];
  activeId?: string | null;
  onSelect: (item: Item) => void;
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

const Sidebar: React.FC<Props> = ({ items, activeId, onSelect }) => {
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
        <h4>Secciones</h4>
        <p className="muted">
          (Próximamente) Organiza secciones por materia aquí.
        </p>
      </div>
    </aside>
  );
};

export default Sidebar;
