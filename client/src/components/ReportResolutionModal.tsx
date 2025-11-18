import { useEffect, useState } from "react";

export type ReportResolutionModalProps = {
  isOpen: boolean;
  reportId?: string;
  onClose: () => void;
  onResolved: () => void;
};

type ReportDetails = {
  _id: string;
  issueType?: string;
  issueDescription?: string;
  status?: string;
  priority?: string;
  adminNotes?: string;
  resolution?: string;
  reportedBy?: { nombre?: string; apellido?: string; correo?: string };
  evaluationName?: string;
  unit?: string;
  affectedCriteria?: string[];
  expectedResult?: string;
  createdAt?: string;
};

export default function ReportResolutionModal({
  isOpen,
  reportId,
  onClose,
  onResolved,
}: ReportResolutionModalProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ReportDetails | null>(null);
  const [form, setForm] = useState<{
    status?: string;
    priority?: string;
    adminNotes?: string;
    resolution?: string;
  }>({});
  const [aiSummary, setAiSummary] = useState<{
    model?: string;
    finalScore?: number;
    scorePercent?: number;
    summary?: string;
    strengths?: string[];
    weaknesses?: string[];
    items?: any[];
    rawText?: string;
    parsed?: any;
  } | null>(null);

  useEffect(() => {
    if (isOpen && reportId) {
      loadReport(reportId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, reportId]);

  async function loadReport(id: string) {
    setLoading(true);
    setError(null);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`/api/ai-feedback-reports/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("No se pudo obtener el reporte");
      const data = await res.json();
      setReport(data);
      setForm({
        status: data.status,
        priority: data.priority,
        adminNotes: data.adminNotes || "",
        resolution: data.resolution || "",
      });

      // Build AI result quick summary from originalAIResult if present
      try {
        const original = (data as any)?.originalAIResult;
        if (original) {
          const parsed = original?.parsed ?? null;
          let rawText: string | undefined;
          // try common shapes to find text
          if (original?.raw?.rawText) rawText = String(original.raw.rawText);
          if (!rawText && typeof original?.body === "string")
            rawText = original.body;
          if (!rawText && original?.body?.candidates) {
            const cands = original.body.candidates;
            if (Array.isArray(cands) && cands[0]?.content) {
              const c = cands[0].content;
              if (typeof c === "string") rawText = c;
              else if (Array.isArray(c.parts))
                rawText = c.parts.map((p: any) => p?.text || "").join("\n");
              else if (typeof c === "object") rawText = JSON.stringify(c);
            }
          }
          const summary = {
            model: original?.model || (data as any)?.aiModelUsed,
            finalScore: parsed?.finalScore,
            scorePercent: parsed?.scorePercent,
            summary: parsed?.summary,
            strengths: Array.isArray(parsed?.strengths) ? parsed.strengths : [],
            weaknesses: Array.isArray(parsed?.weaknesses)
              ? parsed.weaknesses
              : [],
            items: Array.isArray(parsed?.items) ? parsed.items : [],
            rawText,
            parsed,
          };
          setAiSummary(summary);
        } else {
          setAiSummary(null);
        }
      } catch (e) {
        setAiSummary(null);
      }
    } catch (e: any) {
      setError(e.message || "Error desconocido");
    } finally {
      setLoading(false);
    }
  }

  async function save() {
    if (!reportId) return;
    setSaving(true);
    setError(null);
    try {
      const token = localStorage.getItem("token");
      const body: any = {};
      if (form.status && form.status !== report?.status)
        body.status = form.status;
      if (form.priority && form.priority !== report?.priority)
        body.priority = form.priority;
      body.adminNotes = form.adminNotes || "";
      body.resolution = form.resolution || "";
      const res = await fetch(`/api/ai-feedback-reports/${reportId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error("No se pudo guardar cambios");
      onResolved();
      onClose();
    } catch (e: any) {
      setError(e.message || "Error desconocido");
    } finally {
      setSaving(false);
    }
  }

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10000,
        padding: 20,
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: "var(--card-bg)",
          borderRadius: 12,
          maxWidth: 860,
          width: "100%",
          maxHeight: "90vh",
          overflow: "auto",
          padding: 24,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <h3 style={{ margin: 0 }}>Resolver Reporte</h3>
          <button
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              fontSize: 24,
              cursor: "pointer",
            }}
          >
            ×
          </button>
        </div>
        {loading ? (
          <p>Cargando reporte...</p>
        ) : error ? (
          <div style={{ color: "var(--danger)", marginBottom: 12 }}>
            {error}
          </div>
        ) : report ? (
          <div>
            <div
              style={{
                marginBottom: 12,
                fontSize: 14,
                color: "var(--text-light)",
              }}
            >
              <strong>Tipo:</strong> {report.issueType} |{" "}
              <strong>Estado actual:</strong> {report.status} |{" "}
              <strong>Prioridad:</strong> {report.priority}
            </div>
            {aiSummary && (
              <div
                style={{
                  border: "1px solid var(--surface)",
                  borderRadius: 8,
                  padding: 12,
                  marginBottom: 12,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div style={{ fontWeight: 600 }}>
                    Análisis IA (original enviado al docente)
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-light)" }}>
                    Modelo: {aiSummary.model || "-"}
                  </div>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))",
                    gap: 8,
                    marginTop: 8,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 12, color: "var(--text-light)" }}>
                      Puntaje final
                    </div>
                    <div style={{ fontWeight: 600 }}>
                      {aiSummary.finalScore ?? "-"}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 12, color: "var(--text-light)" }}>
                      % Puntaje
                    </div>
                    <div style={{ fontWeight: 600 }}>
                      {aiSummary.scorePercent ?? "-"}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 12, color: "var(--text-light)" }}>
                      # Criterios
                    </div>
                    <div style={{ fontWeight: 600 }}>
                      {Array.isArray(aiSummary.items)
                        ? aiSummary.items.length
                        : 0}
                    </div>
                  </div>
                </div>
                {aiSummary.summary && (
                  <div style={{ marginTop: 8 }}>
                    <div style={{ fontSize: 12, color: "var(--text-light)" }}>
                      Resumen
                    </div>
                    <div style={{ whiteSpace: "pre-wrap" }}>
                      {aiSummary.summary}
                    </div>
                  </div>
                )}
                {(aiSummary.strengths?.length || 0) +
                  (aiSummary.weaknesses?.length || 0) >
                  0 && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: 8,
                      marginTop: 8,
                    }}
                  >
                    {aiSummary.strengths && aiSummary.strengths.length > 0 && (
                      <div>
                        <div
                          style={{ fontSize: 12, color: "var(--text-light)" }}
                        >
                          Fortalezas
                        </div>
                        <ul style={{ marginTop: 6 }}>
                          {aiSummary.strengths.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {aiSummary.weaknesses &&
                      aiSummary.weaknesses.length > 0 && (
                        <div>
                          <div
                            style={{ fontSize: 12, color: "var(--text-light)" }}
                          >
                            Debilidades
                          </div>
                          <ul style={{ marginTop: 6 }}>
                            {aiSummary.weaknesses.map((w, i) => (
                              <li key={i}>{w}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                  </div>
                )}
                {aiSummary.items && aiSummary.items.length > 0 && (
                  <details style={{ marginTop: 8 }}>
                    <summary style={{ cursor: "pointer" }}>
                      Ver criterios (primeros 10)
                    </summary>
                    <table
                      style={{
                        width: "100%",
                        borderCollapse: "collapse",
                        marginTop: 8,
                      }}
                    >
                      <thead>
                        <tr>
                          <th style={{ textAlign: "left" }}>Criterio</th>
                          <th style={{ textAlign: "left" }}>Eval. (0-100)</th>
                          <th style={{ textAlign: "left" }}>Docente (0-100)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {aiSummary.items
                          .slice(0, 10)
                          .map((it: any, idx: number) => (
                            <tr
                              key={idx}
                              style={{ borderTop: "1px solid var(--surface)" }}
                            >
                              <td>{it?.criterion || "-"}</td>
                              <td>
                                {typeof it?.evaluationAssessment === "number"
                                  ? it.evaluationAssessment
                                  : "-"}
                              </td>
                              <td>
                                {typeof it?.teacherScore === "number"
                                  ? it.teacherScore
                                  : "-"}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </details>
                )}
                <details style={{ marginTop: 8 }}>
                  <summary style={{ cursor: "pointer" }}>
                    Ver JSON original
                  </summary>
                  <pre style={{ whiteSpace: "pre-wrap" }}>
                    {aiSummary.parsed
                      ? JSON.stringify(aiSummary.parsed, null, 2)
                      : aiSummary.rawText || "(sin datos)"}
                  </pre>
                </details>
              </div>
            )}
            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 12 }}>Descripción del problema</label>
              <div
                style={{
                  whiteSpace: "pre-wrap",
                  background: "var(--panel-bg)",
                  padding: 10,
                  borderRadius: 8,
                }}
              >
                {report.issueDescription}
              </div>
            </div>
            {report.affectedCriteria && report.affectedCriteria.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 12 }}>Criterios afectados</label>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {report.affectedCriteria.map((c) => (
                    <span
                      key={c}
                      style={{
                        background: "var(--panel-bg)",
                        padding: "4px 8px",
                        borderRadius: 6,
                        fontSize: 12,
                      }}
                    >
                      {c}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {report.expectedResult && (
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 12 }}>
                  Resultado esperado por el docente
                </label>
                <div
                  style={{
                    whiteSpace: "pre-wrap",
                    background: "var(--panel-bg)",
                    padding: 10,
                    borderRadius: 8,
                  }}
                >
                  {report.expectedResult}
                </div>
              </div>
            )}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))",
                gap: 12,
                marginBottom: 12,
              }}
            >
              <div>
                <label style={{ fontSize: 12 }}>Nuevo estado</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                >
                  <option value="pending">pending</option>
                  <option value="under_review">under_review</option>
                  <option value="resolved">resolved</option>
                  <option value="dismissed">dismissed</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: 12 }}>Prioridad</label>
                <select
                  value={form.priority}
                  onChange={(e) =>
                    setForm({ ...form, priority: e.target.value })
                  }
                >
                  <option value="low">low</option>
                  <option value="medium">medium</option>
                  <option value="high">high</option>
                  <option value="critical">critical</option>
                </select>
              </div>
            </div>
            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 12 }}>Notas internas del Admin</label>
              <textarea
                value={form.adminNotes || ""}
                onChange={(e) =>
                  setForm({ ...form, adminNotes: e.target.value })
                }
                rows={3}
                style={{
                  width: "100%",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  padding: 8,
                }}
                placeholder="Observaciones internas, hallazgos, pasos de verificación..."
              />
            </div>
            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 12 }}>
                Mensaje de resolución para el Docente
              </label>
              <textarea
                value={form.resolution || ""}
                onChange={(e) =>
                  setForm({ ...form, resolution: e.target.value })
                }
                rows={4}
                style={{
                  width: "100%",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  padding: 8,
                }}
                placeholder="Explica la solución aplicada, ajustes al puntaje, correcciones o próximos pasos."
              />
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="primary" disabled={saving} onClick={save}>
                {saving ? "Guardando..." : "Guardar"}
              </button>
              <button className="ghost" disabled={saving} onClick={onClose}>
                Cancelar
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
