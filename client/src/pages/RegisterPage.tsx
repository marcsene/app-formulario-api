import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import "../pages/styles/RegisterStyle.css";
import coeviaLogo from "../assets/COEVIA_LOGO.png";

function validateRut(input: string) {
  const rut = String(input)
    .replace(/[^0-9kK]/g, "")
    .toUpperCase();
  if (!/^[0-9]+[0-9K]$/.test(rut)) return false;
  const body = rut.slice(0, -1);
  const dv = rut.slice(-1);
  let sum = 0;
  let multiplier = 2;
  for (let i = body.length - 1; i >= 0; i--) {
    sum += parseInt(body[i], 10) * multiplier;
    multiplier = multiplier === 7 ? 2 : multiplier + 1;
  }
  const expected = 11 - (sum % 11);
  const expectedDv =
    expected === 11 ? "0" : expected === 10 ? "K" : String(expected);
  return dv === expectedDv;
}

function validateEmail(email: string) {
  // simple email regex for basic validation
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validatePassword(pw: string) {
  if (typeof pw !== "string") return false;
  if (pw.length < 8) return false;
  if (!/[A-Za-z]/.test(pw)) return false;
  if (!/[0-9]/.test(pw)) return false;
  return true;
}

export default function RegisterPage() {
  const [perfil, setPerfil] = useState("Docente"); // valor inicial
  const [nombre, setNombre] = useState("");
  const [apellido, setApellido] = useState("");
  const [rut, setRut] = useState("");
  const [correo, setCorreo] = useState("");
  const [password, setPassword] = useState("");
  const [ramos, setRamos] = useState<string[]>([]);
  const [ramoInput, setRamoInput] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const navigate = useNavigate();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};

    if (!nombre.trim()) nextErrors.nombre = "Ingresa tu nombre";
    if (!apellido.trim()) nextErrors.apellido = "Ingresa tu apellido";
    if (!rut.trim()) nextErrors.rut = "Ingresa tu RUT";
    else if (!validateRut(rut)) nextErrors.rut = "RUT inválido";
    if (!correo.trim()) nextErrors.correo = "Ingresa tu correo";
    else if (!validateEmail(correo)) nextErrors.correo = "Correo inválido";
    if (!password) nextErrors.password = "Ingresa una contraseña";
    else if (!validatePassword(password))
      nextErrors.password =
        "La contraseña debe tener ≥8 caracteres e incluir letras y números";

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setLoading(true);
    try {
      const res = await fetch("http://localhost:4000/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre,
          apellido,
          rut,
          correo,
          perfil,
          password,
          // only send ramos if perfil is Docente
          ...(perfil === "Docente" ? { ramos } : {}),
        }),
      });

      if (res.ok) {
        // show toast success and redirect shortly
        setToast({
          type: "success",
          message: "Registro exitoso — redirigiendo al inicio de sesión",
        });
        setTimeout(() => navigate("/"), 1200);
      } else {
        const data = await res.json().catch(() => ({}));
        const msg = data?.message || "Error al registrar usuario";
        setErrors({ form: msg });
        setToast({ type: "error", message: msg });
      }
    } catch (err) {
      console.error(err);
      const msg = "No se pudo conectar al servidor";
      setErrors({ form: msg });
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  };

  // helper: add ramo (only for docentes)
  function addRamo() {
    const v = ramoInput.trim();
    if (!v) return;
    if (ramos.includes(v)) {
      setToast({ type: "error", message: "El ramo ya está agregado" });
      return;
    }
    setRamos((s) => [...s, v]);
    setRamoInput("");
  }

  useEffect(() => {
    if (!ramoInput || ramoInput.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    const id = setTimeout(() => {
      fetch(
        `http://localhost:4000/api/courses/suggest?q=${encodeURIComponent(
          ramoInput
        )}`
      )
        .then((r) => r.json())
        .then((list) => setSuggestions(list))
        .catch(() => setSuggestions([]));
    }, 250);
    return () => clearTimeout(id);
  }, [ramoInput]);

  function chooseSuggestion(s: string) {
    if (ramos.includes(s)) {
      setToast({ type: "error", message: "El ramo ya está agregado" });
      return;
    }
    setRamos((s0) => [...s0, s]);
    setRamoInput("");
    setSuggestions([]);
  }

  function removeRamo(idx: number) {
    setRamos((s) => s.filter((_, i) => i !== idx));
  }

  // clear ramos if perfil is not Docente
  function handlePerfilChange(tipo: string) {
    setPerfil(tipo);
    if (tipo !== "Docente") setRamos([]);
  }

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(id);
  }, [toast]);

  return (
    <div className="register-page">
      <div className="card">
        <header className="card-header">
          <img src={coeviaLogo} alt="COEVIA" className="brand" />
          <h2>Crear cuenta</h2>
          <p className="muted">Completa los datos para crear tu cuenta</p>
        </header>

        <form onSubmit={submit} className="form">
          <div className="row">
            <div className="field">
              <label>Nombre</label>
              <input
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Ingrese su nombre"
              />
              {errors.nombre && <div className="error">{errors.nombre}</div>}
            </div>
            <div className="field">
              <label>Apellido</label>
              <input
                value={apellido}
                onChange={(e) => setApellido(e.target.value)}
                placeholder="Ingrese su apellido"
              />
              {errors.apellido && (
                <div className="error">{errors.apellido}</div>
              )}
            </div>
          </div>

          <div className="row">
            <div className="field">
              <label>RUT</label>
              <input
                value={rut}
                onChange={(e) => setRut(e.target.value)}
                placeholder="12345678-9"
              />
              {errors.rut && <div className="error">{errors.rut}</div>}
            </div>
            <div className="field">
              <label>Correo</label>
              <input
                type="email"
                value={correo}
                onChange={(e) => setCorreo(e.target.value)}
                placeholder="correo@ejemplo.com"
              />
              {errors.correo && <div className="error">{errors.correo}</div>}
            </div>
          </div>

          <div className="field">
            <label>Contraseña</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Ingrese su contraseña"
            />
            {errors.password && <div className="error">{errors.password}</div>}
          </div>

          <div className="field">
            <label>Tipo de perfil</label>
            <div className="perfil-buttons">
              {["Docente", "Estudiante", "Administrador"].map((tipo) => (
                <button
                  key={tipo}
                  type="button"
                  className={perfil === tipo ? "active" : ""}
                  onClick={() => handlePerfilChange(tipo)}
                >
                  {tipo}
                </button>
              ))}
            </div>
          </div>

          {perfil === "Docente" && (
            <div className="field">
              <label>Ramos (materias que impartes)</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  value={ramoInput}
                  onChange={(e) => setRamoInput(e.target.value)}
                  placeholder="Agregar ramo"
                />
                <button type="button" className="ghost" onClick={addRamo}>
                  Agregar
                </button>
              </div>
              {suggestions.length > 0 && (
                <div className="suggestions">
                  {suggestions.map((s, idx) => (
                    <div
                      key={idx}
                      className="suggestion"
                      onClick={() => chooseSuggestion(s)}
                    >
                      {s}
                    </div>
                  ))}
                </div>
              )}

              <div className="ramos-list">
                {ramos.map((r, i) => (
                  <div key={i} className="ramos-item">
                    <span>{r}</span>
                    <button
                      type="button"
                      className="perfil-buttons small"
                      onClick={() => removeRamo(i)}
                    >
                      Quitar
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {errors.form && <div className="error form-error">{errors.form}</div>}

          {/* Toast */}
          {toast && (
            <div
              className={`toast ${
                toast.type === "success" ? "toast-success" : "toast-error"
              }`}
            >
              {toast.message}
            </div>
          )}

          <div className="actions">
            <button className="primary" type="submit" disabled={loading}>
              {loading ? "Creando..." : "Crear cuenta"}
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => navigate("/")}
            >
              Volver
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
