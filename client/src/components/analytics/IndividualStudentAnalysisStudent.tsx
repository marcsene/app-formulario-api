interface CriterionData {
  criterion: string;
  score: number;
  comment?: string;
  maxScore?: number;
}

interface IndividualStudentAnalysisStudentProps {
  studentName: string;
  evaluationName: string;
  finalScore: number;
  criteria: CriterionData[];
}

export default function IndividualStudentAnalysisStudent({
  studentName,
  evaluationName,
  finalScore,
  criteria,
}: IndividualStudentAnalysisStudentProps) {
  // Calculate percentage for each criterion
  const getCriterionPercentage = (score: number, maxScore?: number) => {
    if (maxScore && maxScore > 0) {
      return (score / maxScore) * 100;
    }
    // If no maxScore, assume it's already a percentage (0-100)
    return score;
  };

  // Get color based on percentage
  const getScoreColor = (percentage: number) => {
    if (percentage >= 80) return "#10b981"; // green - Excelente
    if (percentage >= 60) return "#f59e0b"; // orange - Suficiente
    if (percentage >= 40) return "#ef4444"; // red - Necesita mejorar
    return "#dc2626"; // dark red - Crítico
  };

  // Get status label based on percentage
  const getStatusLabel = (percentage: number) => {
    if (percentage >= 80) return "Excelente";
    if (percentage >= 60) return "Suficiente";
    if (percentage >= 40) return "Necesita mejorar";
    return "Necesita mejorar";
  };

  // Check if passing
  const isPassing = finalScore >= 4.0;

  return (
    <div style={{ padding: "0 20px" }}>
      {/* Header Card */}
      <div
        style={{
          background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
          borderRadius: 12,
          padding: 32,
          marginBottom: 24,
          color: "white",
        }}
      >
        <h3 style={{ margin: "0 0 8px 0", fontSize: 24, fontWeight: 700 }}>
          {studentName}
        </h3>
        <div style={{ fontSize: 14, opacity: 0.95, marginBottom: 16 }}>
          {evaluationName}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          <div>
            <div style={{ fontSize: 12, opacity: 0.9, marginBottom: 4 }}>
              Nota Final
            </div>
            <div style={{ fontSize: 48, fontWeight: 700, lineHeight: 1 }}>
              {finalScore.toFixed(1)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 12, opacity: 0.9, marginBottom: 4 }}>
              Estado
            </div>
            <div
              style={{
                display: "inline-block",
                padding: "6px 16px",
                borderRadius: 20,
                background: isPassing
                  ? "rgba(16, 185, 129, 0.2)"
                  : "rgba(239, 68, 68, 0.2)",
                fontSize: 14,
                fontWeight: 600,
              }}
            >
              {isPassing ? "✓ Aprobado" : "Necesita mejorar"}
            </div>
          </div>
        </div>
        <div
          style={{
            marginTop: 12,
            fontSize: 12,
            opacity: 0.85,
            display: "flex",
            alignItems: "center",
            gap: 4,
          }}
        >
          <span>Fuente: finalScore</span>
        </div>
        <div
          style={{
            marginTop: 8,
            fontSize: 12,
            opacity: 0.85,
          }}
        >
          Uso estimado de IA: 30%
        </div>
        <div
          style={{
            marginTop: 8,
            height: 4,
            background: "rgba(255, 255, 255, 0.3)",
            borderRadius: 2,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              width: "30%",
              height: "100%",
              background: "#fbbf24",
            }}
          />
        </div>
      </div>

      {/* Performance by Criterion */}
      <h4
        style={{
          fontSize: 18,
          fontWeight: 600,
          marginBottom: 16,
          color: "var(--text-dark)",
        }}
      >
        Desempeño por Criterio
      </h4>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {criteria.map((criterion, index) => {
          const percentage = getCriterionPercentage(
            criterion.score,
            criterion.maxScore
          );
          const color = getScoreColor(percentage);
          const statusLabel = getStatusLabel(percentage);

          return (
            <div
              key={index}
              style={{
                border: "1px solid var(--border)",
                borderRadius: 8,
                padding: 20,
                background: "var(--card-bg)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  marginBottom: 12,
                }}
              >
                <div style={{ flex: 1 }}>
                  <h5
                    style={{
                      margin: 0,
                      fontSize: 15,
                      fontWeight: 600,
                      color: "var(--text-dark)",
                    }}
                  >
                    {criterion.criterion}
                  </h5>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div
                    style={{
                      fontSize: 24,
                      fontWeight: 700,
                      color: color,
                    }}
                  >
                    {Math.round(percentage)}%
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: color,
                      marginTop: 2,
                    }}
                  >
                    {statusLabel}
                  </div>
                </div>
              </div>

              {/* Progress bar */}
              <div
                style={{
                  width: "100%",
                  height: 8,
                  background: "var(--surface)",
                  borderRadius: 4,
                  overflow: "hidden",
                  marginBottom: criterion.comment ? 12 : 0,
                }}
              >
                <div
                  style={{
                    width: `${percentage}%`,
                    height: "100%",
                    background: color,
                    transition: "width 0.3s ease",
                  }}
                />
              </div>

              {/* Comment */}
              {criterion.comment && (
                <div
                  style={{
                    fontSize: 13,
                    lineHeight: 1.6,
                    color: "var(--text-light)",
                    whiteSpace: "pre-wrap",
                  }}
                >
                  {criterion.comment}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
