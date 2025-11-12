import React, { useMemo, useState } from "react";
import type { CriterionStat } from "../../services/analyticsApi";

export interface CriteriaAveragesTableProps {
  criteria: CriterionStat[];
}

function scoreColor(n: number): string {
  if (n >= 85) return "#10B981"; // verde
  if (n >= 70) return "#3B82F6"; // azul
  if (n >= 50) return "#F59E0B"; // ámbar
  return "#EF4444"; // rojo
}

// Extract weight from either explicit field (preferred) or fallback to pattern in criterion text
function resolveWeight(c: CriterionStat): number | null {
  if (typeof c.weightPercent === "number") return c.weightPercent;
  const m = String(c.criterion).match(/\((\d{1,3})%\)/);
  if (!m) return null;
  const v = parseInt(m[1], 10);
  return Number.isNaN(v) ? null : v;
}

export const CriteriaAveragesTable: React.FC<CriteriaAveragesTableProps> = ({
  criteria,
}) => {
  if (!criteria || criteria.length === 0) {
    return <p style={{ color: "var(--text-light)" }}>Sin criterios.</p>;
  }

  // Ordenar por defecto por promedio ascendente (resalta debilidades)
  const [sortBy, setSortBy] = useState<
    | "criterion"
    | "average"
    | "min"
    | "max"
    | "count"
    | "weight"
    | "impact"
    | "risk"
  >("impact");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [filter, setFilter] = useState<"all" | "risk" | "critical">("all");

  const rows = useMemo(() => {
    const total = criteria.length || 1;
    const enriched = criteria.map((c) => {
      const weight = resolveWeight(c);
      const weightNorm = weight != null ? weight / 100 : 1 / total;
      const impact = (100 - c.averageAssessment) * weightNorm;
      const risk =
        c.averageAssessment < 50
          ? 3
          : c.averageAssessment < 60
          ? 2
          : c.averageAssessment < 70
          ? 1
          : 0;
      return { ...c, weight, impact, risk } as any;
    });

    const filtered = enriched.filter((r: any) => {
      if (filter === "critical") return r.risk >= 2; // < 60%
      if (filter === "risk") return r.risk >= 1; // < 70%
      return true;
    });

    const sorted = filtered.slice().sort((a: any, b: any) => {
      const dir = sortDir === "asc" ? 1 : -1;
      switch (sortBy) {
        case "criterion":
          return dir * a.criterion.localeCompare(b.criterion);
        case "min":
          return dir * (a.min - b.min);
        case "max":
          return dir * (a.max - b.max);
        case "count":
          return dir * (a.count - b.count);
        case "weight":
          return dir * ((a.weight || 0) - (b.weight || 0));
        case "risk":
          return dir * (a.risk - b.risk);
        case "impact":
          return dir * (a.impact - b.impact);
        case "average":
        default:
          return dir * (a.averageAssessment - b.averageAssessment);
      }
    });
    return sorted;
  }, [criteria, sortBy, sortDir, filter]);

  const toggleSort = (key: typeof sortBy) => {
    if (sortBy === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortBy(key);
      setSortDir("asc");
    }
  };

  const header = (label: string, key: typeof sortBy) => (
    <button
      onClick={() => toggleSort(key)}
      style={{
        background: "transparent",
        border: 0,
        padding: 0,
        cursor: "pointer",
        fontWeight: 600,
      }}
      title="Ordenar"
    >
      {label}
      {sortBy === key ? (sortDir === "asc" ? " ▲" : " ▼") : ""}
    </button>
  );

  return (
    <div>
      {/* Filtros rápidos */}
      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        <button
          className={`btn-chip ${filter === "all" ? "active" : ""}`}
          onClick={() => setFilter("all")}
        >
          Todos
        </button>
        <button
          className={`btn-chip ${filter === "risk" ? "active" : ""}`}
          onClick={() => setFilter("risk")}
          title="Promedio < 70%"
        >
          En riesgo
        </button>
        <button
          className={`btn-chip ${filter === "critical" ? "active" : ""}`}
          onClick={() => setFilter("critical")}
          title="Promedio < 60%"
        >
          Críticos
        </button>
      </div>

      <table className="simple-table" style={{ width: "100%", fontSize: 13 }}>
        <thead>
          <tr>
            <th style={{ textAlign: "left" }}>
              {header("Criterio", "criterion")}
            </th>
            <th style={{ textAlign: "left" }}>{header("Peso", "weight")}</th>
            <th style={{ textAlign: "left" }}>
              {header("Promedio", "average")}
            </th>
            <th style={{ textAlign: "left" }}>{header("Mín", "min")}</th>
            <th style={{ textAlign: "left" }}>{header("Máx", "max")}</th>
            <th
              style={{ textAlign: "left" }}
              title="Número de entregas que contribuyen a este criterio"
            >
              {header("Conteo", "count")}
            </th>
            <th
              style={{ textAlign: "left" }}
              title="Mayor impacto indica mayor brecha ponderada"
            >
              {header("Impacto", "impact")}
            </th>
            <th style={{ textAlign: "left" }}>{header("Riesgo", "risk")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c: any, i) => (
            <tr
              key={c.criterion}
              style={{ background: i % 2 ? "var(--surface)" : "transparent" }}
            >
              <td style={{ maxWidth: 520 }}>
                <div style={{ whiteSpace: "normal" }}>{c.criterion}</div>
              </td>
              <td style={{ width: 90 }}>
                {c.weight != null ? `${c.weight}%` : "-"}
              </td>
              <td style={{ width: 240 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div
                    style={{
                      position: "relative",
                      height: 10,
                      width: 160,
                      background: "var(--border)",
                      borderRadius: 999,
                      overflow: "hidden",
                    }}
                    aria-label={`Promedio ${c.averageAssessment.toFixed(2)}%`}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: `${Math.max(
                          0,
                          Math.min(100, c.averageAssessment)
                        )}%`,
                        background: scoreColor(c.averageAssessment),
                      }}
                    />
                  </div>
                  <span style={{ minWidth: 48 }}>
                    {c.averageAssessment.toFixed(2)}%
                  </span>
                </div>
              </td>
              <td style={{ width: 70 }}>{c.min.toFixed(2)}%</td>
              <td style={{ width: 70 }}>{c.max.toFixed(2)}%</td>
              <td style={{ width: 70 }}>{c.count}</td>
              <td style={{ width: 90 }}>{c.impact.toFixed(1)}</td>
              <td style={{ width: 90 }}>
                {c.averageAssessment < 50 ? (
                  <span style={{ color: "#ef4444", fontWeight: 600 }}>
                    Crítico
                  </span>
                ) : c.averageAssessment < 60 ? (
                  <span style={{ color: "#f59e0b", fontWeight: 600 }}>
                    Riesgo
                  </span>
                ) : c.averageAssessment < 70 ? (
                  <span style={{ color: "#d97706" }}>Atención</span>
                ) : (
                  <span style={{ color: "#10b981" }}>OK</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default CriteriaAveragesTable;
