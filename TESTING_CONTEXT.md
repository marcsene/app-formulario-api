Context extraction and approval - quick testing

This file documents quick manual tests you can run locally to exercise the new Context Extract + Approve + Final Evaluation flow implemented in the server and TeacherPanel UI.

Prerequisites

- Server running at http://localhost:4000
- Valid teacher JWT token stored in localStorage (for UI) or available for API calls
- If you don't have a Gemini API key for real calls, set GEMINI_API_URL=http://localhost:4000/api/mock/generate in the server env to use the local mock.

Endpoints

1. Extract context (step 1)
   POST /api/courses/:courseId/materials/:index/context

- Description: Runs a short deterministic prompt that returns structured JSON with detectedCriteria, evidenceMap, rubricSummary and confidence. Result is saved to material.aiResult.context.

Example (PowerShell - Invoke-RestMethod):
$token = '<TOKEN>'
$headers = @{ Authorization = "Bearer $token" }
Invoke-RestMethod -Method Post -Uri "http://localhost:4000/api/courses/<COURSE_ID>/materials/<INDEX>/context" -Headers $headers -Body (@{}) -ContentType 'application/json'

Example (curl):
curl -X POST \
 -H "Authorization: Bearer <TOKEN>" \
 -H "Content-Type: application/json" \
 http://localhost:4000/api/courses/<COURSE_ID>/materials/<INDEX>/context

Expected response shape:
{
"ok": true,
"context": {
"ok": true,
"status": 200,
"body": { /_ raw AI client body _/ },
"parsed": {
"detectedCriteria": [ { "code": "IL 1.1", "fullName": "IL 1.1 - ...", "evidence": ["fragmento 1"] } ],
"evidenceMap": { "IL 1.1": ["fragmento 1"] },
"rubricSummary": "...",
"confidence": 0.85
},
"raw": { "rawText": "...", "rawCandidates": [...] },
"promptUsed": "...",
"by": "<userId>",
"analyzedAt": "..."
}
}

2. Approve context (step 2)
   POST /api/courses/:courseId/materials/:index/context/approve

- Description: Save a teacher-approved context into material.aiResult.contextApproved. If body.context is omitted, the endpoint will use the last extracted context (material.aiResult.context.parsed).

Example (PowerShell) - approve extracted context:
Invoke-RestMethod -Method Post -Uri "http://localhost:4000/api/courses/<COURSE_ID>/materials/<INDEX>/context/approve" -Headers $headers -Body (@{}) -ContentType 'application/json'

Example (PowerShell) - approve edited context (send JSON body):
$ctx = @{ detectedCriteria = @(); evidenceMap = @{}; rubricSummary = 'Resumen'; confidence = 0.9 }
Invoke-RestMethod -Method Post -Uri "http://localhost:4000/api/courses/<COURSE_ID>/materials/<INDEX>/context/approve" -Headers $headers -Body (ConvertTo-Json @{ context = $ctx }) -ContentType 'application/json'

Expected response shape:
{ "ok": true, "contextApproved": { "by": "<userId>", "approvedAt": "...", "source": "extracted|teacher_edited", "context": { /_ approved context _/ } } }

3. Start final evaluation (uses approved context if present)
   POST /api/courses/:courseId/materials/:index/analyze

- Description: Triggers the full evaluation. If `material.aiResult.contextApproved` exists, the server includes it in the prompt so the final evaluation uses the teacher-approved context as source of truth.

Example (PowerShell):
Invoke-RestMethod -Method Post -Uri "http://localhost:4000/api/courses/<COURSE_ID>/materials/<INDEX>/analyze" -Headers $headers -Body (@{}) -ContentType 'application/json'

Notes and tips

- Use the UI: open TeacherPanel, History tab, click "Ver análisis" for a material, then use "Extraer contexto", optionally edit the JSON in the editor, click "Aprobar", then "Iniciar evaluación final".
- If you want to test without an external LLM, set GEMINI_API_URL env to point to the built-in mock (see server's /api/mock/generate). Example: in .env or process env: GEMINI_API_URL=http://localhost:4000/api/mock/generate
- The server saves raw outputs under material.aiResult.context.raw so you can inspect and re-run parsing if needed.

If you want, I can also:

- Add a small automated test script (Node or PowerShell) that exercises the three endpoints against the mock server.
- Commit & push these changes (I will do that next if you want).
