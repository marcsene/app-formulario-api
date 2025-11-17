import { useEffect, useState } from "react";

interface QueueStats {
  processed: number;
  failed: number;
  queued: number;
  processing: boolean;
  queuedItems: Array<{
    type: string;
    courseId: string;
    materialIndex: number;
    enqueuedAt: number;
    waitingSeconds: number;
  }>;
}

interface GeminiQueueStatusProps {
  autoRefresh?: boolean;
  refreshInterval?: number;
}

export default function GeminiQueueStatus({
  autoRefresh = true,
  refreshInterval = 5000,
}: GeminiQueueStatusProps) {
  const [stats, setStats] = useState<QueueStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);

  const fetchStats = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem("token");
      const res = await fetch("http://localhost:4000/api/gemini-queue/stats", {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        throw new Error("Error al obtener estadísticas de la cola");
      }

      const data = await res.json();
      setStats(data);
      setError(null);
    } catch (err: any) {
      setError(err.message || "Error desconocido");
      console.error("Error fetching queue stats:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (autoRefresh && visible) {
      fetchStats();
      const interval = setInterval(fetchStats, refreshInterval);
      return () => clearInterval(interval);
    }
  }, [autoRefresh, refreshInterval, visible]);

  // Solo mostrar si hay items en cola o si está procesando
  const shouldShow =
    stats &&
    (stats.queued > 0 || stats.processing || stats.queuedItems.length > 0);

  if (!visible && shouldShow) {
    setVisible(true);
  } else if (visible && !shouldShow && stats) {
    // Ocultar después de 3 segundos sin actividad
    setTimeout(() => {
      if (stats.queued === 0 && !stats.processing) {
        setVisible(false);
      }
    }, 3000);
  }

  if (!visible) {
    return null;
  }

  return (
    <div
      style={{
        position: "fixed",
        bottom: "20px",
        right: "20px",
        backgroundColor: "#fff",
        border: "2px solid #007bff",
        borderRadius: "8px",
        padding: "15px",
        boxShadow: "0 4px 6px rgba(0, 0, 0, 0.1)",
        maxWidth: "400px",
        zIndex: 9999,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "10px",
        }}
      >
        <h4 style={{ margin: 0, fontSize: "14px", fontWeight: "bold" }}>
          🔄 Cola de Análisis IA
        </h4>
        <button
          onClick={() => setVisible(false)}
          style={{
            background: "none",
            border: "none",
            fontSize: "18px",
            cursor: "pointer",
            padding: "0 5px",
          }}
        >
          ×
        </button>
      </div>

      {error && (
        <div
          style={{ color: "#dc3545", fontSize: "12px", marginBottom: "8px" }}
        >
          {error}
        </div>
      )}

      {stats && (
        <div style={{ fontSize: "13px" }}>
          <div style={{ marginBottom: "8px" }}>
            <div>
              <strong>Estado:</strong>{" "}
              {stats.processing ? (
                <span style={{ color: "#ffc107" }}>⏳ Procesando...</span>
              ) : stats.queued > 0 ? (
                <span style={{ color: "#007bff" }}>⏸️ En espera</span>
              ) : (
                <span style={{ color: "#28a745" }}>✅ Libre</span>
              )}
            </div>
            <div>
              <strong>En cola:</strong> {stats.queued}
            </div>
            <div style={{ color: "#6c757d", fontSize: "11px" }}>
              Procesados: {stats.processed} | Fallidos: {stats.failed}
            </div>
          </div>

          {stats.queuedItems && stats.queuedItems.length > 0 && (
            <div
              style={{
                marginTop: "10px",
                borderTop: "1px solid #dee2e6",
                paddingTop: "8px",
              }}
            >
              <div style={{ fontWeight: "bold", marginBottom: "5px" }}>
                Pendientes:
              </div>
              {stats.queuedItems.slice(0, 3).map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    fontSize: "11px",
                    padding: "4px",
                    backgroundColor: "#f8f9fa",
                    borderRadius: "4px",
                    marginBottom: "4px",
                  }}
                >
                  <div>
                    {item.type === "analyze"
                      ? "📊 Análisis"
                      : "📋 Parsear rúbrica"}
                  </div>
                  <div style={{ color: "#6c757d" }}>
                    Esperando: {item.waitingSeconds}s
                  </div>
                </div>
              ))}
              {stats.queuedItems.length > 3 && (
                <div
                  style={{
                    fontSize: "11px",
                    color: "#6c757d",
                    marginTop: "4px",
                  }}
                >
                  +{stats.queuedItems.length - 3} más...
                </div>
              )}
            </div>
          )}

          <div
            style={{
              marginTop: "10px",
              fontSize: "11px",
              color: "#6c757d",
              fontStyle: "italic",
            }}
          >
            Límite de Google: 2 análisis por minuto. Las solicitudes se procesan
            automáticamente.
          </div>
        </div>
      )}

      {loading && (
        <div
          style={{ textAlign: "center", marginTop: "10px", fontSize: "12px" }}
        >
          Actualizando...
        </div>
      )}
    </div>
  );
}
