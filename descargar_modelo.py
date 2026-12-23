"""Descarga (una sola vez) el modelo de transcripción de piano de ByteDance."""

import hashlib
import json
import sys
import urllib.request

from motor import MODELO

REGISTRO = "https://zenodo.org/api/records/4034264"
FICHERO = "CRNN_note_F1=0.9677_pedal_F1=0.9186.pth"


def abrir(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Keyven"}), timeout=60)


def main():
    if MODELO.exists() and MODELO.stat().st_size > 160_000_000:
        print("El modelo ya está descargado.")
        return
    with abrir(REGISTRO) as r:
        ficheros = json.load(r)["files"]
    info = next(f for f in ficheros if f["key"] == FICHERO)
    md5_esperado = info["checksum"].removeprefix("md5:")

    MODELO.parent.mkdir(parents=True, exist_ok=True)
    temporal = MODELO.with_suffix(".part")
    md5 = hashlib.md5()
    hecho, marca = 0, 0
    print(f"Descargando el modelo ({info['size'] / 1e6:.0f} MB) desde Zenodo…", flush=True)
    with abrir(info["links"]["self"]) as origen, temporal.open("wb") as destino:
        while trozo := origen.read(1 << 20):
            destino.write(trozo)
            md5.update(trozo)
            hecho += len(trozo)
            if hecho * 10 // info["size"] > marca:
                marca = hecho * 10 // info["size"]
                print(f"  {marca * 10}%", flush=True)
    if md5.hexdigest() != md5_esperado:
        temporal.unlink()
        sys.exit("La descarga ha llegado dañada. Vuelve a intentarlo.")
    temporal.replace(MODELO)
    print("Modelo listo.")


if __name__ == "__main__":
    main()
