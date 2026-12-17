"""
Demo visual local (Gradio) — peito + número.

  $env:PYTHONPATH = "C:\\CURSOR\\cronocheckpoint\\experiments\\vision-spike\\src"
  D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe -m vision_spike.demo_app

http://127.0.0.1:7860 — só localhost.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from .demo_render import (
    DEFAULT_ANN,
    DEFAULT_IMAGES,
    DEFAULT_OUT,
    new_run_dir,
    run_gt_coco,
    run_video,
    run_video_bib_detector,
    save_summary,
)

UPLOAD_DIR = Path(r"D:\tempogo-mlops\evidence\s1-real\demo\uploads")


def _light(summary: dict) -> dict:
    return {k: v for k, v in summary.items() if k != "predictions"}


def _as_path(video_file) -> Path | None:
    """Gradio File/Video: str, Path, dict, ou objeto com .name."""
    if video_file is None:
        return None
    if isinstance(video_file, dict):
        for key in ("path", "name", "video"):
            if video_file.get(key):
                return Path(str(video_file[key]))
        return None
    if hasattr(video_file, "name") and not isinstance(video_file, (str, Path)):
        return Path(str(video_file.name))
    return Path(str(video_file))


def _resolve_video(video_file, local_path: str | None) -> Path:
    """Preferir caminho local (vídeos grandes); senão ficheiro enviado."""
    if local_path and str(local_path).strip():
        p = Path(str(local_path).strip().strip('"'))
        if not p.is_file():
            raise ValueError(f"Caminho local inválido: {p}")
        return p
    src = _as_path(video_file)
    if src is None or not src.is_file():
        raise ValueError(
            "Envie um ficheiro OU indique o caminho local do vídeo "
            "(recomendado para ficheiros grandes — evita erro de upload)."
        )
    # Copiar para D: (estável; Gradio temp pode expirar)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    dest = UPLOAD_DIR / src.name
    if src.resolve() != dest.resolve():
        shutil.copy2(src, dest)
    return dest


def _browser_mp4(src: Path, dest_dir: Path) -> Path:
    dest_dir.mkdir(parents=True, exist_ok=True)
    out = dest_dir / "demo_overlay_h264.mp4"
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(src),
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-an",
        str(out),
    ]
    try:
        subprocess.run(cmd, check=True, capture_output=True, text=True)
        if out.is_file() and out.stat().st_size > 0:
            return out
    except (OSError, subprocess.CalledProcessError):
        pass
    fallback = dest_dir / "demo_overlay.mp4"
    shutil.copy2(src, fallback)
    return fallback


def _stage_for_gradio(summary: dict) -> tuple[str, list[str]]:
    stage = Path(tempfile.mkdtemp(prefix="tempogo_demo_"))
    mp4_out = _browser_mp4(Path(summary["mp4"]), stage)
    gallery_paths: list[str] = []
    frames = sorted(Path(summary["frames_dir"]).glob("*.jpg"))[:24]
    gdir = stage / "frames"
    gdir.mkdir(exist_ok=True)
    for i, p in enumerate(frames):
        dest = gdir / f"{i:03d}_{p.name}"
        shutil.copy2(p, dest)
        gallery_paths.append(str(dest))
    return str(mp4_out), gallery_paths


def _resolve_max_frames(max_frames: int, unlimited: bool) -> int | None:
    """None = processar o vídeo inteiro (respeitando stride)."""
    if unlimited:
        return None
    return max(1, int(max_frames))


def process(
    mode: str,
    video_file,
    local_path: str,
    use_saved_export: bool,
    roi_x0: float,
    roi_y0: float,
    roi_x1: float,
    roi_y1: float,
    stride: int,
    max_frames: int,
    unlimited_frames: bool,
    min_confidence: float,
    bib_digits: int,
    enable_track: bool,
):
    mode = (mode or "video-bib-detector").strip()
    run_mode = {
        "video-bib-detector (peito+número)": "video-bib-detector",
        "gt-coco (export treino_3m)": "gt-coco",
        "video-roi": "video-roi",
        "video-hog": "video-hog",
    }.get(mode, mode)
    out_dir, stamp = new_run_dir(DEFAULT_OUT, run_mode)
    frame_cap = _resolve_max_frames(max_frames, bool(unlimited_frames))
    try:
        if run_mode == "gt-coco":
            if not use_saved_export:
                raise ValueError(
                    "Neste modo marque a opção do export CVAT em D:\\tempogo-mlops\\..."
                )
            summary = run_gt_coco(
                annotations=DEFAULT_ANN,
                images_dir=DEFAULT_IMAGES,
                out_dir=out_dir,
                min_confidence=float(min_confidence),
                fps=2.0,
            )
        elif run_mode == "video-bib-detector":
            video_path = _resolve_video(video_file, local_path)
            digits = int(bib_digits) if bib_digits and int(bib_digits) > 0 else None
            summary = run_video_bib_detector(
                video=video_path,
                out_dir=out_dir,
                stride=max(1, int(stride)),
                min_confidence=float(min_confidence),
                score_thresh=0.4,
                max_frames=frame_cap,
                bib_digits=digits,
                track=bool(enable_track),
            )
        elif run_mode in ("video-roi", "video-hog"):
            video_path = _resolve_video(video_file, local_path)
            summary = run_video(
                mode=run_mode,
                video=video_path,
                out_dir=out_dir,
                roi=[roi_x0, roi_y0, roi_x1, roi_y1],
                stride=max(1, int(stride)),
                min_confidence=float(min_confidence),
                max_frames=frame_cap,
            )
        else:
            raise ValueError(f"Modo desconhecido: {mode}")

        save_summary(out_dir, summary, stamp)
        light = _light(summary)
        light["out_dir"] = str(out_dir)
        light["video_used"] = summary.get("video")
        text = json.dumps(light, ensure_ascii=False, indent=2)
        mp4_ui, gallery_paths = _stage_for_gradio(summary)
        return mp4_ui, gallery_paths, text
    except Exception as exc:  # noqa: BLE001
        return None, [], f"ERRO: {type(exc).__name__}: {exc}\n(out_dir={out_dir})"


def build_ui():
    import gradio as gr

    with gr.Blocks(title="TempoGo S1 — Demo visual local") as demo:
        gr.Markdown(
            """
# Demo visual local (ensaio S1)
**Não é o TempoGo.** Só `127.0.0.1`.

### Vídeo grande?
Prefira **caminho local** (ex. `D:\\videos\\corrida.mp4`) em vez do upload do browser —
evita `ERR_CONTENT_LENGTH_MISMATCH` / 404 no upload.

| Modo | Uso |
|---|---|
| **video-bib-detector** | Detector + OCR + tracker (P3) — **principal** |
| **gt-coco** | Auditoria export CVAT |
| **video-roi / hog** | Debug legado |

Overlay: `#ID número` — verde = OCR; azul = **lock** (travado); amarelo = hold (oclusão).

Ao lado de **Máx. frames**: tick **Sem limite** = vídeo inteiro (slider fica bloqueado).
            """
        )
        with gr.Row():
            with gr.Column():
                mode = gr.Radio(
                    choices=[
                        "video-bib-detector (peito+número)",
                        "gt-coco (export treino_3m)",
                        "video-roi",
                        "video-hog",
                    ],
                    value="video-bib-detector (peito+número)",
                    label="Modo",
                )
                use_saved = gr.Checkbox(
                    value=True,
                    label="Usar export CVAT já em D:\\tempogo-mlops\\datasets\\exports\\treino_3m_corrida",
                )
                # File é mais estável que Video para uploads grandes no Gradio 5
                video = gr.File(
                    label="Upload vídeo (mp4/mov) — ou use o caminho abaixo",
                    file_types=[".mp4", ".mov", ".avi", ".mkv", ".webm"],
                    type="filepath",
                )
                local_path = gr.Textbox(
                    label="Caminho local do vídeo (recomendado se o upload falhar)",
                    placeholder=r"D:\caminho\para\3m corrida teste.mp4",
                    lines=1,
                )
                with gr.Accordion("ROI / desempenho", open=True):
                    roi_x0 = gr.Slider(0, 1, value=0.15, step=0.01, label="ROI x0")
                    roi_y0 = gr.Slider(0, 1, value=0.35, step=0.01, label="ROI y0")
                    roi_x1 = gr.Slider(0, 1, value=0.85, step=0.01, label="ROI x1")
                    roi_y1 = gr.Slider(0, 1, value=0.85, step=0.01, label="ROI y1")
                    stride = gr.Slider(1, 30, value=3, step=1, label="Frame stride")
                    with gr.Row(equal_height=True):
                        max_frames = gr.Slider(
                            10,
                            2000,
                            value=120,
                            step=10,
                            label="Máx. frames processados",
                            scale=4,
                            interactive=False,
                        )
                        unlimited_frames = gr.Checkbox(
                            value=True,
                            label="Sem limite",
                            info="Vídeo inteiro",
                            scale=1,
                            min_width=120,
                        )

                    def _toggle_max_frames(unlimited: bool):
                        # Tick ligado → slider desactivado (infinito); desligado → editar limite
                        return gr.update(interactive=not unlimited)

                    unlimited_frames.change(
                        fn=_toggle_max_frames,
                        inputs=[unlimited_frames],
                        outputs=[max_frames],
                    )
                    min_conf = gr.Slider(
                        0.1, 0.9, value=0.3, step=0.05, label="Confiança mínima OCR"
                    )
                    bib_digits = gr.Slider(
                        0,
                        8,
                        value=4,
                        step=1,
                        label="Dígitos do peitoral (0 = 1–8 livres)",
                    )
                    enable_track = gr.Checkbox(
                        value=True,
                        label="Tracker IoU (ID estável + hold do número)",
                    )
                run_btn = gr.Button("Processar", variant="primary")
            with gr.Column():
                out_video = gr.Video(
                    label="Resultado — dá play para ver a IA a marcar",
                    autoplay=True,
                )
                out_gallery = gr.Gallery(label="Amostra de frames", columns=3, height=360)
                out_json = gr.Code(label="Resumo / erros", language="json")

        run_btn.click(
            fn=process,
            inputs=[
                mode,
                video,
                local_path,
                use_saved,
                roi_x0,
                roi_y0,
                roi_x1,
                roi_y1,
                stride,
                max_frames,
                unlimited_frames,
                min_conf,
                bib_digits,
                enable_track,
            ],
            outputs=[out_video, out_gallery, out_json],
        )
    return demo


def main() -> None:
    demo = build_ui()
    demo.queue(default_concurrency_limit=1)
    demo.launch(
        server_name="127.0.0.1",
        server_port=7860,
        share=False,
        inbrowser=True,
        max_file_size="2gb",
        allowed_paths=[
            str(DEFAULT_OUT),
            str(Path(r"D:\tempogo-mlops")),
            str(UPLOAD_DIR),
            str(Path(tempfile.gettempdir())),
        ],
    )


if __name__ == "__main__":
    main()
