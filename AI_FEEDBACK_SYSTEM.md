# Sistema de Reporte de Errores de IA - Documentación

## Descripción General

Este sistema permite a los docentes reportar formalmente cuando la IA comete errores en la evaluación automática de trabajos. Los reportes quedan almacenados para que el administrador pueda revisarlos y analizar patrones de error.

## Arquitectura

### Backend (Server)

#### Modelo de Datos: `AIFeedbackReport`

**Ubicación**: `server/models/AIFeedbackReport.js`

**Campos principales**:

- `materialId`: ID del material evaluado
- `courseId`: Referencia al curso
- `reportedBy`: ID del docente que reporta
- `issueType`: Tipo de error (incorrect_score, incorrect_criteria_assessment, missing_context, wrong_interpretation, hallucination, other)
- `issueDescription`: Descripción detallada del problema
- `affectedCriteria`: Array de criterios afectados
- `priority`: Prioridad del reporte (low, medium, high, critical)
- `status`: Estado del reporte (pending, under_review, resolved, dismissed)
- `originalAIResult`: Resultado original de la IA (para análisis posterior)
- `teacherOverride`: Corrección del docente (si existe)

**Índices**: Optimizados para consultas por curso, docente, estado y tipo de error.

#### Endpoints API

##### Para Docentes:

1. **POST `/api/ai-feedback-reports`**

   - Crea un nuevo reporte
   - Requiere: materialId, courseId, issueType, issueDescription
   - Valida que el docente tenga acceso al curso

2. **GET `/api/ai-feedback-reports/my-reports`**

   - Obtiene reportes del docente autenticado
   - Query params: status, courseId, limit, skip
   - Retorna lista paginada con populate de curso

3. **GET `/api/ai-feedback-reports/:reportId`**

   - Obtiene detalles de un reporte específico
   - Verifica permisos (solo el reportador o admin)

4. **PATCH `/api/ai-feedback-reports/:reportId`**

   - Actualiza un reporte existente
   - Docentes pueden editar: issueDescription, affectedCriteria, expectedResult, tags
   - Admins pueden editar campos adicionales: status, priority, adminNotes, resolution

5. **DELETE `/api/ai-feedback-reports/:reportId`**

   - Soft delete: marca como "dismissed" en lugar de eliminar
   - Solo el reportador o admin

6. **GET `/api/ai-feedback-reports/stats/summary`**
   - Estadísticas de reportes
   - Para docentes: solo sus reportes
   - Para admins: todos los reportes del sistema

##### Para Administradores (futuro):

7. **GET `/api/ai-feedback-reports`**
   - Lista todos los reportes (admin only)
   - Múltiples filtros: status, issueType, priority, courseId, reportedBy
   - Incluye estadísticas agregadas

### Frontend (Client)

#### Componente Principal: `ReportAIErrorModal`

**Ubicación**: `client/src/components/ReportAIErrorModal.tsx`

**Props**:

- `isOpen`: Control de visibilidad
- `onClose`: Callback al cerrar
- `material`: Material evaluado (incluye aiResult, teacherOverride, etc)
- `courseId`: ID del curso
- `onReportSubmitted`: Callback opcional tras envío exitoso

**Características**:

- Selector de tipo de problema (6 opciones)
- Selector de prioridad visual (4 niveles con colores)
- Textarea para descripción (max 2000 chars)
- Selección múltiple de criterios afectados
- Campo opcional para resultado esperado
- Validación de campos requeridos
- Feedback de error/éxito

#### Componente de Visualización: `MyAIReports`

**Ubicación**: `client/src/components/MyAIReports.tsx`

**Características**:

- Panel de estadísticas (totales, pendientes, resueltos, en revisión)
- Filtro por estado
- Lista de reportes con:
  - Badges de estado y prioridad con colores
  - Información del curso y evaluación
  - Fecha de creación
  - Descripción completa
- Manejo de estados vacíos
- Loading states

#### Integración en TeacherPanel

**Ubicación**: `client/src/pages/TeacherPanel.tsx`

**Cambios realizados**:

1. Import del componente `ReportAIErrorModal`
2. Nuevo estado: `reportAIModalOpen`
3. Botón "Reportar error de IA" junto a "Editar nota/feedback" (color rojo)
4. Modal renderizado al final del componente

## Flujo de Uso

### Para Docentes:

1. **Crear Reporte**:

   - El docente revisa un análisis de IA en el modal de análisis
   - Si encuentra un error, hace clic en "Reportar error de IA"
   - Se abre el modal de reporte
   - Completa: tipo de problema, prioridad, descripción, criterios afectados (opcional)
   - Envía el reporte
   - Recibe confirmación visual

2. **Ver Reportes**:
   - Puede integrar `<MyAIReports />` en una sección del TeacherPanel
   - Ve estadísticas resumen
   - Filtra por estado
   - Ve detalles de cada reporte

### Para Administradores (preparado para implementación futura):

1. **Dashboard de Reportes**:

   - Endpoint `/api/ai-feedback-reports` ya implementado
   - Puede filtrar por múltiples criterios
   - Ve reportes de todos los docentes
   - Estadísticas agregadas incluidas

2. **Gestión de Reportes**:

   - Puede cambiar status: pending → under_review → resolved/dismissed
   - Puede agregar notas de administrador
   - Puede agregar resolución
   - Timestamps automáticos de revisión

3. **Análisis de Patrones**:
   - Los datos están indexados para análisis eficiente
   - Puede agrupar por tipo de error, prioridad, curso
   - `originalAIResult` guardado para comparación
   - Útil para identificar debilidades del modelo

## Tipos de Errores Soportados

1. **incorrect_score**: La nota final calculada es incorrecta
2. **incorrect_criteria_assessment**: Evaluación errónea de uno o más criterios
3. **missing_context**: La IA no consideró información importante del trabajo
4. **wrong_interpretation**: Interpretó mal el contenido o intención
5. **hallucination**: Inventó información que no está en el trabajo
6. **other**: Otros tipos de error

## Niveles de Prioridad

- **low** (verde): Error menor, no crítico
- **medium** (naranja): Error moderado, requiere atención
- **high** (rojo): Error importante, afecta significativamente la evaluación
- **critical** (rojo oscuro): Error grave, requiere acción inmediata

## Estados de Reporte

- **pending**: Recién creado, esperando revisión
- **under_review**: Siendo revisado por administrador
- **resolved**: Resuelto, con notas de resolución
- **dismissed**: Desestimado (no procede o duplicado)

## Próximos Pasos para Panel de Administrador

1. **Crear vista AdminPanel** con:

   - Tabla de reportes con filtros avanzados
   - Modal de detalles de reporte
   - Formulario de resolución
   - Estadísticas y gráficos

2. **Características sugeridas**:

   - Búsqueda por docente, curso, fechas
   - Exportar reportes a CSV
   - Dashboard con métricas:
     - Tipos de error más comunes
     - Cursos con más reportes
     - Tendencias temporales
   - Sistema de notificaciones para docentes cuando sus reportes sean resueltos

3. **Mejoras futuras**:
   - Integración con sistema de mejora del modelo
   - Reportes automáticos de patrones detectados
   - Comparación antes/después de correcciones del modelo
   - Rating de utilidad de reportes

## Seguridad

- Todos los endpoints requieren autenticación JWT
- Validación de permisos por rol (Docente/Administrador)
- Docentes solo pueden ver/editar sus propios reportes
- Admins tienen acceso completo
- Soft delete para mantener historial
- Validación de longitud de campos (issueDescription max 2000 chars)

## Rendimiento

- Índices MongoDB optimizados para consultas frecuentes
- Paginación en listados (limit/skip)
- Populate selectivo (solo campos necesarios)
- Aggregation pipeline para estadísticas

## Testing Recomendado

1. **Backend**:

   - Crear reporte válido
   - Intentar crear reporte sin permisos
   - Actualizar reporte propio
   - Intentar actualizar reporte ajeno
   - Filtrado y paginación
   - Estadísticas correctas

2. **Frontend**:
   - Modal abre/cierra correctamente
   - Validación de campos funciona
   - Envío exitoso y manejo de errores
   - Lista se actualiza después de crear reporte
   - Filtros funcionan correctamente
   - Responsive en diferentes tamaños
