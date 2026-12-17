# Licenças — S1b

| Componente | Licença | Uso S1b |
|---|---|---|
| CVAT Community | MIT | Anotação self-hosted |
| ClearML Server | SSPL 1.0 | Apenas rede local / operação interna TempoGo |
| ClearML SDK / Agent | Apache-2.0 | Instrumentação e Agent GPU |
| PyTorch | BSD-style | Treino |
| ONNX / ONNX Runtime | MIT | Exportação / inferência futura |
| Ultralytics | AGPL-3.0 (linha atual) | **Não instalar** sem aprovação |

SSPL: não expor o ClearML Server como serviço multi-tenant a clientes do SaaS TempoGo sem parecer jurídico. Nesta S1b o bind é `127.0.0.1`.
