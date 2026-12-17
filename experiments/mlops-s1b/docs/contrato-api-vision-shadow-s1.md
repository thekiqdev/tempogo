# Contrato API — Vision Shadow (Sprint 1)

Alinha: [contrato-worker-sombra-p4.md](contrato-worker-sombra-p4.md), [plano-sprints-sombra-tempogo.md](plano-sprints-sombra-tempogo.md).  
Migration: `apps/api/migrations/022_vision_shadow.sql`.

## Princípios

- Candidatos em `app.vision_candidates` — **nunca** `app.observations`
- Wiclax / captura manual intactos
- Flag por evento: `events.vision_shadow_enabled` (default `false`)
- Auth worker: `Authorization: Bearer <token 64 hex>` (credencial de máquina)

## Credencial de worker (org admin, sessão `cc_session`)

```http
POST /api/v1/vision/worker-credentials
{ "label": "ensaio-local" }
→ { "id", "label", "token", "note" }
```

```http
GET /api/v1/vision/worker-credentials
POST /api/v1/vision/worker-credentials/:id/revoke
```

## Flag sombra no evento

```http
POST /api/v1/events/:eventId/vision-shadow
{ "enabled": true }
```

## Ingestão (worker)

```http
POST /api/v1/vision/shadow/events/:eventId/candidates
Authorization: Bearer <token>
Content-Type: application/json

{
  "candidates": [
    {
      "client_event_id": "uuid",
      "checkpoint_id": "uuid",
      "bib": "1506",
      "t_ms": 4120.0,
      "conf": 0.91,
      "box": [120, 340, 210, 420],
      "track_id": 7,
      "frame": 42,
      "det_score": 0.95,
      "held": false,
      "locked": true,
      "model_version": "bib-detector-frcnn-mobilenet",
      "artifact_sha256": "optional-64-hex",
      "video_ref": "3m corrida teste.mp4"
    }
  ]
}
```

Respostas:
- `201` se inseriu ≥1  
- `200` se só replay idempotente  
- `409 VISION_SHADOW_DISABLED` se flag off  
- `409 IDEMPOTENCY_CONFLICT` se mesmo `client_event_id` com payload diferente  
- `401` sem token válido  

## Leitura (org admin)

```http
GET /api/v1/vision/shadow/events/:eventId/candidates
```

## Mapeamento P4 → API

| P4 `bib_candidate` | API |
|---|---|
| bib, t_ms, conf, box, track_id | iguais |
| model_version / artifact_sha256 | iguais |
| run_id / video | `video_ref` (+ `client_event_id` novo por candidato) |
| mode=shadow | implícito na rota + coluna status `suggested` |
