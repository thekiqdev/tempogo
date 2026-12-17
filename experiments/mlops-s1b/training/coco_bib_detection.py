"""Dataset COCO (CVAT) → alvos torchvision detection (classe única: bib)."""

from __future__ import annotations

import json
import random
from pathlib import Path

import torch
from PIL import Image
from torch.utils.data import Dataset


def find_coco_files(export_dir: Path) -> tuple[Path, Path]:
    export_dir = export_dir.resolve()
    anns = list(export_dir.rglob("instances_default.json")) + list(
        export_dir.rglob("instances_Train.json")
    )
    if not anns:
        raise FileNotFoundError(f"Sem annotations COCO em {export_dir}")
    ann = anns[0]
    for rel in ("images/default", "images", "../images/default", "../images"):
        img = (ann.parent / rel).resolve()
        if img.is_dir():
            return ann, img
    raise FileNotFoundError(f"Sem pasta images junto a {ann}")


class CocoBibDetectionDataset(Dataset):
    """Uma classe positiva (bib=1); fundo implícito."""

    def __init__(self, export_dir: Path, image_ids: list[int] | None = None) -> None:
        self.ann_path, self.images_dir = find_coco_files(export_dir)
        data = json.loads(self.ann_path.read_text(encoding="utf-8"))
        self.images = {im["id"]: im for im in data["images"]}
        self.anns_by_image: dict[int, list] = {}
        for a in data["annotations"]:
            self.anns_by_image.setdefault(a["image_id"], []).append(a)
        ids = sorted(self.images.keys())
        if image_ids is not None:
            ids = [i for i in ids if i in set(image_ids)]
        # só imagens com pelo menos uma caixa
        self.ids = [i for i in ids if self.anns_by_image.get(i)]

    def __len__(self) -> int:
        return len(self.ids)

    def _resolve(self, file_name: str) -> Path:
        p = self.images_dir / Path(file_name).name
        if p.is_file():
            return p
        return self.images_dir / file_name

    def __getitem__(self, idx: int):
        image_id = self.ids[idx]
        meta = self.images[image_id]
        path = self._resolve(meta["file_name"])
        img = Image.open(path).convert("RGB")
        boxes = []
        labels = []
        for a in self.anns_by_image[image_id]:
            x, y, w, h = a["bbox"]
            x1, y1 = x + max(1.0, w), y + max(1.0, h)
            boxes.append([x, y, x1, y1])
            labels.append(1)  # bib
        boxes_t = torch.tensor(boxes, dtype=torch.float32)
        labels_t = torch.tensor(labels, dtype=torch.int64)
        target = {
            "boxes": boxes_t,
            "labels": labels_t,
            "image_id": torch.tensor([image_id]),
            "area": (boxes_t[:, 2] - boxes_t[:, 0]) * (boxes_t[:, 3] - boxes_t[:, 1]),
            "iscrowd": torch.zeros((len(boxes),), dtype=torch.int64),
        }
        # to tensor CHW float 0-1
        import torchvision.transforms.functional as F

        tensor = F.to_tensor(img)
        return tensor, target


def split_ids(export_dir: Path, val_ratio: float = 0.2, seed: int = 42) -> tuple[list[int], list[int]]:
    ds = CocoBibDetectionDataset(export_dir)
    ids = list(ds.ids)
    random.Random(seed).shuffle(ids)
    n_val = max(1, int(len(ids) * val_ratio)) if len(ids) > 4 else max(1, len(ids) // 5)
    n_val = min(n_val, len(ids) - 1) if len(ids) > 1 else 0
    if n_val == 0:
        return ids, []
    return ids[n_val:], ids[:n_val]


def collate_fn(batch):
    return tuple(zip(*batch, strict=True))
