#!/usr/bin/env python3
"""Valida export COCO de peitos: number string, regex, zeros, bbox."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

BIB_RE = re.compile(r"^[0-9]{1,8}$")


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("annotations", type=Path)
    p.add_argument("--images-dir", type=Path, default=None)
    args = p.parse_args()
    data = json.loads(args.annotations.read_text(encoding="utf-8"))
    errors: list[str] = []
    for ann in data.get("annotations", []):
        attrs = ann.get("attributes") or {}
        # CVAT COCO às vezes põe attributes em formats diferentes
        number = attrs.get("number") or attrs.get("bib") or ann.get("number")
        if number is None:
            # alguns exports usam category name; exigir atributo explícito
            errors.append(f"ann {ann.get('id')}: sem attributes.number")
            continue
        if not isinstance(number, str):
            errors.append(f"ann {ann.get('id')}: number deve ser string, veio {type(number)}")
            continue
        if not BIB_RE.fullmatch(number):
            errors.append(f"ann {ann.get('id')}: number inválido '{number}'")
        bbox = ann.get("bbox")
        if not bbox or len(bbox) != 4 or bbox[2] <= 0 or bbox[3] <= 0:
            errors.append(f"ann {ann.get('id')}: bbox inválido")
    if args.images_dir:
        names = {im["file_name"] for im in data.get("images", [])}
        for name in names:
            if not (args.images_dir / name).is_file():
                errors.append(f"imagem ausente: {name}")
    if errors:
        print("INVALID")
        for e in errors[:50]:
            print(e)
        if len(errors) > 50:
            print(f"... +{len(errors) - 50}")
        return 1
    print(
        json.dumps(
            {
                "ok": True,
                "images": len(data.get("images", [])),
                "annotations": len(data.get("annotations", [])),
            },
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
