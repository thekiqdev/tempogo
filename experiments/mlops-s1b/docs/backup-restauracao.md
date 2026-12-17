# Backup e restauração — volumes S1b

## O que guardar

| Caminho | Conteúdo |
|---|---|
| `D:\tempogo-mlops\backups\` | Arquivos `.tgz` / dumps |
| Volumes Docker CVAT | mídia e DB de anotação |
| Volumes ClearML | Mongo/ES/files (via compose) |
| `D:\tempogo-mlops\datasets\` | exports e versões |
| `D:\tempogo-mlops\manifests\` | manifestos de modelo |

## Backup (com stacks no ar ou parados)

```powershell
powershell -File experiments\mlops-s1b\scripts\backup_volumes.ps1
```

O script copia bind mounts conhecidos e, se os containers existirem, executa `docker compose` / `docker run` de dump onde aplicável. Guardar o artefato fora da máquina de ensaio quando houver dados reais de corredores.

## Restauração

1. Parar stacks (`scripts/stop_all.ps1`).
2. Restaurar pastas sob `D:\tempogo-mlops\`.
3. Subir novamente (`01` / `02`).
4. Validar login CVAT e ClearML e abrir um projeto/experimento conhecido.

## Atualização

- CVAT: seguir guia oficial (git pull da tag pinada + `docker compose pull && up -d`); backup antes.
- ClearML Server: mesma regra na pasta `D:\tempogo-mlops\clearml`.
- Não atualizar automaticamente em dia de prova / anotações em andamento.

## Recuperação de desastre

Se o VHDX Docker em `D:\Docker` corromper: reinstalar Docker Desktop apontando ao mesmo path se o arquivo existir; caso contrário restaurar backup de volumes + re-pull das imagens pinadas no relatório S1b.
