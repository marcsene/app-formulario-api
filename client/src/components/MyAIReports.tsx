import { useEffect, useState } from "react";

interface AIFeedbackReport {
  _id: string;
  evaluationName?: string;
  unit?: string;
  sectionCode?: string;
  issueType: string;
  issueDescription: string;
  priority: string;
  status: string;
  createdAt: string;
  courseId?: {
    title: string;
    code: string;
  };
}

const issueTypeLabels: Record<string, string> = {
  incorrect_score: "Nota incorrecta",
  incorrect_criteria_assessment: "Evaluación de criterio incorrecta",
  missing_context: "Falta contexto importante",
  wrong_interpretation: "Interpretación errónea",
  hallucination: "Alucinación",
  other: "Otro",
};

const statusLabels: Record<string, { label: string; color: string }> = {
  pending: { label: "Pendiente", color: "#f59e0b" },
  under_review: { label: "En revisión", color: "#3b82f6" },
  resolved: { label: "Resuelto", color: "#10b981" },
  dismissed: { label: "Desestimado", color: "#6b7280" },
};

const priorityColors: Record<string, string> = {
  low: "#10b981",
  medium: "#f59e0b",
  high: "#ef4444",
  critical: "#dc2626",
};

export default function MyAIReports() {
  const [reports, setReports] = useState<AIFeedbackReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [stats, setStats] = useState<any>(null);

  useEffect(() => {
    loadReports();
    loadStats();
  }, [statusFilter]);

  const loadReports = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem("token");
      const url =
        statusFilter === "all"
          ? "http://localhost:4000/api/ai-feedback-reports/my-reports"
          : `http://localhost:4000/api/ai-feedback-reports/my-reports?status=${statusFilter}`;

      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) {
        throw new Error("Error al cargar reportes");
      }

      const data = await response.json();
      setReports(data.reports || []);
    } catch (err: any) {
      console.error("Error loading reports:", err);
      setError(err.message || "Error al cargar reportes");
    } finally {
      setLoading(false);
    }
  };

  const loadStats = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(
        "http://localhost:4000/api/ai-feedback-reports/stats/summary",
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (response.ok) {
        const data = await response.json();
        setStats(data);
      }
    } catch (err) {
      console.error("Error loading stats:", err);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: "center" }}>
        <p>Cargando reportes...</p>
      </div>
    );
  }

  return (
    <div style={{ padding: "20px" }}>
      <div style={{ marginBottom: 32 }}>
        <h2 style={{ fontSize: 24, fontWeight: 700, margin: "0 0 8px 0" }}>
          Mis Reportes de Errores de IA
        </h2>
        <p style={{ color: "var(--text-light)", fontSize: 14, margin: 0 }}>
          Revisa el estado de tus reportes sobre análisis incorrectos
        </p>
      </div>

      {/* Stats Summary */}
      {stats && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: 16,
            marginBottom: 24,
          }}
        >
          <div
            style={{
              background: "var(--card-bg)",
              padding: 20,
              borderRadius: 8,
              border: "1px solid var(--border)",
            }}
          >
            <div
              style={{
                fontSize: 12,
                color: "var(--text-light)",
                marginBottom: 4,
              }}
            >
              Total de reportes
            </div>
            <div
              style={{
                fontSize: 32,
                fontWeight: 700,
                color: "var(--text-dark)",
              }}
            >
              {stats.totalReports}
            </div>
          </div>
          <div
            style={{
              background: "var(--card-bg)",
              padding: 20,
              borderRadius: 8,
              border: "1px solid var(--border)",
            }}
          >
            <div
              style={{
                fontSize: 12,
                color: "var(--text-light)",
                marginBottom: 4,
              }}
            >
              Pendientes
            </div>
            <div style={{ fontSize: 32, fontWeight: 700, color: "#f59e0b" }}>
              {stats.pendingReports}
            </div>
          </div>
          <div
            style={{
              background: "var(--card-bg)",
              padding: 20,
              borderRadius: 8,
              border: "1px solid var(--border)",
            }}
          >
            <div
              style={{
                fontSize: 12,
                color: "var(--text-light)",
                marginBottom: 4,
              }}
            >
              Resueltos
            </div>
            <div style={{ fontSize: 32, fontWeight: 700, color: "#10b981" }}>
              {stats.resolvedReports}
            </div>
          </div>
          <div
            style={{
              background: "var(--card-bg)",
              padding: 20,
              borderRadius: 8,
              border: "1px solid var(--border)",
            }}
          >
            <div
              style={{
                fontSize: 12,
                color: "var(--text-light)",
                marginBottom: 4,
              }}
            >
              En revisión
            </div>
            <div style={{ fontSize: 32, fontWeight: 700, color: "#3b82f6" }}>
              {stats.underReview}
            </div>
          </div>
        </div>
      )}

      {/* Filter */}
      <div style={{ marginBottom: 20 }}>
        <label
          style={{
            display: "block",
            marginBottom: 8,
            fontWeight: 500,
            fontSize: 14,
          }}
        >
          Filtrar por estado:
        </label>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{
            padding: "8px 12px",
            border: "1px solid var(--border)",
            borderRadius: 8,
            fontSize: 14,
            background: "var(--input-bg)",
            color: "var(--text-dark)",
          }}
        >
          <option value="all">Todos</option>
          <option value="pending">Pendientes</option>
          <option value="under_review">En revisión</option>
          <option value="resolved">Resueltos</option>
          <option value="dismissed">Desestimados</option>
        </select>
      </div>

      {error && (
        <div
          style={{
            padding: 16,
            background: "var(--error-bg)",
            color: "var(--error-text)",
            borderRadius: 8,
            marginBottom: 20,
          }}
        >
          {error}
        </div>
      )}

      {/* Reports List */}
      {reports.length === 0 ? (
        <div
          style={{
            padding: 60,
            textAlign: "center",
            color: "var(--text-light)",
            background: "var(--surface)",
            borderRadius: 8,
          }}
        >
          <p style={{ fontSize: 16, marginBottom: 8 }}>
            No hay reportes{" "}
            {statusFilter !== "all" ? `con estado "${statusFilter}"` : ""}
          </p>
          <p style={{ fontSize: 14 }}>
            Los reportes que envíes aparecerán aquí
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {reports.map((report) => {
            const statusInfo = statusLabels[report.status] || {
              label: report.status,
              color: "#6b7280",
            };
            const priorityColor = priorityColors[report.priority] || "#6b7280";

            return (
              <div
                key={report._id}
                style={{
                  background: "var(--card-bg)",
                  padding: 20,
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    marginBottom: 12,
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 8,
                      }}
                    >
                      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
                        {report.evaluationName || "Evaluación sin nombre"}
                      </h3>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: 4,
                          fontSize: 11,
                          fontWeight: 600,
                          background: `${statusInfo.color}20`,
                          color: statusInfo.color,
                        }}
                      >
                        {statusInfo.label}
                      </span>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: 4,
                          fontSize: 11,
                          fontWeight: 600,
                          background: `${priorityColor}20`,
                          color: priorityColor,
                        }}
                      >
                        {report.priority.toUpperCase()}
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: 13,
                        color: "var(--text-light)",
                        marginBottom: 4,
                      }}
                    >
                      {report.courseId && (
                        <>
                          <strong>{report.courseId.title}</strong>
                          {report.courseId.code && ` (${report.courseId.code})`}
                        </>
                      )}
                      {report.unit && ` • Unidad: ${report.unit}`}
                      {report.sectionCode &&
                        ` • Sección: ${report.sectionCode}`}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: "var(--text-light)",
                        padding: "6px 10px",
                        background: "var(--surface)",
                        borderRadius: 4,
                        marginBottom: 8,
                        display: "inline-block",
                      }}
                    >
                      <strong>Tipo:</strong>{" "}
                      {issueTypeLabels[report.issueType] || report.issueType}
                    </div>
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: "var(--text-light)",
                      textAlign: "right",
                    }}
                  >
                    {new Date(report.createdAt).toLocaleDateString("es-ES", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </div>
                </div>
                <div
                  style={{
                    fontSize: 14,
                    color: "var(--text-dark)",
                    lineHeight: 1.6,
                    whiteSpace: "pre-wrap",
                  }}
                >
                  {report.issueDescription}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
