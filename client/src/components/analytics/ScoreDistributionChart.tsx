import React from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  LabelList,
  Cell,
} from "recharts";
import type { DistributionBucket } from "../../services/analyticsApi";

export interface ScoreDistributionChartProps {
  buckets: DistributionBucket[];
}

function parseStart(label: string): number {
  // "5.0-5.9" -> 5.0, "7.0" -> 7.0
  const m = label.match(/^[0-9]+\.[0-9]+/);
  return m ? parseFloat(m[0]) : 0;
}

function formatBuckets(buckets: DistributionBucket[]) {
  // Recharts expects numeric values; we also attach a color per bucket
  return (buckets || [])
    .filter((b) => (b?.count ?? 0) > 0) // ocultar buckets vacíos para una vista más clara
    .map((b) => {
      const start = parseStart(b.range);
      // Color semántico por tramo (aprobación ~4.0, sólido >6.0, perfecto 7.0)
      let fill = "#60A5FA"; // azul por defecto
      if (start < 4) fill = "#EF4444"; // rojo
      else if (start < 6) fill = "#F59E0B"; // ámbar
      else if (start >= 7) fill = "#10B981"; // verde
      else fill = "#3B82F6"; // azul fuerte
      return {
        label: b.range,
        count: b.count,
        percent: b.percent,
        fill,
      };
    });
}

export const ScoreDistributionChart: React.FC<ScoreDistributionChartProps> = ({
  buckets,
}) => {
  const data = formatBuckets(buckets || []);
  if (!data.length)
    return (
      <p style={{ color: "var(--text-light)" }}>Sin datos de distribución.</p>
    );
  return (
    <div style={{ width: "100%", height: 240 }}>
      <ResponsiveContainer>
        <BarChart
          data={data}
          margin={{ top: 10, right: 10, bottom: 20, left: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis
            dataKey="label"
            angle={-35}
            textAnchor="end"
            height={60}
            interval={0}
          />
          <YAxis
            allowDecimals={false}
            domain={[
              0,
              (max: number) => Math.max(4, Math.ceil((max || 0) * 1.15)),
            ]}
          />
          <Tooltip
            content={({ active, payload, label }) => {
              if (!active || !payload || !payload.length) return null;
              const p = payload[0].payload as any;
              return (
                <div
                  style={{
                    background: "var(--card-bg)",
                    border: "1px solid var(--border)",
                    padding: 8,
                    borderRadius: 6,
                    boxShadow: "var(--shadow-sm)",
                    color: "var(--text-dark)",
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>
                    Rango {label}
                  </div>
                  <div>
                    Conteo: <b>{p.count}</b>
                  </div>
                  <div>
                    Porcentaje: <b>{p.percent}%</b>
                  </div>
                </div>
              );
            }}
          />
          <Bar dataKey="count" name="Conteo" radius={[4, 4, 0, 0]}>
            {data.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={(entry as any).fill} />
            ))}
            <LabelList
              dataKey="count"
              position="top"
              style={{ fontSize: 12, fill: "var(--text-dark)" }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

export default ScoreDistributionChart;
