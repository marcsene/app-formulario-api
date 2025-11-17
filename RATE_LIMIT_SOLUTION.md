# Sistema de Cola para Gemini API - Solución a Errores 505

## Problema Identificado

El sistema estaba generando errores **505 (Server Unavailable/Overloaded)** debido a que se excedía el límite de **2 solicitudes por minuto** del modelo **Gemini 2.5 Pro**.

### Endpoints Afectados

Los siguientes endpoints usan Gemini 2.5 Pro y están sujetos al rate limit:

1. **`POST /api/courses/:id/materials/:index/analyze`** - Análisis principal de evaluaciones
2. **`POST /api/courses/:id/materials/:index/rubric/parse`** - Parseo de rúbricas

### Escenarios que Causaban el Error

- Ejecutar "Analizar ahora" múltiples veces en menos de 1 minuto
- Parsear rúbrica + ejecutar análisis en secuencia rápida
- Múltiples profesores usando el sistema simultáneamente

## Solución Implementada

### 1. Sistema de Cola (`gemini-queue.js`)

Se implementó un sistema de cola centralizado que:

- ✅ **Encola solicitudes**: Todas las llamadas a Gemini 2.5 Pro pasan por la cola
- ✅ **Rate limiting inteligente**: Procesa 1 solicitud cada 35 segundos (para estar bajo el límite de 2/min)
- ✅ **Retry logic**: Reintenta automáticamente en caso de errores temporales (429, 503, 505)
- ✅ **Exponential backoff**: Incrementa el tiempo de espera entre reintentos
- ✅ **Logging detallado**: Registra todas las operaciones para debugging

### Características Técnicas

```javascript
class GeminiQueue {
  MIN_INTERVAL_MS = 35000; // 35 segundos entre solicitudes
  MAX_RETRIES = 2; // Máximo 2 reintentos por solicitud

  enqueue(apiCall, metadata) // Agregar a la cola
  processQueue() // Procesar cola automáticamente
  executeWithRetry() // Ejecutar con reintentos
  getStats() // Obtener estadísticas
  clear() // Limpiar cola (solo admin)
}
```

### 2. Modificaciones en el Backend

**Archivo: `server/index.js`**

Los endpoints de análisis ahora encolan las solicitudes:

```javascript
// Antes (directo, causaba 505)
const result = await ai.models.generateContent({...});

// Ahora (a través de cola)
const result = await geminiQueue.enqueue(
  async () => await ai.models.generateContent({...}),
  { type: "analyze", courseId, materialIndex }
);
```

**Endpoints modificados:**

- `/api/courses/:id/materials/:index/analyze` → Usa cola
- `/api/courses/:id/materials/:index/rubric/parse` → Usa cola

**Nuevos endpoints:**

- `GET /api/gemini-queue/stats` → Ver estado de la cola (autenticado)
- `POST /api/gemini-queue/clear` → Limpiar cola (solo admin)

### 3. Componente de UI (`GeminiQueueStatus.tsx`)

Un componente flotante que muestra:

- 🔄 Estado actual: Procesando / En espera / Libre
- 📊 Estadísticas: Items en cola, procesados, fallidos
- ⏱️ Tiempo de espera por cada solicitud
- 📋 Lista de solicitudes pendientes

**Características:**

- Auto-refresco cada 5 segundos
- Se oculta automáticamente cuando no hay actividad
- Posicionado en la esquina inferior derecha
- No bloquea la interfaz del usuario

### 4. Integración en TeacherPanel

El componente se agregó al `TeacherPanel.tsx` para que los profesores puedan:

- Ver el estado de sus análisis en tiempo real
- Saber cuánto tiempo tomará procesar sus solicitudes
- Evitar hacer múltiples clicks innecesarios

## Flujo de Trabajo Mejorado

### Antes (causaba errores)

```
Usuario click "Analizar" → API call directo → 505 si < 1min desde última llamada
```

### Ahora (sin errores)

```
Usuario click "Analizar"
  → Solicitud encolada
  → Usuario ve notificación en UI
  → Sistema espera 35s desde última solicitud
  → Procesa automáticamente
  → Reintenta si falla
  → Usuario recibe resultado
```

## Beneficios

1. **✅ Sin errores 505**: Respeta límites de Google automáticamente
2. **✅ Transparencia**: Usuario sabe que su solicitud está procesándose
3. **✅ Resiliencia**: Reintentos automáticos ante fallos temporales
4. **✅ Escalabilidad**: Múltiples usuarios pueden trabajar simultáneamente
5. **✅ Debugging**: Logs detallados para diagnóstico
6. **✅ Sin bloqueos**: UI no se congela esperando respuestas

## Configuración

### Variables de Entorno Requeridas

```env
GEMINI_API_KEY=tu_api_key_aqui
```

### Límites de Google Gemini

- **Gemini 2.5 Pro**: 2 requests/minuto (usado para análisis)
- **Gemini 2.5 Flash**: Sin límite documentado en esta aplicación (usado para contexto/forensics)

## Monitoreo

### Ver estadísticas de la cola

```bash
# Desde el servidor
curl http://localhost:4000/api/gemini-queue/stats \
  -H "Authorization: Bearer YOUR_TOKEN"
```

**Respuesta:**

```json
{
  "processed": 15,
  "failed": 0,
  "queued": 2,
  "processing": true,
  "queuedItems": [
    {
      "type": "analyze",
      "courseId": "123",
      "materialIndex": 0,
      "waitingSeconds": 12
    }
  ]
}
```

### Limpiar cola (emergencia, solo admin)

```bash
curl -X POST http://localhost:4000/api/gemini-queue/clear \
  -H "Authorization: Bearer ADMIN_TOKEN"
```

## Testing

### Verificar que funciona

1. Subir una evaluación
2. Hacer clic en "Analizar ahora" 3 veces seguidas
3. Observar componente de cola en UI
4. Verificar que no hay errores 505
5. Verificar logs del servidor: `[GeminiQueue] Processing...`

### Logs Esperados

```
[GeminiQueue] Enqueued analyze for course 123, material 0. Queue size: 1
[GeminiQueue] Processing analyze (waited 0s in queue). Remaining: 0
[analyze] Sending 2 images to model
[GeminiQueue] Queue empty. Stats: 1 processed, 0 failed
```

## Próximos Pasos (Opcional)

Si se necesita mayor rendimiento:

1. **Aumentar concurrencia**: Usar API key con mayor límite (pago)
2. **Caché de resultados**: Guardar análisis previos para evitar reprocesar
3. **Priorización**: Análisis urgentes primero en la cola
4. **Notificaciones**: Email/push cuando análisis largo termine

## Archivos Modificados

- ✅ `server/gemini-queue.js` (nuevo)
- ✅ `server/index.js` (modificado)
- ✅ `client/src/components/GeminiQueueStatus.tsx` (nuevo)
- ✅ `client/src/pages/TeacherPanel.tsx` (modificado)

## Documentación Relacionada

- [Google Gemini API Rate Limits](https://ai.google.dev/pricing)
- [Exponential Backoff Pattern](https://en.wikipedia.org/wiki/Exponential_backoff)
- [Queue Pattern in Node.js](https://nodejs.org/en/docs/guides/blocking-vs-non-blocking/)
