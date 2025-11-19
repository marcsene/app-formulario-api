const express = require("express");
const router = express.Router();
const ExcelJS = require("exceljs");
const PDFDocument = require("pdfkit");
const { Document, Packer, Paragraph, HeadingLevel } = require("docx");
const Course = require("../models/course");
const authenticate = require("../middlewares/authenticate");
const path = require("path");
const fs = require("fs");

// =========================================================
//  EXPORTAR EXCEL
// =========================================================
router.get("/course/:id/excel", authenticate, async (req, res) => {
  try {
    const course = await Course.findById(req.params.id)
      .populate("teachers", "nombre apellido correo")
      .populate("students", "nombre apellido correo");

    if (!course)
      return res.status(404).json({ message: "Curso no encontrado" });

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Reporte Curso");

    sheet.columns = [
      { header: "Nombre", key: "nombre", width: 25 },
      { header: "Apellido", key: "apellido", width: 25 },
      { header: "Correo", key: "correo", width: 35 },
    ];

    course.students.forEach((s) => {
      sheet.addRow({
        nombre: s.nombre,
        apellido: s.apellido,
        correo: s.correo,
      });
    });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=reporte_curso_${course.code}.xlsx`
    );

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error generando el Excel" });
  }
});

// =========================================================
//  EXPORTAR PDF PROFESIONAL (COEVIA CORPORATIVO)
// =========================================================
router.get("/course/:id/pdf", authenticate, async (req, res) => {
  try {
    const course = await Course.findById(req.params.id)
      .populate("teachers", "nombre apellido correo")
      .populate("students", "nombre apellido correo");

    if (!course)
      return res.status(404).json({ message: "Curso no encontrado" });

    const doc = new PDFDocument({ margin: 50 });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=reporte_curso_${course.code}.pdf`
    );

    doc.pipe(res);

    // --------------------------------------------------------
    //  LOGO COEVIA (opcional)
    // --------------------------------------------------------
    try {
      const logoPath = path.join(__dirname, "../assets/logo-coevia.png");
      if (fs.existsSync(logoPath)) {
        doc.image(logoPath, { fit: [110, 110], align: "center" });
      }
    } catch (e) {
      console.log("No se pudo cargar el logo COEVIA");
    }

    // --------------------------------------------------------
    //  PORTADA
    // --------------------------------------------------------
    doc.moveDown(2);
    doc
      .fontSize(28)
      .font("Helvetica-Bold")
      .text("Reporte Oficial del Curso", { align: "center" });

    doc.moveDown();
    doc.fontSize(14).text(`Curso: ${course.title}`, { align: "center" });
    doc.fontSize(14).text(`Código: ${course.code}`, { align: "center" });
    doc.fontSize(12).text(
      `Fecha de emisión: ${new Date().toLocaleDateString()}`,
      { align: "center" }
    );

    doc.addPage();

    // --------------------------------------------------------
    //  DOCENTES
    // --------------------------------------------------------
    doc
      .fontSize(20)
      .font("Helvetica-Bold")
      .text("Docentes", { underline: true });
    doc.moveDown(0.5);

    doc.fontSize(14).font("Helvetica-Bold");
    doc.text("Nombre", 50, doc.y, { continued: true });
    doc.text("Apellido", 200, doc.y, { continued: true });
    doc.text("Correo");

    doc.moveDown(0.3);
    doc.font("Helvetica").fontSize(12);

    course.teachers.forEach((t) => {
      doc.text(`${t.nombre}`, 50, doc.y, { continued: true });
      doc.text(`${t.apellido}`, 200, doc.y, { continued: true });
      doc.text(`${t.correo}`);
    });

    doc.moveDown(2);

    // --------------------------------------------------------
    //  ESTUDIANTES
    // --------------------------------------------------------
    doc
      .fontSize(20)
      .font("Helvetica-Bold")
      .text("Estudiantes", { underline: true });

    doc.moveDown(0.5);

    doc.fontSize(14).font("Helvetica-Bold");
    doc.text("Nombre", 50, doc.y, { continued: true });
    doc.text("Apellido", 200, doc.y, { continued: true });
    doc.text("Correo");

    doc.moveDown(0.3);
    doc.font("Helvetica").fontSize(12);

    course.students.forEach((s) => {
      doc.text(`${s.nombre}`, 50, doc.y, { continued: true });
      doc.text(`${s.apellido}`, 200, doc.y, { continued: true });
      doc.text(`${s.correo}`);
    });

    // --------------------------------------------------------
    //  PIE DE PÁGINA
    // --------------------------------------------------------
    doc.moveDown(3);
    doc
      .fontSize(10)
      .font("Helvetica-Oblique")
      .text(
        "Generado automáticamente por COEVIA — Sistema Inteligente de Evaluación y Corrección.",
        { align: "center" }
      );

    doc.end();
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error generando PDF profesional" });
  }
});

// =========================================================
//  EXPORTAR WORD (DOCX)
// =========================================================
router.get("/course/:id/word", authenticate, async (req, res) => {
  try {
    const course = await Course.findById(req.params.id)
      .populate("teachers", "nombre apellido correo")
      .populate("students", "nombre apellido correo");

    if (!course)
      return res.status(404).json({ message: "Curso no encontrado" });

    const doc = new Document({
      sections: [
        {
          properties: {},
          children: [
            new Paragraph({
              text: "Reporte del Curso",
              heading: HeadingLevel.TITLE,
            }),
            new Paragraph(`Curso: ${course.title}`),
            new Paragraph(`Código: ${course.code}`),

            new Paragraph({ text: " " }),
            new Paragraph({
              text: "Docentes",
              heading: HeadingLevel.HEADING_1,
            }),
            ...course.teachers.map(
              (t) => new Paragraph(`${t.nombre} ${t.apellido} - ${t.correo}`)
            ),

            new Paragraph({ text: " " }),
            new Paragraph({
              text: "Estudiantes",
              heading: HeadingLevel.HEADING_1,
            }),
            ...course.students.map(
              (s) => new Paragraph(`${s.nombre} ${s.apellido} - ${s.correo}`)
            ),
          ],
        },
      ],
    });

    const buffer = await Packer.toBuffer(doc);

    res.setHeader(
      "Content-Disposition",
      `attachment; filename=reporte_curso_${course.code}.docx`
    );
    res.send(buffer);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error generando Word" });
  }
});

module.exports = router;
