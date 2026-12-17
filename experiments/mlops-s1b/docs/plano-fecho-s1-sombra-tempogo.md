# Plano — Fechar S1 → Sombra TempoGo → P5

Data: 2026-11-26.  
Estado: **ATIVO — iniciar pelo fecho S1.**  
Alinha: [CRITERIOS.md](../../vision-spike/CRITERIOS.md), [plano-detector-painel-tempogo.md](plano-detector-painel-tempogo.md), [doc/59](../../../doc/59-mlops-visual-cvat-clearml.md), [contrato P4](contrato-worker-sombra-p4.md).

## Decisão de caminho

1. **Fechar S1** com métricas de cruzamento (Go / Revisar / No-go).  
2. Só depois integrar **sombra no TempoGo** e **P5 Super Admin**.  
3. **Vídeos gravados** permanecem como regressão contínua (não substituídos por live).  
4. **Live / câmara telemóvel** fica fora deste plano (fase S8 / MediaMTX).

Princípios: sem Wiclax; sem monólito até go; Gradio = ensaio; worker = candidatos.

---

## Parte A — Fechar S1 (agora)

### Objectivo
Ter `metrics.json` medido no protocolo CRITERIOS para o pipeline **video-bib-detector** (FRCNN + Paddle + tracker), no vídeo autorizado.

### Entradas
| Item | Caminho |
|---|---|
| Vídeo | `D:\tempogo-mlops\evidence\s1-real\demo\uploads\3m corrida teste.mp4` (e futuros em pasta de regressão) |
| GT cruzamentos | `D:\tempogo-vision-spike\ground_truth\cruzamentos.jsonl` |
| Manifesto | `D:\tempogo-mlops\manifests\bib_detector_frcnn_mobilenet.manifest.json` |

Formato GT (obrigatório):

```json
{"crossing_id":"gt-001","bib":"1506","crossing_at_ms":18320,"notes":"opcional"}
```

- `bib` sempre **string**  
- `crossing_at_ms` desde o início do ficheiro  
- Mínimo recomendado: ≥ 30 cruzamentos (ideal ≥ 50)  
- GT **independente** da IA (humano / CVAT); não “corrigir” pelo OCR

### Trabalho A

| ID | Tarefa | Saída |
|---|---|---|
| **A1** | Gerar / validar `cruzamentos.jsonl` (CVAT frames → tempos + revisão humana) | GT em D: |
| **A2** | Correr pipeline bib-detector (ou shadow_worker) no vídeo | predições + overlay |
| **A3** | Avaliar exact-match, recall, CER, erros temporais (±1000 ms) | `metrics.json` |
| **A4** | Actualizar `doc/58` + relatório de fecho S1 | Decisão Go / Revisar / No-go |

### Limiares (CRITERIOS)

| Decisão | Condição |
|---|---|
| **Go S2 / sombra TempoGo** | exact-match ≥ 0,80 **e** recall ≥ 0,85 **e** taxa revisão estimada ≤ 0,25 |
| **Revisar S1** | Abaixo do go, mas erros corrigíveis (dados/câmera/ROI) |
| **No-go** | exact-match < 0,50 ou recall < 0,60 |

### Pasta de regressão (vídeos gravados)

```text
D:\tempogo-mlops\evidence\s1-real\regression-videos\
  README.md          # lista + data + notas de qualidade
  <nome>.mp4         # cópias ou links para testes futuros
```

Manter os MP4 usados no painel; cada fecho S1 / piloto aponta para esta lista.

---

## Parte B — Sombra TempoGo (após Go S1)

Objectivo: testes de **marcação de números** no domínio TempoGo **sem** substituir captura manual.

| ID | Bloco | Entrega |
|---|---|---|
| **T0** | Go técnico escrito | Relatório S1 = Go |
| **T1** | Contrato na API de teste | Mesmo schema `bib_candidate` (P4) |
| **T2** | Worker no domínio de teste | Vídeo de evento-teste → candidatos persistidos |
| **T3** | UI mínima de revisão | Lista bib/t_ms/conf; certo/errado |
| **T4** | **P5** catálogo Super Admin | Ver secção abaixo |
| **T5** | Piloto sombra | N vídeos gravados; relatório piloto |

---

## Parte C — O que é o P5

**P5 = Super Admin: catálogo e publicação de modelos** (doc 59 / S6a).

| Faz | Não faz |
|---|---|
| Listar modelos + manifesto (hash, dataset, métricas, licença) | Anotar peitos (CVAT) |
| Aprovar / rejeitar versão | Treinar (ClearML) |
| Worker só consome versão **aprovada** | OCR no browser / Gradio em produção |
| Links CVAT/ClearML | Wiclax / automação de cronometragem |

Sem P5, o worker de ensaio aponta para pasta local; com P5, a autoridade de “qual modelo está activo” passa a ser o TempoGo.

---

## Ordem de execução

```
A1 cruzamentos.jsonl
 → A2 inferência bib-detector
 → A3 metrics.json
 → A4 decisão Go/Revisar/No-go
      ↓ Go
 T1–T3 sombra teste → T4 P5 → T5 piloto (vídeos gravados)
      ↓ depois
 Live / RTSP / MediaMTX (S8) — fora deste plano
```

## Fora de âmbito (ainda)

- Câmara do telemóvel ao vivo  
- Upload opcional no produto (gravações ficam para regressão)  
- Wiclax / observations oficiais  
- Ultralytics/AGPL sem aprovação  

## Critério de “fechou correctamente” esta fase

1. `cruzamentos.jsonl` real + `metrics.json` medidos  
2. Decisão S1 registada em relatório  
3. Se Go: plano B (T1+) pronto a implementar no repo TempoGo  
4. Pasta de vídeos de regressão documentada  

## Próxima acção imediata

**A1–A4 feitos (ciclo 26/11):** decisão **Revisar S1** — ver [relatorio-fecho-s1-2026-11-26.md](relatorio-fecho-s1-2026-11-26.md).

**Plano de evolução (sprints, aguarda aprovação):**  
→ [plano-sprints-sombra-tempogo.md](plano-sprints-sombra-tempogo.md)

Não iniciar construção no monólito até OK explícito nesse documento.
