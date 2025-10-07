import { useState } from "react";
import { useNavigate } from "react-router-dom";
import "../pages/styles/LoginStyle.css";

function LoginPage() {
  const [perfil, setPerfil] = useState("Profesor"); // valor inicial
  const navigate = useNavigate();

  return (
    <div className="login-container">
      {/* Logo Duoc */}
      <header className="login-header">
        <img
          src="/src/assets/logo-duoc.png"
          alt="Duoc UC"
          className="logo-duoc"
        />
        <img
          src="/src/assets/COEVIA_LOGO_BLANCO.png"
          alt="COEVIA"
          className="logo-coevia"
        />
      </header>

      {/* Caja principal */}
      <div className="login-box" style={{ color: "#032445" }}>
        <h2>Iniciar sesión</h2>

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
        <p className="forgot" style={{ color: "blue" }}>
          <a href="#">¿Olvidaste tu contraseña?</a>
        </p>

        <div style={{ display: "flex", gap: 8 }}>
          {/* Botón ingresar */}
          <button className="login-btn">Ingresar</button>

          {/* Botón para ir a registro */}
          <button
            className="register-btn"
            onClick={() => navigate("/register")}
          >
            Registrarse
          </button>
        </div>
      </div>
    </div>
  );
}

export default LoginPage;
