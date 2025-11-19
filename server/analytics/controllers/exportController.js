const ExcelJS = require("exceljs");
const Course = require("../models/Course");

exports.exportCourseExcel = async (req, res) => {
  try {
    const course = await Course.findById(req.params.id)
      .populate("students", "nombre apellido correo");

    if (!course) {
      return res.status(404).json({ message: "Curso no encontrado" });
    }

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Estudiantes");

    sheet.columns = [
      { header: "Nombre", key: "nombre", width: 25 },
      { header: "Apellido", key: "apellido", width: 25 },
      { header: "Correo", key: "correo", width: 35 }
    ];

    course.students.forEach((student) => {
      sheet.addRow({
        nombre: student.nombre,
        apellido: student.apellido,
        correo: student.correo
      });
    });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );

    res.setHeader(
      "Content-Disposition",
      `attachment; filename=curso_${course.title}_estudiantes.xlsx`
    );

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error("❌ Error al exportar Excel:", error);
    res.status(500).json({ message: "Error al generar el archivo Excel" });
  }
};
