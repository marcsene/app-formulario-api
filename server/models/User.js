const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    nombre: { type: String, required: true },
    apellido: { type: String, required: true },
    rut: { type: String, required: true },
    correo: { type: String, required: true, unique: true },
    perfil: {
      type: String,
      enum: ["Docente", "Estudiante", "Administrador"],
      default: "Docente",
    },
    ramos: { type: [String], default: [] },
    password: { type: String, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("User", userSchema);
