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

Buenas prácticas

- No comitear `config.env`. Añade a `.gitignore` (ya está incluido).
- Usa gestores de secretos en producción (Render/Heroku/Cloud provider env vars).
- Mantén `.env.example` al día para que otros desarrolladores sepan qué variables configurar.
