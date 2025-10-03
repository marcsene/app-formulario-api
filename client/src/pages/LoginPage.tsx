import { useNavigate } from "react-router-dom";

function LoginPage() {
  const navigate = useNavigate();

  const handleLogin = (role: string) => {
    if (role === "teacher") navigate("/teacher");
    if (role === "student") navigate("/student");
    if (role === "admin") navigate("/admin");
  };

  return (
    <div style={{ textAlign: "center", marginTop: "50px" }}>
      <h1>COEVIA - Login</h1>
      <button onClick={() => handleLogin("teacher")}>Entrar como Docente</button>
      <button onClick={() => handleLogin("student")}>Entrar como Estudiante</button>
      <button onClick={() => handleLogin("admin")}>Entrar como Admin</button>
    </div>
  );
}

export default LoginPage;