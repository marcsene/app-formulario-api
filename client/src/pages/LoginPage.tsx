import { useState } from "react";
import "../pages/styles/LoginStyle.css";

function LoginPage() {
  const [perfil, setPerfil] = useState("Profesor"); // valor inicial

  return (
    <div className="login-container">
      {/* Logo Duoc */}
      <header className="login-header">
        <img src="/logo-duoc.png" alt="Duoc UC" className="logo-duoc" />
        <img src="/logo-coevia.png" alt="COEVIA" className="logo-coevia" />
      </header>

      {/* Caja principal */}
      <div className="login-box">
        <h2>Iniciar sesión</h2>
        <p>
          Si ya posees una cuenta, inicia sesión a continuación, sino,{" "}
          <a href="#">regístrate aquí</a>
        </p>

        {/* Selector de perfil */}
        <div className="perfil-selector">
          <label>Tipo de Perfil</label>
          <div className="perfil-buttons">
            {["Profesor", "Alumno", "Administrador"].map((tipo) => (
              <button
                key={tipo}
                className={perfil === tipo ? "active" : ""}
                onClick={() => setPerfil(tipo)}
              >
                {tipo}
              </button>
            ))}
          </div>
        </div>

        {/* Inputs */}
        <div className="form-group">
          <input type="text" placeholder="Usuario / Correo Institucional" />
          <input type="password" placeholder="Contraseña" />
        </div>

        {/* Links */}
        <p className="forgot">
          ¿Olvidaste tu contraseña? <a href="#">Click aquí</a>
        </p>

        {/* Botón ingresar */}
        <button className="login-btn">Ingresar</button>
      </div>
    </div>
  );
}

export default LoginPage;