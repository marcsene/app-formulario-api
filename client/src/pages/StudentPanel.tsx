import React, { useState } from "react";
import "../pages/styles/StudentPanel.css";
import logoDuoc from "../assets/logo-duoc.png";
import coeviaWhite from "../assets/COEVIA_LOGO_BLANCO.png";

const StudentPanel: React.FC = () => {
  const [showProfile, setShowProfile] = useState(false);

  const [profile, setProfile] = useState({
    nombre: "Marcsene Orthela",
    correo: "ma.orthela@duocuc.cl",
    carrera: "Ingeniería en Informática",
    institucion: "Duoc UC",
  });

  const [editMode, setEditMode] = useState(false);

  const handleProfileClick = () => setShowProfile(true);
  const handleCloseProfile = () => {
    setShowProfile(false);
    setEditMode(false);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setProfile({ ...profile, [e.target.name]: e.target.value });
  };

  const handleEdit = () => setEditMode(true);
  const handleSave = () => {
    setEditMode(false);
    alert("✅ Cambios guardados correctamente");
  };

  // Imagen del avatar (usa una por defecto si no existe)
  const avatarSrc = "/studentAvatar.png";
  const handleImageError = (
    e: React.SyntheticEvent<HTMLImageElement, Event>
  ) => {
    e.currentTarget.src = "M.png"; // ícono genérico
  };

  return (
    <div className="student-container">
      {/* Header */}
      <header className="student-header">
        <div className="logo-section-left">
          <img src={logoDuoc} alt="Duoc" className="banner-logo duoc" />
        </div>

        <div className="student-info">
          <span className="student-name">{profile.nombre}</span>
          <button className="student-button" onClick={handleProfileClick}>
            Mi perfil
          </button>
          <img
            src="/logoCoevia.png"
            alt="Logo COEVIA"
            className="logo-coevia"
          />
        </div>
      </header>

      {/* Contenido principal */}
      <main className="student-main">
        <div className="student-card">
          <h2>Mis cursos</h2>
          <ul>
            <li>Minería de Datos</li>
            <li>Base de Datos</li>
          </ul>
        </div>

        <div className="student-card">
          <h2>Mis calificaciones</h2>
          <p>Próximamente podrás ver tus evaluaciones corregidas aquí.</p>
        </div>
      </main>

      {/* Modal del perfil */}
      {showProfile && (
        <div className="modal-overlay" onClick={handleCloseProfile}>
          <div
            className="profile-modal"
            onClick={(e) => e.stopPropagation()} // evita cerrar al hacer clic dentro
          >
            <button className="close-icon" onClick={handleCloseProfile}>
              ✕
            </button>

            <div className="profile-avatar">
              <img
                src={avatarSrc}
                alt="Avatar Estudiante"
                onError={handleImageError}
              />
            </div>

            <h2>Perfil del Estudiante</h2>

            {editMode ? (
              <div className="profile-form">
                <label>Nombre</label>
                <input
                  type="text"
                  name="nombre"
                  value={profile.nombre}
                  onChange={handleChange}
                />

                <label>Correo</label>
                <input
                  type="email"
                  name="correo"
                  value={profile.correo}
                  onChange={handleChange}
                />

                <label>Carrera</label>
                <input
                  type="text"
                  name="carrera"
                  value={profile.carrera}
                  onChange={handleChange}
                />

                <label>Institución</label>
                <input
                  type="text"
                  name="institucion"
                  value={profile.institucion}
                  onChange={handleChange}
                />

                <button className="save-btn" onClick={handleSave}>
                  Guardar cambios
                </button>
              </div>
            ) : (
              <div className="profile-info">
                <p>
                  <strong>Nombre:</strong> {profile.nombre}
                </p>
                <p>
                  <strong>Correo:</strong> {profile.correo}
                </p>
                <p>
                  <strong>Carrera:</strong> {profile.carrera}
                </p>
                <p>
                  <strong>Institución:</strong> {profile.institucion}
                </p>

                <button className="edit-btn" onClick={handleEdit}>
                  ✎ Editar perfil
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentPanel;
