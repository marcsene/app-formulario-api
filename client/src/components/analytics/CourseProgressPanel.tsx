import React, { useState } from "react";
import type { CourseProgress } from "../../services/analyticsApi";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";

export interface CourseProgressPanelProps {
  data: CourseProgress | null;
  loading?: boolean;
  onRefresh?: (groupBy: string) => void;
}

export const CourseProgressPanel: React.FC<CourseProgressPanelProps> = ({
  data,
  loading,
  onRefresh,
}) => {
  const [groupBy, setGroupBy] = useState<string>("name");

  const handleGroupByChange = (newGroupBy: string) => {
    setGroupBy(newGroupBy);
    if (onRefresh) {
      onRefresh(newGroupBy);
    }
  };

  return (
    <div className="panel" style={{ marginBottom: 28 }}>
      <div
        className="panel-header"
        style={{
          marginBottom: 12,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <h4 style={{ margin: 0 }}>Progreso del Curso</h4>
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <label style={{ fontSize: 13, fontWeight: 500 }}>Agrupar por:</label>
          <select
            value={groupBy}
            onChange={(e) => handleGroupByChange(e.target.value)}
            disabled={!!loading}
            style={{
              padding: "4px 8px",
              fontSize: 13,
              borderRadius: 4,
              border: "1px solid var(--border)",
            }}
          >
            <option value="name">Nombre de Evaluación</option>
            <option value="name+unit">Nombre + Unidad</option>
            <option value="name+section">Nombre + Sección</option>
            <option value="name+unit+section">Nombre + Unidad + Sección</option>
          </select>
          <button
            className="small-btn"
            disabled={!!loading}
            onClick={() => onRefresh && onRefresh(groupBy)}
          >
            {loading ? "Actualizando..." : "Refrescar"}
          </button>
        </div>
      </div>
      {!data && !loading && (
        <p style={{ color: "var(--text-light)" }}>
          No hay datos de progreso aún.
        </p>
      )}
      {loading && (
        <p style={{ color: "var(--text-light)" }}>Cargando progreso...</p>
      )}
      {data && (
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
              <div className="metric-label">Evaluaciones</div>
              <div className="metric-value">{data.evaluations.length}</div>
            </div>
            <div className="metric-box">
              <div className="metric-label">Promedio global</div>
              <div className="metric-value">
                {data.overallAverage?.toFixed(2) ?? "-"}
              </div>
            </div>
          </div>
          {/* Trend chart */}
          <div style={{ width: "100%", height: 220, marginBottom: 16 }}>
            <ResponsiveContainer>
              <LineChart
                data={data.trend}
                margin={{ top: 10, right: 10, bottom: 10, left: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis
                  dataKey="index"
                  label={{
                    value: "Evaluación",
                    position: "insideBottomRight",
                    offset: -5,
                  }}
                />
                <YAxis domain={[1, 7]} ticks={[1, 2, 3, 4, 5, 6, 7]} />
                <Tooltip
                  formatter={(v: any) => [Number(v).toFixed(2), "Promedio"]}
                />
                <Line
                  type="monotone"
                  dataKey="score"
                  stroke="#06B6D4"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          {/* Table */}
          <table
            className="simple-table"
            style={{ width: "100%", fontSize: 14 }}
          >
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>#</th>
                <th style={{ textAlign: "left" }}>Evaluación</th>
                <th style={{ textAlign: "left" }}>Unidad</th>
                <th style={{ textAlign: "left" }}>Sección</th>
                <th style={{ textAlign: "left" }}>Promedio</th>
                <th style={{ textAlign: "left" }}>Alumnos</th>
              </tr>
            </thead>
            <tbody>
              {data.evaluations.map((ev, idx) => (
                <tr key={ev.key}>
                  <td>{idx + 1}</td>
                  <td>{ev.evaluationName || "-"}</td>
                  <td>{ev.unit || "-"}</td>
                  <td>{ev.sectionCode || "-"}</td>
                  <td>{ev.averageScore?.toFixed(2)}</td>
                  <td>{ev.studentCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
};

export default CourseProgressPanel;
