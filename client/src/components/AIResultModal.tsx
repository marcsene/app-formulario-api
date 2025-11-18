// React import not required with new JSX transform

export type AIResultData = {
  ok?: boolean;
  status?: number;
  model?: string;
  analyzedAt?: string | Date;
  promptUsed?: string;
  parsed?: any;
  rawText?: string;
};

export type AIResultModalProps = {
  isOpen: boolean;
  title?: string;
  onClose: () => void;
  result?: AIResultData | null;
};

export default function AIResultModal({
  isOpen,
  title = "Resultado del Análisis",
  onClose,
  result,
}: AIResultModalProps) {
  if (!isOpen) return null;
  const parsed = result?.parsed;
  const finalScore = parsed?.finalScore;
  const scorePercent = parsed?.scorePercent;
  const strengths: string[] = Array.isArray(parsed?.strengths)
    ? parsed.strengths
    : [];
  const weaknesses: string[] = Array.isArray(parsed?.weaknesses)
    ? parsed.weaknesses
    : [];
  const summary: string =
    typeof parsed?.summary === "string" ? parsed.summary : "";

  async function handleCopy() {
    try {
      const text = parsed
        ? JSON.stringify(parsed, null, 2)
        : result?.rawText || "";
      await navigator.clipboard.writeText(text);
      // optional toast replacement
      console.log("JSON copiado al portapapeles");
    } catch {}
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
          maxWidth: 900,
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

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px,1fr))",
            gap: 12,
          }}
        >
          <div
            style={{
              border: "1px solid var(--surface)",
              borderRadius: 8,
              padding: 12,
            }}
          >
            <div style={{ fontSize: 12, color: "var(--text-light)" }}>
              Modelo
            </div>
            <div style={{ fontWeight: 600 }}>{result?.model || "-"}</div>
          </div>
          <div
            style={{
              border: "1px solid var(--surface)",
              borderRadius: 8,
              padding: 12,
            }}
          >
            <div style={{ fontSize: 12, color: "var(--text-light)" }}>
              Estado
            </div>
            <div style={{ fontWeight: 600 }}>{result?.status ?? "-"}</div>
          </div>
          <div
            style={{
              border: "1px solid var(--surface)",
              borderRadius: 8,
              padding: 12,
            }}
          >
            <div style={{ fontSize: 12, color: "var(--text-light)" }}>
              Puntaje final
            </div>
            <div style={{ fontWeight: 600 }}>{finalScore ?? "-"}</div>
          </div>
          <div
            style={{
              border: "1px solid var(--surface)",
              borderRadius: 8,
              padding: 12,
            }}
          >
            <div style={{ fontSize: 12, color: "var(--text-light)" }}>
              % Puntaje
            </div>
            <div style={{ fontWeight: 600 }}>{scorePercent ?? "-"}</div>
          </div>
        </div>

        {summary && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, color: "var(--text-light)" }}>
              Resumen
            </div>
            <div style={{ whiteSpace: "pre-wrap" }}>{summary}</div>
          </div>
        )}

        {(strengths.length > 0 || weaknesses.length > 0) && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 12,
              marginTop: 12,
            }}
          >
            <div>
              <div style={{ fontSize: 12, color: "var(--text-light)" }}>
                Fortalezas
              </div>
              <ul style={{ marginTop: 6 }}>
                {strengths.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
            <div>
              <div style={{ fontSize: 12, color: "var(--text-light)" }}>
                Debilidades
              </div>
              <ul style={{ marginTop: 6 }}>
                {weaknesses.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <div style={{ marginTop: 16, display: "flex", gap: 8 }}>
          <button className="ghost" onClick={handleCopy}>
            Copiar JSON
          </button>
          <button className="ghost" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <div style={{ marginTop: 12 }}>
          <details>
            <summary style={{ cursor: "pointer" }}>Ver JSON completo</summary>
            <pre style={{ whiteSpace: "pre-wrap" }}>
              {parsed
                ? JSON.stringify(parsed, null, 2)
                : result?.rawText || "(sin JSON)"}
            </pre>
          </details>
        </div>
      </div>
    </div>
  );
}
