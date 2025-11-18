import { useState } from "react";

export type AIQueryParams = {
  prompt: string;
  model?: string;
  temperature?: number;
  topK?: number;
  topP?: number;
  maxOutputTokens?: number;
  candidateCount?: number;
  runForensics?: boolean;
};

export type AIQueryModalProps = {
  isOpen: boolean;
  title?: string;
  description?: string;
  defaultPrompt?: string;
  onClose: () => void;
  onSubmit: (params: AIQueryParams) => Promise<void> | void;
  submittingText?: string;
  submitLabel?: string;
};

export default function AIQueryModal({
  isOpen,
  title = "Consulta a la IA",
  description = "Ingresa un prompt para evaluar el modelo.",
  defaultPrompt = "¿Qué opinas de esta propuesta? Resume en 2 frases; lista fortalezas, debilidades y sugerencias específicas de mejora (bullets).",
  onClose,
  onSubmit,
  submittingText = "Analizando...",
  submitLabel = "Analizar",
}: AIQueryModalProps) {
  const [prompt, setPrompt] = useState<string>(defaultPrompt);
  const [model, setModel] = useState<string>("gemini-2.5-pro");
  const [temperature, setTemperature] = useState<number>(0);
  const [topK, setTopK] = useState<number>(1);
  const [topP, setTopP] = useState<number>(0.5);
  const [maxOutputTokens, setMaxOutputTokens] = useState<number>(2048);
  const [candidateCount, setCandidateCount] = useState<number>(1);
  const [runForensics, setRunForensics] = useState<boolean>(false);
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>("");

  if (!isOpen) return null;

  async function handleSubmit() {
    try {
      setSubmitting(true);
      setError("");
      await onSubmit({
        prompt: prompt || "",
        model,
        temperature,
        topK,
        topP,
        maxOutputTokens,
        candidateCount,
        runForensics,
      });
      onClose();
    } catch (e: any) {
      setError(e?.message || "Error al consultar la IA");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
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
          maxWidth: 720,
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
          <h3 style={{ margin: 0 }}>{title}</h3>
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
        {description && (
          <div
            style={{
              marginBottom: 12,
              color: "var(--text-light)",
              fontSize: 14,
            }}
          >
            {description}
          </div>
        )}
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          style={{
            width: "100%",
            minHeight: 140,
            padding: 10,
            border: "1px solid var(--border)",
            borderRadius: 8,
          }}
          placeholder="Escribe aquí tu prompt para la IA"
        />
        {/* Presets */}
        <div
          style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}
        >
          <button
            className="ghost"
            onClick={() => {
              setModel("gemini-2.5-flash");
              setTemperature(0.2);
              setTopK(1);
              setTopP(0.5);
              setMaxOutputTokens(1024);
              setCandidateCount(1);
            }}
            title="Respuestas rápidas, baratas y consistentes"
          >
            Rápido
          </button>
          <button
            className="ghost"
            onClick={() => {
              setModel("gemini-2.5-pro");
              setTemperature(0);
              setTopK(1);
              setTopP(0.2);
              setMaxOutputTokens(2048);
              setCandidateCount(1);
            }}
            title="Salida estable, ideal para evaluación determinista"
          >
            Estricto
          </button>
          <button
            className="ghost"
            onClick={() => {
              setModel("gemini-2.5-pro");
              setTemperature(0.7);
              setTopK(32);
              setTopP(0.95);
              setMaxOutputTokens(4096);
              setCandidateCount(1);
            }}
            title="Más creatividad para explorar alternativas"
          >
            Exploratorio
          </button>
          <button
            className="ghost"
            onClick={() => {
              setModel("gemini-2.5-pro");
              setTemperature(0.2);
              setTopK(40);
              setTopP(0.9);
              setMaxOutputTokens(8192);
              setCandidateCount(2);
            }}
            title="Mayor contexto y candidatos para precisión"
          >
            Máxima precisión
          </button>
          <span style={{ flex: 1 }} />
          <button
            className="ghost"
            onClick={() => {
              setModel("gemini-2.5-pro");
              setTemperature(0);
              setTopK(1);
              setTopP(0.5);
              setMaxOutputTokens(2048);
              setCandidateCount(1);
            }}
            title="Restaurar valores por defecto"
          >
            Restablecer
          </button>
        </div>
        {/* Advanced parameters */}
        <div style={{ marginTop: 12 }}>
          <button className="ghost" onClick={() => setShowAdvanced((s) => !s)}>
            {showAdvanced
              ? "Ocultar parámetros avanzados"
              : "Mostrar parámetros avanzados"}
          </button>
          {showAdvanced && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))",
                gap: 8,
                marginTop: 12,
              }}
            >
              <div>
                <label style={{ fontSize: 12 }}>Modelo</label>
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  style={{ width: "100%" }}
                >
                  <option value="gemini-2.5-pro">gemini-2.5-pro</option>
                  <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                  <option value="gemini-1.5-pro">gemini-1.5-pro</option>
                  <option value="gemini-1.5-flash">gemini-1.5-flash</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: 12 }}>Temperature</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={2}
                  value={temperature}
                  onChange={(e) => setTemperature(Number(e.target.value))}
                />
              </div>
              <div>
                <label style={{ fontSize: 12 }}>topK</label>
                <input
                  type="number"
                  min={0}
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value))}
                />
              </div>
              <div>
                <label style={{ fontSize: 12 }}>topP</label>
                <input
                  type="number"
                  step="0.05"
                  min={0}
                  max={1}
                  value={topP}
                  onChange={(e) => setTopP(Number(e.target.value))}
                />
              </div>
              <div>
                <label style={{ fontSize: 12 }}>maxOutputTokens</label>
                <input
                  type="number"
                  min={16}
                  value={maxOutputTokens}
                  onChange={(e) => setMaxOutputTokens(Number(e.target.value))}
                />
              </div>
              <div>
                <label style={{ fontSize: 12 }}>candidateCount</label>
                <input
                  type="number"
                  min={1}
                  max={4}
                  value={candidateCount}
                  onChange={(e) => setCandidateCount(Number(e.target.value))}
                />
              </div>
            </div>
          )}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            marginTop: 8,
          }}
        >
          <input
            id="runForensics"
            type="checkbox"
            checked={runForensics}
            onChange={(e) => setRunForensics(e.target.checked)}
          />
          <label htmlFor="runForensics" style={{ fontSize: 12 }}>
            Ejecutar forensics adicional
          </label>
        </div>
        {error && (
          <div style={{ color: "var(--danger)", marginTop: 8 }}>{error}</div>
        )}
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button
            className="primary"
            onClick={handleSubmit}
            disabled={submitting || !prompt?.trim()}
          >
            {submitting ? submittingText : submitLabel}
          </button>
          <button className="ghost" onClick={onClose} disabled={submitting}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}
