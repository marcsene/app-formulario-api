import { useState } from "react";
import { useNavigate } from "react-router-dom";
import "../pages/styles/LoginStyle.css";
import logoDuoc from "../assets/logo-duoc.png";
import coeviaWhite from "../assets/COEVIA_LOGO_BLANCO.png";

function LoginPage() {
  const [perfil, setPerfil] = useState("Profesor"); // valor inicial
  const [correo, setCorreo] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  async function handleLogin() {
    setError(null);
    try {
      const res = await fetch("http://localhost:4000/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ correo, password }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.message || "Error al iniciar sesión");
        return;
      }
      const data = await res.json();
      localStorage.setItem("token", data.token);
      localStorage.setItem("userPerfil", data.perfil);
      localStorage.setItem("userId", data.userId);

      // redirect based on perfil
      if (data.perfil === "Docente") navigate("/teacher");
      else navigate("/");
    } catch (err) {
      setError("No se pudo conectar al servidor");
    }
  }

  return (
    <div className="login-container">
      {/* Banner header - mismo estilo que TeacherPanel */}
      <header className="login-header">
        <div className="header-left">
          <img src={logoDuoc} alt="Duoc UC" className="logo-duoc" />
        </div>
        <div className="header-center">
          <img src={coeviaWhite} alt="COEVIA" className="logo-coevia" />
        </div>
        <div className="header-right">
          {/* Espacio para mantener simetría */}
        </div>
      </header>

      {/* Contenedor del formulario */}
      <div className="login-content">
        {/* Caja principal */}
        <div className="login-box">
          <h2>Inicia sesión en COEVIA</h2>

          {/* Selector de perfil */}
          <div className="perfil-selector">
            <label>Tipo de Perfil</label>
            <div className="perfil-buttons">
              {["Docente", "Estudiante", "Administrador"].map((tipo) => (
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
            <input
              value={correo}
              onChange={(e) => setCorreo(e.target.value)}
              placeholder="Usuario / Correo Institucional"
            />
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type="password"
              placeholder="Contraseña"
            />
          </div>

          {/* Links */}
          <p className="forgot">
            <a href="#">¿Olvidaste tu contraseña?</a>
          </p>

          {error && <div className="error">{error}</div>}

          <div style={{ display: "flex", gap: 8 }}>
            {/* Botón ingresar */}
            <button className="login-btn" onClick={handleLogin}>
              Ingresar
            </button>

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
    </div>
  );
}

export default LoginPage;
