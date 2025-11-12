import React from "react";

interface RubricItem {
  criterion: string;
  evaluationAssessment: number;
  weight?: number;
  feedback?: string;
}

interface IndividualAnalysisData {
  studentName: string;
  evaluationName: string;
  finalScore: number;
  rubricItems: RubricItem[];
  summary?: string;
  strengths?: string[];
  weaknesses?: string[];
  suggestions?: string[];
  publishedAt?: string;
}

interface IndividualStudentAnalysisProps {
  data: IndividualAnalysisData;
}

function getScoreColor(score: number): string {
  if (score >= 85) return "#10B981";
  if (score >= 70) return "#3B82F6";
  if (score >= 50) return "#F59E0B";
  return "#EF4444";
}

function getScoreStatus(score: number): string {
  if (score >= 85) return "Excelente";
  if (score >= 70) return "Bueno";
  if (score >= 50) return "Suficiente";
  return "Necesita mejorar";
}

export const IndividualStudentAnalysis: React.FC<
  IndividualStudentAnalysisProps
> = ({ data }) => {
  const finalScoreOutOf7 = data.finalScore;
  const passStatus = finalScoreOutOf7 >= 4.0 ? "Aprobado" : "Reprobado";
  const passColor = finalScoreOutOf7 >= 4.0 ? "#11eca3ff" : "#EF4444";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {/* Header Card */}
      <div
        style={{
          background: "linear-gradient(135deg, #4800f1ff 0%, #530ada81 100%)",
          padding: 24,
          borderRadius: 12,
          color: "white",
        }}
      >
        <h3 style={{ margin: 0, marginBottom: 8, fontSize: 20 }}>
          {data.studentName}
        </h3>
        <div style={{ opacity: 0.9, fontSize: 15, marginBottom: 16 }}>
          {data.evaluationName}
        </div>
        <div style={{ display: "flex", gap: 32, alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 13, opacity: 0.8, marginBottom: 4 }}>
              Nota Final
            </div>
            <div style={{ fontSize: 36, fontWeight: 700 }}>
              {finalScoreOutOf7.toFixed(1)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 13, opacity: 0.8, marginBottom: 4 }}>
              Estado
            </div>
            <div
              style={{
                fontSize: 18,
                fontWeight: 600,
                color: passColor,
                background: "rgba(161, 159, 159, 0.45)",
                padding: "4px 12px",
                borderRadius: 6,
                display: "inline-block",
              }}
            >
              {passStatus}
            </div>
          </div>
          {data.publishedAt && (
            <div
              style={{
                marginLeft: "auto",
                fontSize: 18,
                opacity: 0.8,
              }}
            >
              Publicado: {new Date(data.publishedAt).toLocaleDateString()}
            </div>
          )}
        </div>
      </div>

      {/* Rubric Criteria Detail */}
      <div>
        <h4 style={{ margin: "0 0 12px 0", fontSize: 16 }}>
          Desempeño por Criterio
        </h4>
        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: 8,
            overflow: "hidden",
          }}
        >
          {data.rubricItems.map((item, idx) => {
            const score = item.evaluationAssessment;
            const status = getScoreStatus(score);
            const color = getScoreColor(score);
            return (
              <div
                key={idx}
                style={{
                  padding: 16,
                  borderBottom:
                    idx < data.rubricItems.length - 1
                      ? "1px solid var(--border)"
                      : "none",
                  background:
                    idx % 2 === 0 ? "var(--surface)" : "var(--card-bg)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    marginBottom: 8,
                  }}
                >
                  <div style={{ flex: 1, paddingRight: 16 }}>
                    <div style={{ fontWeight: 600, marginBottom: 4 }}>
                      {item.criterion}
                      {item.weight && (
                        <span
                          style={{
                            marginLeft: 8,
                            fontSize: 13,
                            color: "var(--text-light)",
                            fontWeight: 400,
                          }}
                        >
                          ({item.weight}%)
                        </span>
                      )}
                    </div>
                    {item.feedback && (
                      <div
                        style={{
                          fontSize: 13,
                          color: "var(--text-light)",
                          marginTop: 4,
                        }}
                      >
                        {item.feedback}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div
                      style={{
                        fontSize: 24,
                        fontWeight: 700,
                        color: color,
                      }}
                    >
                      {score.toFixed(0)}%
                    </div>
                    <div style={{ fontSize: 12, color: color, marginTop: 2 }}>
                      {status}
                    </div>
                  </div>
                </div>
                {/* Progress bar */}
                <div
                  style={{
                    height: 8,
                    background: "var(--border)",
                    borderRadius: 4,
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${score}%`,
                      background: color,
                      transition: "width 0.3s ease",
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Summary sections */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {data.strengths && data.strengths.length > 0 && (
          <div
            style={{
              padding: 16,
              background: "var(--success-bg)",
              border: "1px solid var(--success-text)",
              borderRadius: 8,
            }}
          >
            <h5
              style={{
                margin: "0 0 12px 0",
                color: "var(--success-text)",
                fontSize: 14,
                fontWeight: 600,
              }}
            >
              ✓ Fortalezas
            </h5>
            <ul style={{ margin: 0, paddingLeft: 20, fontSize: 13 }}>
              {data.strengths.map((s, i) => (
                <li key={i} style={{ marginBottom: 6 }}>
                  {s}
                </li>
              ))}
            </ul>
          </div>
        )}

        {data.weaknesses && data.weaknesses.length > 0 && (
          <div
            style={{
              padding: 16,
              background: "var(--error-bg)",
              border: "1px solid var(--error-border)",
              borderRadius: 8,
            }}
          >
            <h5
              style={{
                margin: "0 0 12px 0",
                color: "var(--error-text)",
                fontSize: 14,
                fontWeight: 600,
              }}
            >
              ⚠ Áreas de mejora
            </h5>
            <ul style={{ margin: 0, paddingLeft: 20, fontSize: 13 }}>
              {data.weaknesses.map((w, i) => (
                <li key={i} style={{ marginBottom: 6 }}>
                  {w}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {data.suggestions && data.suggestions.length > 0 && (
        <div
          style={{
            padding: 16,
            background: "var(--info-bg)",
            border: "1px solid var(--info-border)",
            borderRadius: 8,
          }}
        >
          <h5
            style={{
              margin: "0 0 12px 0",
              color: "var(--info-text)",
              fontSize: 14,
              fontWeight: 600,
            }}
          >
            💡 Sugerencias
          </h5>
          <ul style={{ margin: 0, paddingLeft: 20, fontSize: 13 }}>
            {data.suggestions.map((s, i) => (
              <li key={i} style={{ marginBottom: 6 }}>
                {s}
              </li>
            ))}
          </ul>
        </div>
      )}

      {data.summary && (
        <div
          style={{
            padding: 16,
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: 8,
          }}
        >
          <h5
            style={{
              margin: "0 0 8px 0",
              fontSize: 14,
              fontWeight: 600,
            }}
          >
            Resumen General
          </h5>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>
            {data.summary}
          </p>
        </div>
      )}
    </div>
  );
};

export default IndividualStudentAnalysis;
