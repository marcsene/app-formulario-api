import React from "react";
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
  onRefresh?: () => void;
}

export const CourseProgressPanel: React.FC<CourseProgressPanelProps> = ({
  data,
  loading,
  onRefresh,
}) => {
  return (
    <div className="panel" style={{ marginBottom: 28 }}>
      <div
        className="panel-header"
        style={{
          marginBottom: 12,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <h4 style={{ margin: 0 }}>Progreso del Curso</h4>
        <button className="small-btn" disabled={!!loading} onClick={onRefresh}>
          {loading ? "Actualizando..." : "Refrescar"}
        </button>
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
                <th style={{ textAlign: "left" }}>Promedio</th>
                <th style={{ textAlign: "left" }}>Alumnos</th>
              </tr>
            </thead>
            <tbody>
              {data.evaluations.map((ev) => (
                <tr key={ev.key}>
                  <td>{ev.index + 1}</td>
                  <td>{ev.evaluationName || "-"}</td>
                  <td>{ev.unit || "-"}</td>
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
