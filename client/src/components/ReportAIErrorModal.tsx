import { useState } from "react";

interface ReportAIErrorModalProps {
  isOpen: boolean;
  onClose: () => void;
  material: any;
  courseId: string;
  onReportSubmitted?: () => void;
}

export default function ReportAIErrorModal({
  isOpen,
  onClose,
  material,
  courseId,
  onReportSubmitted,
}: ReportAIErrorModalProps) {
  const [issueType, setIssueType] = useState<string>("incorrect_score");
  const [issueDescription, setIssueDescription] = useState<string>("");
  const [affectedCriteria, setAffectedCriteria] = useState<string[]>([]);
  const [expectedResult, setExpectedResult] = useState<string>("");
  const [priority, setPriority] = useState<string>("medium");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>("");

  if (!isOpen) return null;

  const issueTypes = [
    { value: "incorrect_score", label: "Nota incorrecta" },
    {
      value: "incorrect_criteria_assessment",
      label: "Evaluación de criterio incorrecta",
    },
    { value: "missing_context", label: "Falta contexto importante" },
    {
      value: "wrong_interpretation",
      label: "Interpretación errónea del contenido",
    },
    { value: "hallucination", label: "Alucinación (inventa información)" },
    { value: "other", label: "Otro" },
  ];

  const priorities = [
    { value: "low", label: "Baja", color: "#10b981" },
    { value: "medium", label: "Media", color: "#f59e0b" },
    { value: "high", label: "Alta", color: "#ef4444" },
    { value: "critical", label: "Crítica", color: "#dc2626" },
  ];

  const availableCriteria =
    material?.aiResult?.parsed?.items?.map(
      (item: any, idx: number) => item.criterion || `Criterio ${idx + 1}`
    ) || [];

  const toggleCriterion = (criterion: string) => {
    if (affectedCriteria.includes(criterion)) {
      setAffectedCriteria(affectedCriteria.filter((c) => c !== criterion));
    } else {
      setAffectedCriteria([...affectedCriteria, criterion]);
    }
  };

  const handleSubmit = async () => {
    if (!issueDescription.trim()) {
      setError("Debes describir el problema");
      return;
    }

    // Validate required fields before submitting
    if (!material?.aiResult) {
      setError(
        "No se encontró el resultado de IA original. No se puede crear el reporte."
      );
      return;
    }

    if (!courseId) {
      setError("No se encontró el ID del curso. No se puede crear el reporte.");
      return;
    }

    console.log("[ReportAIErrorModal] Material object:", material);

    setSubmitting(true);
    setError("");

    try {
      const token = localStorage.getItem("token");

      // Generate a unique identifier for the material if it doesn't have one
      // Use a combination of evaluation name, student name, and timestamp
      const materialIdentifier =
        material._id ||
        material.id ||
        `${material.studentName || "unknown"}_${
          material.evaluation || "eval"
        }_${material.createdAt || Date.now()}`;

      const payload = {
        materialId: materialIdentifier,
        courseId,
        evaluationName:
          material.evaluation || material.evaluationName || "Sin nombre",
        unit: material.unit || "N/A",
        sectionCode: material.sectionCode || "N/A",
        originalAIResult: material.aiResult,
        teacherOverride: material.teacherOverride || null,
        issueType,
        issueDescription: issueDescription.trim(),
        affectedCriteria,
        expectedResult: expectedResult.trim() || undefined,
        priority,
      };

      console.log("[ReportAIErrorModal] Sending payload:", payload);

      const response = await fetch(
        "http://localhost:4000/api/ai-feedback-reports",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        }
      );

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message || "Error al enviar reporte");
      }

      // Success
      alert(
        "✅ Reporte enviado exitosamente. Gracias por ayudar a mejorar el sistema."
      );

      if (onReportSubmitted) {
        onReportSubmitted();
      }

      // Reset form
      setIssueDescription("");
      setAffectedCriteria([]);
      setExpectedResult("");
      setIssueType("incorrect_score");
      setPriority("medium");

      onClose();
    } catch (err: any) {
      console.error("Error submitting report:", err);
      setError(err.message || "Error al enviar el reporte");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: "rgba(0, 0, 0, 0.6)",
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
          maxWidth: 700,
          width: "100%",
          maxHeight: "90vh",
          overflow: "auto",
          padding: 32,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            marginBottom: 24,
          }}
        >
          <div>
            <h2
              style={{
                margin: 0,
                fontSize: 24,
                fontWeight: 700,
                color: "var(--text-dark)",
              }}
            >
              Reportar Error de IA
            </h2>
            <p
              style={{
                margin: "8px 0 0 0",
                fontSize: 14,
                color: "var(--text-light)",
              }}
            >
              Ayúdanos a mejorar el sistema reportando análisis incorrectos
            </p>
          </div>
          <button
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              fontSize: 28,
              cursor: "pointer",
              color: "var(--text-light)",
              padding: 0,
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>

        {/* Evaluation info */}
        <div
          style={{
            background: "var(--surface)",
            padding: 16,
            borderRadius: 8,
            marginBottom: 24,
            fontSize: 14,
          }}
        >
          <div>
            <strong>Evaluación:</strong>{" "}
            {material?.evaluation || material?.evaluationName || "Sin nombre"}
          </div>
          <div>
            <strong>Unidad:</strong> {material?.unit || "N/A"}
          </div>
          {material?.sectionCode && (
            <div>
              <strong>Sección:</strong> {material.sectionCode}
            </div>
          )}
        </div>

        {/* Issue Type */}
        <div style={{ marginBottom: 20 }}>
          <label
            style={{
              display: "block",
              marginBottom: 8,
              fontWeight: 600,
              fontSize: 14,
            }}
          >
            Tipo de problema *
          </label>
          <select
            value={issueType}
            onChange={(e) => setIssueType(e.target.value)}
            style={{
              width: "100%",
              padding: "10px 12px",
              border: "1px solid var(--border)",
              borderRadius: 8,
              fontSize: 14,
              background: "var(--input-bg)",
              color: "var(--text-dark)",
            }}
          >
            {issueTypes.map((type) => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
        </div>

        {/* Priority */}
        <div style={{ marginBottom: 20 }}>
          <label
            style={{
              display: "block",
              marginBottom: 8,
              fontWeight: 600,
              fontSize: 14,
            }}
          >
            Prioridad
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            {priorities.map((p) => (
              <button
                key={p.value}
                onClick={() => setPriority(p.value)}
                style={{
                  flex: 1,
                  padding: "10px",
                  border:
                    priority === p.value
                      ? `2px solid ${p.color}`
                      : "1px solid var(--border)",
                  borderRadius: 8,
                  background:
                    priority === p.value ? `${p.color}15` : "var(--card-bg)",
                  color: priority === p.value ? p.color : "var(--text-dark)",
                  fontWeight: priority === p.value ? 600 : 400,
                  cursor: "pointer",
                  fontSize: 13,
                  transition: "all 0.2s",
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Affected Criteria */}
        {availableCriteria.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <label
              style={{
                display: "block",
                marginBottom: 8,
                fontWeight: 600,
                fontSize: 14,
              }}
            >
              Criterios afectados (opcional)
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {availableCriteria.map((criterion: string) => (
                <button
                  key={criterion}
                  onClick={() => toggleCriterion(criterion)}
                  style={{
                    padding: "6px 12px",
                    border: affectedCriteria.includes(criterion)
                      ? "2px solid var(--accent)"
                      : "1px solid var(--border)",
                    borderRadius: 6,
                    background: affectedCriteria.includes(criterion)
                      ? "var(--accent)15"
                      : "var(--card-bg)",
                    color: affectedCriteria.includes(criterion)
                      ? "var(--accent)"
                      : "var(--text-dark)",
                    fontSize: 13,
                    cursor: "pointer",
                    transition: "all 0.2s",
                  }}
                >
                  {criterion}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Issue Description */}
        <div style={{ marginBottom: 20 }}>
          <label
            style={{
              display: "block",
              marginBottom: 8,
              fontWeight: 600,
              fontSize: 14,
            }}
          >
            Descripción del problema *
          </label>
          <textarea
            value={issueDescription}
            onChange={(e) => setIssueDescription(e.target.value)}
            placeholder="Describe detalladamente qué está mal en el análisis de la IA..."
            style={{
              width: "100%",
              minHeight: 120,
              padding: "10px 12px",
              border: "1px solid var(--border)",
              borderRadius: 8,
              fontSize: 14,
              background: "var(--input-bg)",
              color: "var(--text-dark)",
              fontFamily: "inherit",
              resize: "vertical",
            }}
            maxLength={2000}
          />
          <div
            style={{
              textAlign: "right",
              fontSize: 12,
              color: "var(--text-light)",
              marginTop: 4,
            }}
          >
            {issueDescription.length}/2000
          </div>
        </div>

        {/* Expected Result */}
        <div style={{ marginBottom: 24 }}>
          <label
            style={{
              display: "block",
              marginBottom: 8,
              fontWeight: 600,
              fontSize: 14,
            }}
          >
            Resultado esperado (opcional)
          </label>
          <textarea
            value={expectedResult}
            onChange={(e) => setExpectedResult(e.target.value)}
            placeholder="¿Qué debería haber detectado o evaluado la IA?"
            style={{
              width: "100%",
              minHeight: 80,
              padding: "10px 12px",
              border: "1px solid var(--border)",
              borderRadius: 8,
              fontSize: 14,
              background: "var(--input-bg)",
              color: "var(--text-dark)",
              fontFamily: "inherit",
              resize: "vertical",
            }}
          />
        </div>

        {/* Error message */}
        {error && (
          <div
            style={{
              padding: 12,
              background: "var(--error-bg)",
              color: "var(--error-text)",
              borderRadius: 8,
              marginBottom: 20,
              fontSize: 14,
            }}
          >
            {error}
          </div>
        )}

        {/* Actions */}
        <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
          <button
            onClick={onClose}
            disabled={submitting}
            style={{
              padding: "10px 24px",
              border: "1px solid var(--border)",
              borderRadius: 8,
              background: "var(--card-bg)",
              color: "var(--text-dark)",
              fontSize: 14,
              fontWeight: 500,
              cursor: submitting ? "not-allowed" : "pointer",
              opacity: submitting ? 0.5 : 1,
            }}
          >
            Cancelar
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting || !issueDescription.trim()}
            style={{
              padding: "10px 24px",
              border: "none",
              borderRadius: 8,
              background: "var(--accent)",
              color: "#1f1f1f",
              fontSize: 14,
              fontWeight: 600,
              cursor:
                submitting || !issueDescription.trim()
                  ? "not-allowed"
                  : "pointer",
              opacity: submitting || !issueDescription.trim() ? 0.5 : 1,
            }}
          >
            {submitting ? "Enviando..." : "Enviar Reporte"}
          </button>
        </div>
      </div>
    </div>
  );
}
