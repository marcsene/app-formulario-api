const jwt = require("jsonwebtoken");

module.exports = function authenticate(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1];

  if (!token) {
    return res.status(401).json({ message: "Token no proporcionado" });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // guarda los datos del usuario autenticado
    next();
  } catch (error) {
    return res.status(401).json({ message: "Token inválido" });
  }
};
