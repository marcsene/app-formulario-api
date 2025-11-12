import { useMemo } from "react";
import type {
  CohortAnalytics,
  CriterionStat,
} from "../../services/analyticsApi";

export interface CohortSummaryPanelProps {
  cohort: CohortAnalytics;
}

// (Potential future use) helper to categorize risk tiers per criterion
// function riskLevel(avg: number): "critico" | "riesgo" | "atencion" | "ok" {
//   if (avg < 50) return "critico";
//   if (avg < 60) return "riesgo";
//   if (avg < 70) return "atencion";
//   return "ok";
// }

export default function CohortSummaryPanel({
  cohort,
}: CohortSummaryPanelProps) {
  const { stats, submissions, criteria } = cohort || ({} as CohortAnalytics);

  const summary = useMemo(() => {
    const total = stats?.count || 0;
    const scores = (submissions || [])
      .map((s) => (typeof s.finalScore === "number" ? s.finalScore : null))
      .filter((n): n is number => n != null);

    const failing = scores.filter((n) => n < 4.0).length;
    const passRate =
      total > 0 ? Math.round(((total - failing) / total) * 100) : 0;

    // Count risky criteria
    const risky = (criteria || []).filter(
      (c) => c.averageAssessment < 60
    ).length;

    // Compute simple impact: (100 - avg) * weightNorm, where weightNorm is weight%/100 or 1/criteriaCount
    const countCriteria = (criteria || []).length || 1;
    const parsed = (criteria || []).map((c) => {
      const m = String(c.criterion).match(/\((\d{1,3})%\)/);
      const weight = m ? Math.min(100, Math.max(0, parseInt(m[1], 10))) : null;
      const weightNorm = weight != null ? weight / 100 : 1 / countCriteria;
      const impact = (100 - c.averageAssessment) * weightNorm;
      return { ...c, impact } as CriterionStat & { impact: number };
    });

    parsed.sort((a, b) => b.impact - a.impact);
    const weakest = parsed.slice(0, 3);

    return { total, failing, passRate, risky, weakest };
  }, [stats, submissions, criteria]);

  return (
    <div
      style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 12 }}
    >
      <div className="metric-box">
        <div className="metric-label">Promedio</div>
        <div className="metric-value">
          {stats?.average != null ? stats.average.toFixed(2) : "-"}
        </div>
      </div>
      <div className="metric-box">
        <div className="metric-label">Aprobación</div>
        <div className="metric-value">{summary.passRate}%</div>
      </div>
      <div
        className="metric-box"
        title="Cantidad de estudiantes con nota < 4.0"
      >
        <div className="metric-label">Reprobados</div>
        <div className="metric-value">{summary.failing}</div>
      </div>
      <div className="metric-box" title="Criterios con promedio < 60%">
        <div className="metric-label">Criterios en riesgo</div>
        <div className="metric-value">{summary.risky}</div>
      </div>
      {/* Weakest criteria list */}
      <div
        style={{
          flex: 1,
          minWidth: 300,
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 8,
          padding: 12,
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
          Principales debilidades
        </div>
        {(summary.weakest || []).length === 0 ? (
          <div style={{ color: "var(--text-light)", fontSize: 13 }}>
            Sin datos suficientes.
          </div>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 16 }}>
            {summary.weakest.map((c, i) => (
              <li
                key={c.criterion + i}
                style={{ fontSize: 13, marginBottom: 4 }}
              >
                <span style={{ fontWeight: 600 }}>{c.criterion}</span>
                <span style={{ marginLeft: 8, color: "var(--text-light)" }}>
                  Promedio {c.averageAssessment.toFixed(1)}%, impacto{" "}
                  {(c as any).impact.toFixed(1)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
