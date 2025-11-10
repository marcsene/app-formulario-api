# Teacher Override & Publishing Workflow

## Descripción General

Se ha implementado un sistema completo que permite a los docentes revisar, editar manualmente y publicar las evaluaciones analizadas por IA. Este flujo proporciona control total sobre el resultado final antes de que los estudiantes vean sus calificaciones.

## Características Implementadas

### 1. Edición Manual de Notas y Feedback

**Frontend (TeacherPanel.tsx):**

- Botón "Editar nota/feedback" en la barra de herramientas del modal de análisis
- Modal de edición con campos para:
  - Nota final (1.0 - 7.0)
  - Resumen
  - Fortalezas (una por línea)
  - Debilidades (una por línea)
  - Sugerencias de mejora (una por línea)
  - Comentario general
- Carga automática de valores actuales (de override previo o de IA)
- Indicador visual "✏️ Editado por docente" cuando existen valores editados

**Backend (index.js):**

```
POST /api/courses/:id/materials/:index/override
Body: {
  finalScore?: number,      // 1.0 - 7.0
  feedback?: string,
  summary?: string,
  strengths?: string[],
  weaknesses?: string[],
  suggestions?: string[]
}
```

- Validación de rango de nota (1.0 - 7.0)
- Solo docentes del curso o administradores pueden editar
- Merge inteligente con valores previos (preserva campos no actualizados)
- Guarda metadata: by (userId), editedAt (timestamp)

### 2. Gestión de Estado de Evaluación

**Estados disponibles:**

- `pending_review` (por defecto): La evaluación está en revisión por el docente
- `published`: La evaluación ha sido publicada y es visible para el estudiante

**Frontend:**

- Dropdown selector de estado en el sidebar del modal
- Cambio automático de estado al seleccionar
- Muestra fecha de publicación cuando está publicado
- Botón "Publicar al estudiante" (deshabilitado si ya está publicado)

**Backend:**

```
PATCH /api/courses/:id/materials/:index/status
Body: { status: "pending_review" | "published" }
```

- Valida que el status sea uno de los valores permitidos
- Si cambia a "published", registra publishedAt y publishedBy automáticamente

### 3. Publicación a Estudiantes

**Frontend:**

- Botón "Publicar al estudiante" en el sidebar
- Confirmación antes de publicar
- Actualización automática del estado local tras publicar

**Backend:**

```
POST /api/courses/:id/materials/:index/publish
Body: { studentId?: string } // Opcional para futuro
```

- Cambia status a "published"
- Registra publishedAt (timestamp) y publishedBy (userId)
- TODO implementado: envío de notificación por email/push en el futuro

### 4. Visualización de Valores Editados

**Prioridad de visualización:**

1. Si existe `teacherOverride`, muestra esos valores
2. Si no, muestra los valores generados por IA
3. Indicador visual "✏️ Editado por docente" cuando aplica

**Campos afectados:**

- Nota final (en grade card)
- Resumen
- Fortalezas
- Debilidades
- Sugerencias
- Comentario general (feedback)

## Modelo de Datos

**Course.materials (MongoDB):**

```javascript
{
  // ... campos existentes
  teacherOverride: {
    finalScore: Number,        // 1.0 - 7.0
    feedback: String,
    summary: String,
    strengths: [String],
    weaknesses: [String],
    suggestions: [String],
    by: ObjectId,              // ref: User
    editedAt: Date
  },
  status: {
    type: String,
    default: "pending_review"  // "pending_review" | "published"
  },
  publishedAt: Date,
  publishedBy: ObjectId        // ref: User
}
```

## Flujo de Trabajo Completo

1. **Análisis IA**: El docente sube una evaluación y ejecuta el análisis IA
2. **Revisión**: El docente ve los resultados del análisis (estado: pending_review)
3. **Edición (opcional)**: El docente puede editar cualquier campo del análisis
4. **Publicación**: El docente publica la evaluación cuando está satisfecho
5. **Estudiante**: El estudiante puede ver su evaluación (solo si status = "published")

## Archivos Modificados

### Frontend

- `client/src/pages/TeacherPanel.tsx`
  - Agregados: estados para override, handlers, modal de edición, controles de estado
  - Modificado: gradeInfo para priorizar teacherOverride
  - Agregado: indicadores visuales de edición

### Backend

- `server/index.js`

  - Agregado: POST /api/courses/:id/materials/:index/override
  - Agregado: POST /api/courses/:id/materials/:index/publish
  - Agregado: PATCH /api/courses/:id/materials/:index/status

- `server/models/Course.js`
  - Agregado: teacherOverride subdocument
  - Agregado: status, publishedAt, publishedBy fields

## Próximos Pasos Recomendados

1. **Notificaciones**: Implementar envío de email/notificación al estudiante cuando se publica
2. **Vista de estudiante**: Filtrar materiales para mostrar solo los publicados
3. **Historial de ediciones**: Guardar historial de cambios en teacherOverride
4. **Permisos granulares**: Permitir que estudiantes vean feedback parcial antes de publicación completa
5. **Validación adicional**: Agregar validación de que existe análisis IA antes de permitir publicación

## Testing

Para probar la funcionalidad:

1. Inicia el servidor: `cd server && npm start`
2. Inicia el cliente: `cd client && npm run dev`
3. Inicia sesión como docente
4. Sube una evaluación y analízala
5. Abre el modal de análisis ("Ver análisis")
6. Click en "Editar nota/feedback"
7. Modifica los valores y guarda
8. Verifica que aparece el indicador "✏️ Editado por docente"
9. Cambia el estado a "Publicado" o usa el botón "Publicar al estudiante"
10. Verifica que se registra la fecha de publicación
