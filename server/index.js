const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, 'config.env') });
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bcrypt = require('bcrypt');

const User = require('./models/User');

const app = express();
app.use(cors());
app.use(express.json());

const MONGO_URI = process.env.MONGO_URI || process.env.MONGO_DB_URI || 'mongodb://localhost:27017/coevia';

function maskUri(uri) {
  // hide credentials between // and @ if present
  return uri.replace(/(\/\/)(.*?)(@)/, (m, p1, p2, p3) => p1 + '****' + p3);
}

if (MONGO_URI.includes('localhost:27017')) {
  console.warn('Warning: using default MongoDB URI (localhost:27017). If you intended to use Atlas, set MONGO_URI in server/config.env');
} else {
  console.log('Using MongoDB URI:', maskUri(MONGO_URI));
}

mongoose.connect(MONGO_URI)
  .then(() => console.log('MongoDB connected'))
  .catch((err) => {
    console.error('MongoDB connection error:', err.message || err);
    process.exit(1);
  });

// --- Validation helpers ---
function validateRut(input) {
  // Basic RUT validation (Chile): remove dots/hyphens and check check-digit
  const rut = String(input).replace(/[^0-9kK]/g, '').toUpperCase();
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
  const expectedDv = expected === 11 ? '0' : expected === 10 ? 'K' : String(expected);
  return dv === expectedDv;
}

function validatePassword(pw) {
  // Basic rules for testing: min 8 chars, at least one letter and one number
  if (typeof pw !== 'string' || pw.length < 8) return false;
  if (!/[A-Za-z]/.test(pw)) return false;
  if (!/[0-9]/.test(pw)) return false;
  return true;
}

app.post('/api/register', async (req, res) => {
  try {
    const { nombre, apellido, rut, correo, perfil, password, ramos } = req.body;

    if (!nombre || !apellido || !rut || !correo || !password) {
      return res.status(400).json({ message: 'Faltan datos requeridos' });
    }

    // Validaciones básicas
    if (!validateRut(rut)) {
      return res.status(400).json({ message: 'RUT inválido' });
    }
    if (!validatePassword(password)) {
      return res.status(400).json({ message: 'La contraseña debe tener al menos 8 caracteres, incluir letras y números' });
    }

    const existing = await User.findOne({ correo });
    if (existing) return res.status(409).json({ message: 'Correo ya registrado' });

    const hashed = await bcrypt.hash(password, 10);

    // Only allow ramos for Docente
    let finalRamos = [];
    if (perfil === 'Docente' && Array.isArray(ramos)) {
      finalRamos = ramos.filter((r) => typeof r === 'string' && r.trim().length > 0);
    }

    const user = new User({ nombre, apellido, rut, correo, perfil, password: hashed, ramos: finalRamos });
    await user.save();

    return res.status(201).json({ message: 'Usuario creado' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Error interno' });
  }
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Server listening on ${PORT}`));
