import React from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  ReferenceLine,
  Cell,
} from "recharts";
import type { CohortAnalyticsSubmission } from "../../services/analyticsApi";

export interface StudentScoresChartProps {
  submissions: CohortAnalyticsSubmission[];
}

function makeData(subs: CohortAnalyticsSubmission[]) {
  if (!Array.isArray(subs)) return [];
  // sort ascending by score so visual shows progression left->right
  const arr = subs.slice().map((s) => {
    let displayName = s.uploaderName || `#${(s.index ?? 0) + 1}`;
    if (Array.isArray(s.students) && s.students.length > 0) {
      const names = s.students
        .map((st) => st.fullName || st.nombre || "")
        .filter(Boolean);
      if (names.length > 0) {
        // Show first student + "+N" if group larger than 1
        displayName = names[0];
        if (names.length > 1) displayName += ` +${names.length - 1}`;
      }
    }
    return {
      index: s.index,
      name: displayName,
      score: typeof s.finalScore === "number" ? s.finalScore : null,
      published: !!s.published,
    };
  });
  arr.sort((a, b) => {
    const sa = a.score == null ? -Infinity : a.score;
    const sb = b.score == null ? -Infinity : b.score;
    return sa - sb;
  });
  return arr;
}

export const StudentScoresChart: React.FC<StudentScoresChartProps> = ({
  submissions,
}) => {
  const data = makeData(submissions || []);
  if (!data || data.length === 0)
    return (
      <p style={{ color: "var(--text-light)" }}>No hay notas para mostrar.</p>
    );

  const passColor = "#10B981"; // green
  const nearColor = "#F59E0B"; // amber (near threshold)
  const failColor = "#EF4444"; // red

  return (
    <div style={{ width: "100%", height: 340 }}>
      <ResponsiveContainer>
        <ComposedChart
          data={data}
          margin={{ top: 20, right: 24, bottom: 80, left: 20 }}
        >
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis
            dataKey="name"
            angle={-45}
            textAnchor="end"
            interval={0}
            height={80}
            tick={{ fontSize: 12 }}
          />
          <YAxis domain={[1, 7]} ticks={[1, 2, 3, 4, 5, 6, 7]} />
          <Tooltip
            formatter={(value: any, name: any) => {
              if (name === "score") {
                const v = typeof value === "number" ? value : null;
                const status =
                  v == null ? "Sin nota" : v >= 4.0 ? "Aprobado" : "Reprobado";
                return [v != null ? v.toFixed(2) : "-", `Nota (${status})`];
              }
              return [value, name];
            }}
            labelFormatter={(l) => `Estudiante: ${l}`}
          />
          <Legend />
          {/* Passing threshold reference line */}
          <ReferenceLine
            y={4.0}
            stroke="#EF4444"
            strokeDasharray="4 4"
            label={{
              value: "Aprobación (4.0)",
              position: "right",
              fill: "#ef4444",
            }}
          />

          <Bar dataKey="score" name="Nota" barSize={36} radius={[6, 6, 0, 0]}>
            {data.map((row, index) => {
              const fill =
                row.score == null
                  ? "#9ca3af"
                  : row.score < 3.5
                  ? failColor
                  : row.score < 4.0
                  ? nearColor
                  : passColor;
              return <Cell key={`cell-${index}`} fill={fill} />;
            })}
          </Bar>

          <Line
            type="monotone"
            dataKey="score"
            name="Tendencia"
            stroke="#06b6d4"
            strokeWidth={2}
            dot={{ r: 4 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
};

export default StudentScoresChart;
