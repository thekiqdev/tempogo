# Fluxo visual CVAT → ClearML

Operação rotineira **sem terminal**, exceto Agent já instalado em background.

1. **Importar** imagens/vídeo no CVAT (UI).
2. **Anotar** caixas `bib` + atributo `number` ([guia](guia-anotacao-peito.md)).
3. **Revisar/corrigir** no CVAT.
4. **Exportar** COCO 1.0 (UI) para pasta de download; mover/copiar para `D:\tempogo-mlops\datasets\exports\<nome>\` (ou usar “Export” + script único “Registrar dataset” no Agent).
5. Job ClearML pré-configurado **validate_and_publish_dataset** (Agent):
   - roda `validate_coco_bib.py`;
   - cria versão ClearML Data;
   - registra hash e contagem de imagens.
6. Na UI ClearML: clonar experimento template **train_bib_from_dataset** (consome ClearML Data versionado), ajustar `dataset_id`/`dataset_name` se preciso, **Enqueue** na fila do Agent. Ver [treino-pela-ui-clearml.md](treino-pela-ui-clearml.md).
7. Acompanhar métricas/logs na UI.
8. Ao terminar: artefato (`.pt` / `.onnx`) + `manifest.json` em `D:\tempogo-mlops\manifests\` e no model registry ClearML.

O script de validação/treino é executado **pelo Agent**, não exige digitar comandos a cada ciclo. Instalação inicial do Agent é única (S1b).
