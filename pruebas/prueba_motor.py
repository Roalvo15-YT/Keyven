"""Genera un piano sintético con notas conocidas y comprueba que el motor las saca.

Uso: python pruebas/prueba_motor.py [carpeta_de_salida]
Si se da una carpeta, guarda allí la canción de prueba como si viniera de YouTube.
"""

import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import motor  # noqa: E402

PASO = 0.5
MELODIA = [64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 62]  # Himno a la alegría
BAJO = [48, 43, 48, 43]  # uno cada cuatro notas


def esperadas():
    notas = [(p, 0.5 + i * PASO) for i, p in enumerate(MELODIA)]
    notas += [(p, 0.5 + i * 4 * PASO) for i, p in enumerate(BAJO)]
    return notas


def sintetizar():
    sr = motor.FRECUENCIA
    audio = np.zeros(int((len(MELODIA) * PASO + 2) * sr), dtype=np.float32)
    for p, inicio in esperadas():
        t = np.arange(int(0.45 * sr)) / sr
        f = 440 * 2 ** ((p - 69) / 12)
        onda = sum(np.sin(2 * np.pi * f * k * t) / k ** 1.6 for k in range(1, 8) if f * k < sr / 2)
        envolvente = np.minimum(t / 0.005, 1) * np.exp(-t * 4) * np.minimum((0.45 - t) / 0.03, 1)
        i = int(inicio * sr)
        audio[i:i + len(t)] += (0.25 * onda * envolvente).astype(np.float32)
    return audio


def main():
    audio = sintetizar()
    antes = time.time()
    notas = motor.transcribir(audio)
    print(f"Transcripción: {time.time() - antes:.1f} s para {len(audio) / motor.FRECUENCIA:.1f} s de audio")

    faltan = [(p, t) for p, t in esperadas()
              if not any(n["p"] == p and abs(n["t"] - t) < 0.1 for n in notas)]
    print(f"Detectadas {len(notas)} notas; acertadas {len(esperadas()) - len(faltan)} de {len(esperadas())}")
    if faltan:
        print("Sin detectar:", faltan)

    if len(sys.argv) > 1:
        carpeta = Path(sys.argv[1])
        carpeta.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory() as tmp:
            crudo = Path(tmp) / "a.raw"
            audio.tofile(crudo)
            subprocess.run([motor._ffmpeg(), "-v", "error", "-y", "-f", "f32le", "-ar",
                            str(motor.FRECUENCIA), "-ac", "1", "-i", str(crudo),
                            str(carpeta / "audio.m4a")], check=True)
        (carpeta / "notas.json").write_text(json.dumps(notas), encoding="utf-8")
        meta = {"id": carpeta.name, "titulo": "Prueba: Himno a la alegría",
                "duracion": round(len(audio) / motor.FRECUENCIA, 2), "fecha": time.time()}
        (carpeta / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")

    sys.exit(1 if len(faltan) > 2 else 0)


if __name__ == "__main__":
    main()
