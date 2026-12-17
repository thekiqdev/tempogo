"""Normalização de número de peito como texto (zeros à esquerda preservados)."""

from __future__ import annotations

import re

_DIGIT_RUN = re.compile(r"\d{1,8}")


def normalize_bib(raw: str, pattern: str = r"^[0-9]{1,8}$") -> str | None:
    """Extrai o primeiro bloco de dígitos compatível. Não converte para int."""
    if raw is None:
        return None
    text = str(raw).strip().replace(" ", "").replace("\n", "")
    if not text:
        return None

    def _from(candidate: str) -> str | None:
        match = _DIGIT_RUN.search(candidate)
        if not match:
            return None
        bib = match.group(0)
        if not re.fullmatch(pattern, bib):
            return None
        return bib

    has_digit = any(ch.isdigit() for ch in text)
    has_ocr_letter = any(ch in "OoIiLlBbSs|" for ch in text)
    if has_digit and has_ocr_letter:
        cleaned = (
            text.upper()
            .replace("O", "0")
            .replace("I", "1")
            .replace("L", "1")
            .replace("B", "8")
            .replace("S", "5")
            .replace("|", "1")
        )
        return _from(cleaned)
    return _from(text)


def bib_variants(bib: str) -> list[str]:
    """Variantes para erros OCR comuns (ex.: ``1`` líder espúrio → ``11506``/``1506``).

    Em peitorais de corrida deste ensaio os GT são tipicamente 3–4 dígitos; um
    ``1`` inicial a mais (borda/logo) é o modo de falha dominante no Paddle.
    """
    if not bib:
        return []
    out = [bib]
    # Só quando OCR devolve 5 dígitos a começar por 1 (ex. 11506 → 1506).
    # Não cortar peitorais legítimos de 4 dígitos (ex. 1506).
    if bib.startswith("1") and len(bib) == 5:
        stripped = bib[1:]
        if stripped and stripped not in out:
            out.append(stripped)
    return out


def preferred_bib_key(bib: str, confidence: float, prefer_digits: int | None = None) -> tuple:
    """Ordenação: maior confiança; preferir comprimento da prova; depois típico 3–4."""
    if prefer_digits is not None:
        length_pen = 0 if len(bib) == prefer_digits else 1
    else:
        length_pen = 0 if 3 <= len(bib) <= 4 else 1
    return (-float(confidence), length_pen, abs(len(bib) - (prefer_digits or 4)), bib)


def bib_pattern(digits: int | None = None) -> str:
    """Padrão regex: N dígitos exactos, ou 1–8 se digits None."""
    if digits is None or digits <= 0:
        return r"^[0-9]{1,8}$"
    return rf"^[0-9]{{{int(digits)}}}$"
