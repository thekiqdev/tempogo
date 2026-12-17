$ErrorActionPreference = "Stop"
$Stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$Dest = "D:\tempogo-mlops\backups\backup-$Stamp"
New-Item -ItemType Directory -Force -Path $Dest | Out-Null

foreach ($p in @(
  "D:\tempogo-mlops\datasets",
  "D:\tempogo-mlops\models",
  "D:\tempogo-mlops\manifests",
  "D:\tempogo-mlops\clearml\data"
)) {
  if (Test-Path $p) {
    $name = Split-Path $p -Leaf
    Write-Host "Copiando $p ..."
    Copy-Item -Recurse -Force $p (Join-Path $Dest $name)
  }
}

Write-Host "Backup em $Dest"
Write-Host "Para volumes nomeados Docker restantes: docker run --rm -v NOME:/v -v ${Dest}:/backup alpine tar czf /backup/NOME.tgz -C /v ."
