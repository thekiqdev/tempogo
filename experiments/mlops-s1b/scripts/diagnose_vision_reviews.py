"""
Sprint D1 — Diagnóstico de revisões de visão sombra.

Lê export CSV/JSONL da aba Visão (ou CSV com coluna error_code etiquetada)
e escreve um resumo markdown + JSON em D:\\tempogo-mlops\\evidence\\diagnostics\\

  D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe `
    C:\\CURSOR\\cronocheckpoint\\experiments\\mlops-s1b\\scripts\\diagnose_vision_reviews.py `
    --input "D:\\path\\vision-shadow-export.csv"

  # só estatísticas automáticas (sem etiquetas manuais):
  ... --input export.csv
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_OUT = Path(r"D:\tempogo-mlops\evidence\diagnostics")

TAXONOMY = {
    "CORRECT",
    "OCR_DIGIT",
    "FALSE_BIB",
    "WRONG_ATHLETE",
    "OCCLUSION",
    "BLUR_MOTION",
    "DUP_NOISE",
    "OTHER",
}


def load_rows(path: Path) -> list[dict]:
    text = path.read_text(encoding="utf-8-sig")
    if path.suffix.lower() == ".jsonl":
        rows = []
        for line in text.splitlines():
            line = line.strip()
            if line:
                rows.append(json.loads(line))
        return rows
    reader = csv.DictReader(text.splitlines())
    return list(reader)


def auto_label(row: dict) -> str:
    status = str(row.get("status") or "").lower()
    bib = str(row.get("bib") or "")
    reviewed = str(row.get("reviewed_bib") or "").strip()
    err = str(row.get("error_code") or row.get("error") or "").strip().upper()
    if err in TAXONOMY:
        return err
    if status == "accepted" and reviewed and reviewed != bib:
        return "OCR_DIGIT"  # hipótese automática — confirmar na amostra
    if status == "accepted":
        return "CORRECT"
    if status == "rejected":
        return "OTHER"  # precisa etiqueta manual
    if status == "suggested":
        return "DUP_NOISE" if False else "PENDING"
    return "OTHER"


def analyze(rows: list[dict]) -> dict:
    by_status: Counter[str] = Counter()
    by_label: Counter[str] = Counter()
    by_bib: Counter[str] = Counter()
    corrected_pairs: Counter[str] = Counter()
    rejected_bibs: Counter[str] = Counter()
    needs_manual: list[dict] = []

    for row in rows:
        status = str(row.get("status") or "")
        by_status[status] += 1
        bib = str(row.get("effective_bib") or row.get("bib") or "")
        by_bib[bib] += 1
        label = auto_label(row)
        by_label[label] += 1
        reviewed = str(row.get("reviewed_bib") or "").strip()
        if status == "accepted" and reviewed and reviewed != str(row.get("bib") or ""):
            corrected_pairs[f"{row.get('bib')}→{reviewed}"] += 1
        if status == "rejected":
            rejected_bibs[bib] += 1
            if label in {"OTHER", "PENDING"} or not str(row.get("error_code") or "").strip():
                needs_manual.append(
                    {
                        "id": row.get("id"),
                        "bib": bib,
                        "t_ms": row.get("t_ms"),
                        "conf": row.get("conf"),
                        "track_id": row.get("track_id"),
                        "video_ref": row.get("video_ref"),
                    }
                )

    # concentração: mesmos bibs dominam?
    top_bibs = by_bib.most_common(10)
    total = max(1, len(rows))
    return {
        "n_rows": len(rows),
        "by_status": dict(by_status),
        "by_label": dict(by_label),
        "top_bibs": top_bibs,
        "corrected_pairs": corrected_pairs.most_common(20),
        "rejected_bibs": rejected_bibs.most_common(20),
        "needs_manual_n": len(needs_manual),
        "needs_manual_sample": needs_manual[:30],
        "top_bib_share": round(100.0 * (top_bibs[0][1] / total), 1) if top_bibs else 0.0,
    }


def to_markdown(summary: dict, source: Path) -> str:
    lines = [
        f"# Diagnóstico revisões visão — {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}",
        "",
        f"Fonte: `{source}`",
        f"Linhas: **{summary['n_rows']}**",
        "",
        "## Por estado",
        "",
        "| Status | N |",
        "|---|---:|",
    ]
    for k, v in sorted(summary["by_status"].items(), key=lambda x: (-x[1], x[0])):
        lines.append(f"| {k or '—'} | {v} |")
    lines += [
        "",
        "## Por etiqueta (auto + error_code)",
        "",
        "| Código | N |",
        "|---|---:|",
    ]
    for k, v in sorted(summary["by_label"].items(), key=lambda x: (-x[1], x[0])):
        lines.append(f"| `{k}` | {v} |")
    lines += [
        "",
        "## Top bibs no export",
        "",
        "| Bib | N |",
        "|---|---:|",
    ]
    for bib, n in summary["top_bibs"]:
        lines.append(f"| {bib or '—'} | {n} |")
    if summary["corrected_pairs"]:
        lines += ["", "## Correcções (bib→reviewed_bib)", "", "| Par | N |", "|---|---:|"]
        for pair, n in summary["corrected_pairs"]:
            lines.append(f"| `{pair}` | {n} |")
    if summary["rejected_bibs"]:
        lines += ["", "## Rejeitados por bib", "", "| Bib | N |", "|---|---:|"]
        for bib, n in summary["rejected_bibs"]:
            lines.append(f"| {bib or '—'} | {n} |")
    lines += [
        "",
        f"## Etiquetagem manual pendente: **{summary['needs_manual_n']}** rejeitados sem `error_code`",
        "",
        "Taxonomia: `experiments/mlops-s1b/docs/taxonomia-erros-visao-sombra.md`",
        "",
        "### Prioridade sugerida",
        "",
    ]
    labels = summary["by_label"]
    if labels.get("OCR_DIGIT"):
        lines.append("- Há correcções de dígito → priorizar OCR / confusão de dígitos (D2 dados de crops).")
    if labels.get("FALSE_BIB") or labels.get("OTHER"):
        lines.append("- Há rejeitados sem etiqueta clara → completar amostra manual antes de retreinar.")
    if summary["top_bib_share"] >= 40:
        lines.append(
            f"- Bib dominante ~{summary['top_bib_share']}% das linhas → normal em vídeo curto; usar vista agrupada."
        )
    if not summary["rejected_bibs"] and not summary["corrected_pairs"]:
        lines.append(
            "- Sem rejeitados/corrigidos no export → qualidade aparente boa **neste vídeo**, ou amostra enviesada (só aceites). Rejeitar de propósito 1–2 erros se os houver."
        )
    lines.append("")
    return "\n".join(lines)


def main() -> int:
    p = argparse.ArgumentParser(description="D1 — diagnóstico de revisões sombra")
    p.add_argument("--input", type=Path, required=True, help="CSV ou JSONL exportado da Visão")
    p.add_argument("--out-dir", type=Path, default=DEFAULT_OUT)
    args = p.parse_args()
    if not args.input.is_file():
        raise SystemExit(f"Ficheiro não encontrado: {args.input}")
    rows = load_rows(args.input)
    summary = analyze(rows)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    json_path = args.out_dir / f"reviews_diag_{stamp}.json"
    md_path = args.out_dir / f"reviews_diag_{stamp}.md"
    json_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    md_path.write_text(to_markdown(summary, args.input), encoding="utf-8")
    print(json.dumps({"ok": True, "json": str(json_path), "md": str(md_path), **{k: summary[k] for k in ('n_rows', 'by_status', 'by_label', 'needs_manual_n')}}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
