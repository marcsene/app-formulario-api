# Endpoints de Analíticas

Este documento describe los endpoints y lógica de agregación para las analíticas de evaluaciones y progreso del curso.

## Definiciones

- **Material**: Entrada en `course.materials[]` que representa archivos subidos (evaluación PDF/DOCX, rúbrica, etc.). Cada material corresponde a una entrega evaluada individual (estudiante o grupo) o a la base para analizar múltiples entregas.
- **Evaluación**: Conjunto de materiales agrupados por `unit` (p.ej. "Evaluacion 1", "Proyecto Final"). Si un material no tiene `unit` o es el único con esa unidad, se trata de forma individual.
- **evaluationName**: Campo legible para distinguir evaluaciones en UI (ej: "Diagnóstico Inicial", "Proyecto Final - Parte 1"). Puede actualizarse vía `PATCH /api/courses/:id/materials/:index/name`.
- **Nota final (finalScore)**: Se obtiene en este orden de precedencia:
  1. `teacherOverride.finalScore` (si existe)
  2. `aiResult.parsed.finalScore` (generado por análisis automatizado)
- **Criterios**: Provienen de `aiResult.parsed.items[]`. Para cada item se usa `evaluationAssessment` (0-100) para promedios y rangos.

## Helpers (server/analytics/helpers.js)

- `computeFinalScore(material)`: Devuelve la nota final con precedencia override > AI. Redondea a 1 decimal.
- `buildDistribution(scores)`: Construye buckets de rangos: `1.0-1.9`, ..., `6.0-6.9`, `7.0` con porcentaje.
- `aggregateCriteria(materials)`: Agrega métricas por criterio (averageAssessment, min, max, count) ordenadas de menor a mayor promedio.
- `groupMaterialsByUnit(materials)`: Agrupa materiales por `unit` (fallback índice si falta).

## Endpoint: GET /api/courses/:id/materials/:index/analytics

Devuelve estadísticas de una evaluación específica agrupando por la misma `unit` del material target.

Respuesta:

```
{
  evaluationId: <index numérico>,
  materialMeta: {
    unit: string|null,
    sectionCode: string|null,
    published: boolean,
    evaluationName: string|null
  },
  relatedCount: <cantidad de materiales en el grupo>,
  stats: {
    count: <n materiales con nota>,
    average: number|null,
    min: number|null,
    max: number|null,
    distribution: [ { range: "1.0-1.9", count, percent }, ... ]
  },
  criteria: [
    {
      criterion: string,
      averageAssessment: number,
      min: number,
      max: number,
      count: number
    }
  ],
  assumptions: {
    grouping: "unit" | "single_material",
    note: string
  }
}
```

Notas:

- Si no hay otros materiales con la misma `unit`, solo se usa el material indicado.
- `distribution` se basa en notas finales (1.0 a 7.0).
- `criteria` promedia `evaluationAssessment` (0-100) por criterio.

## Endpoint: GET /api/courses/:id/analytics/progress

Calcula progreso del curso agrupando materiales publicados por `unit` y produciendo promedio por evaluación.

Respuesta:

```
{
  courseId: string,
  evaluations: [
    {
      key: string,          // clave de agrupación (unit o idx:* )
      unit: string|null,
      index: number,        // índice de referencia (primer material del grupo)
      publishedAt: Date|null,
      averageScore: number, // promedio redondeado a 1 decimal
      studentCount: number, // cantidad de materiales con nota
      evaluationName: string|null
    }
  ],
  overallAverage: number|null,
  trend: [ { index: 0, score: <averageScore> }, ... ],
  assumptions: {
    grouping: "unit",
    note: string
  }
}
```

Notas:

- Solo se consideran materiales con `status === "published"`.
- `publishedAt` toma la fecha más antigua del grupo para mantener orden temporal.
- `trend` lista los promedios en el orden de `evaluations` (por fecha o índice).

## Endpoint: PATCH /api/courses/:id/materials/:index/name

Actualiza `evaluationName` para un material.

Body:

```
{ "evaluationName": "Proyecto Final - Parte 1" }
```

Respuesta:

```
{ ok: true, evaluationName: "Proyecto Final - Parte 1" }
```

Validaciones:

- Requiere autenticación y que el usuario sea docente del curso o administrador.
- `evaluationName` no puede ser vacío.

## Edge Cases & Consideraciones

- Material sin nota: Ignorado en conteos y distribución.
- Falta de `unit`: Se trata como grupo unitario (solo ese material).
- Criterio sin `evaluationAssessment`: Se descarta del agregado.
- Override parcial: Si el docente solo edita `finalScore`, se mantiene el resto de la información original del AI.
- Valores de nota AI fuera de rango (p.ej >7.0 por ruido): se recortan a máximo 7.0.

## Futuras Extensiones (sugerencias)

- Agregar endpoint para obtener lista consolidada de criterios y evolución por criterio a través de evaluaciones.
- Métricas de dispersión (desviación estándar) por evaluación.
- Filtro por `sectionCode` en endpoints de progreso.
- Inclusión de histogramas acumulativos o percentiles.

## Flujo de Datos

1. Docente sube materiales (evaluación + rúbrica) y opcionalmente `evaluationName`.
2. Se ejecutan pasos de parsing y análisis AI (contexto, rúbrica, análisis final).
3. Docente puede aprobar contexto/rúbrica y realizar override.
4. Al publicar (`status: published`), el material aparece en progreso si tiene nota.
5. Analíticas consumen `computeFinalScore` y agregan criterios para visualización en frontend.

## Precedencia de Campos

- Nota final: teacherOverride.finalScore > aiResult.parsed.finalScore.
- Nombre de evaluación: `evaluationName` si existe; fallback UI podría usar `unit` o índice.

---

Última actualización: 2025-11-10
