import { Navigate } from "react-router-dom";
import { useEffect } from "react";

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedPerfil?: string; // "Docente" | "Estudiante" | "Administrador"
}

function ProtectedRoute({ children, allowedPerfil }: ProtectedRouteProps) {
  const token = localStorage.getItem("token");
  const userPerfil = localStorage.getItem("userPerfil");

  // Si no hay token, redirigir al login
  if (!token) {
    return <Navigate to="/" replace />;
  }

  // Si se especifica un perfil permitido y no coincide, redirigir al login
  if (allowedPerfil && userPerfil !== allowedPerfil) {
    useEffect(() => {
      alert(
        `Acceso denegado. Esta sección es solo para usuarios de tipo ${allowedPerfil}.`
      );
    }, []);

    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

export default ProtectedRoute;
