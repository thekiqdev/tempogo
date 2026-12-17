# Sprint C1 — Enviar vídeo na Visão (sem PowerShell)

Data: 2026-11-30.  
Playbook: [playbook-etapa-c-sprints.md](playbook-etapa-c-sprints.md).  
Estado: **implementado — aguarda checklist de testes do operador**.

---

## Resumo

### O que entrou
- Secção **Enviar vídeo (sombra)** na aba Visão
- Envio por **caminho local** no servidor (recomendado no ensaio)
- Envio por **upload** de ficheiro
- Job em fundo: token temporário + `shadow_publish` → candidatos na API
- Lista dos últimos jobs (estado, erro, log curto) + polling automático

### O que ficou de fora
- Gradio → evento (C2)
- Reenvio de JSONL pela UI (C3)
- Fila persistente / multi-máquina (só processo local na API)

### Código
- `apps/api/src/vision-shadow-jobs.ts`
- `apps/api/src/vision-shadow.ts` (rotas jobs)
- `apps/api/src/app.ts` (multipart + timeout)
- `apps/web/src/vision-shadow-panel.tsx` / `api.ts`

### Config opcional (`.env`)
```
VISION_PYTHON_EXE=D:\tempogo-vision-spike\.venv\Scripts\python.exe
VISION_SPIKE_PYTHONPATH=C:\CURSOR\cronocheckpoint\experiments\vision-spike\src
VISION_UPLOAD_DIR=D:\tempogo-mlops\evidence\uploads
VISION_API_BASE=http://127.0.0.1:3001
```
(Defaults iguais aos caminhos de ensaio se omitidos.)

---

## Testes (gate)

| # | Teste | OK? |
|---|---|---|
| T1 | Sombra ligada → secção Enviar vídeo habilitada | [ ] |
| T2 | Sombra desligada → botões desabilitados / API 409 | [ ] |
| T3 | **Enviar caminho** com vídeo de regressão inicia job | [ ] |
| T4 | Job passa queued → running → succeeded | [ ] |
| T5 | Após succeeded, candidatos novos / Actualizar mostra dados | [ ] |
| T6 | Job aparece na tabela com estado | [ ] |
| T7 | Caminho inválido → erro claro (422) | [ ] |
| T8 | **Upload** de MP4 pequeno inicia job (se testado) | [ ] |
| T9 | Token temporário do job é revogado no fim (lista de tokens) | [ ] |
| T10 | Nada vai para observations / Wiclax | [ ] |

Notas do operador:

```
(preencher após o ensaio)
```

---

## Próxima etapa

**Sprint C2 — Gradio ligado ao evento** (opcional)  
ou **C3 — reenvio JSONL pela UI**, se o upload/caminho já cobrir o fluxo diário.

Recomendação: validar C1 no vídeo de regressão com `--max-frames` baixo (ex. 8–40); se OK, decidir C2 vs saltar para Etapa D.

---

## Como validar agora

1. Reiniciar API (multipart + rotas novas) se o `tsx --watch` não tiver apanhado  
2. Evento → Visão → **Ligar sombra**  
3. Checkpoint seleccionado → **Enviar caminho** (path pré-preenchido)  
4. Esperar succeeded → **Actualizar** candidatos  
5. Preencher T1–T10  
