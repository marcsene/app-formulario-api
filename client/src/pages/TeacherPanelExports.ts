// ===============================================
// EXPORTAR EVALUACIÓN A CSV
// ===============================================

export interface EvaluationRow {
  nombreCompleto: string;
  rut: string;
  nota: number | string;
  estado: string;
}

/**
 * Convierte una lista de filas de evaluación a CSV y lo descarga
 * @param rows Lista de estudiantes [{ nombreCompleto, rut, nota, estado }]
 * @param filename Nombre del archivo CSV
 */
export function exportEvaluationToCSV(
  rows: EvaluationRow[],
  filename: string = "evaluacion.csv"
) {
  if (!rows || rows.length === 0) {
    alert("No hay datos para exportar");
    return;
  }

  // Encabezados
  const headers = ["Estudiante", "RUT", "Nota", "Estado"];

  // Convertir cada fila a formato CSV
  const csvRows = rows.map((row) =>
    [
      row.nombreCompleto,
      row.rut,
      row.nota,
      row.estado,
    ].join(",")
  );

  // Unir encabezados + filas
  const csvContent = [headers.join(","), ...csvRows].join("\n");

  // Crear archivo descargable
  const blob = new Blob([csvContent], {
    type: "text/csv;charset=utf-8;",
  });

  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
