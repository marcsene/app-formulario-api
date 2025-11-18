# Server — configuración y ejecución

Este directorio contiene el servidor Express que conecta a MongoDB.

Archivos importantes

- `config.env` - Archivo con variables de entorno (NO commitear(No realizar commit), contiene secretos).
- `.env.example` - Plantilla pública con las variables necesarias. Copiar y completar.
- `index.js` - Aplicación Express principal.

Preparación local

1. Copia la plantilla:
   ```powershell
   cd server
   Copy-Item .env.example config.env
   ```
2. Edita `config.env` y reemplaza los placeholders por tus credenciales reales.
   - Asegúrate de no usar `<` ni `>` alrededor de valores.
   - Formato: `KEY=value` (sin comillas, sin espacios alrededor del `=`).

Iniciar servidor

```powershell
npm install
npm run dev
```

Validación de entorno
Hay un pequeño script `scripts/validateEnv.js` que verifica la presencia y formato de las variables sin mostrar los valores reales.

Gemini y fallback

- `GEMINI_API_KEY`: clave para usar el SDK oficial de Gemini.
- `GEMINI_API_URL`: URL alternativa (proxy/mocking) usada como fallback si falla el SDK o no hay API key. Útil para entornos sin acceso externo.
- Mock local: el servidor expone `POST /api/mock/generate` que retorna una respuesta simulada. Puedes apuntar `GEMINI_API_URL` a ese endpoint para pruebas locales.

Ejemplo `.env` local (o `config.env` en desarrollo):

```dotenv
PORT=4000
MONGO_URI=mongodb://root:example@localhost:27017/coevia?authSource=admin
JWT_SECRET=dev-secret-change-me
UPLOAD_DIR=uploads
GOOGLE_APPLICATION_CREDENTIALS=C:\Users\tuusuario\COEVIA-APP\server\secrets\gcloud-sa.json
# Opción A: usar SDK oficial
GEMINI_API_KEY=TU_KEY
# Opción B: usar fallback/mock (útil si tienes "fetch failed")
GEMINI_API_URL=http://localhost:4000/api/mock/generate
```

Notas

- El endpoint de análisis `POST /api/courses/:id/materials/:index/analyze` acepta parámetros avanzados (`model`, `temperature`, `topK`, `topP`, `maxOutputTokens`, `candidateCount`).
- Si hay `GEMINI_API_KEY`, se intenta el SDK; si falla o no existe, y hay `GEMINI_API_URL`, se hace fallback a esa URL.
- Revisa `example.env` en la raíz del repo para una plantilla completa.

Buenas prácticas

- No comitear `config.env`. Añade a `.gitignore` (ya está incluido).
- Usa gestores de secretos en producción (Render/Heroku/Cloud provider env vars).
- Mantén `.env.example` al día para que otros desarrolladores sepan qué variables configurar.
