"""Datos técnicos que enseña la página de Ajustes."""

import importlib.metadata
import os
import shutil

import equipo
import motor

LINEAS_REGISTRO = 60


def _version(paquete):
    try:
        return importlib.metadata.version(paquete)
    except importlib.metadata.PackageNotFoundError:
        return None


def _puede_usar(tarjeta):
    """Si hay con qué convertir en esa tarjeta. Se mira sin cargar PyTorch."""
    if _version("onnxruntime-directml") and _version("onnx"):
        return True
    return tarjeta["fabricante"] == equipo.NVIDIA and "+cu" in (_version("torch") or "")


def _registro():
    try:
        texto = (motor.BASE / "registro.txt").read_text(encoding="utf-8-sig", errors="replace")
    except OSError:
        return ""
    return "\n".join(texto.splitlines()[-LINEAS_REGISTRO:])


def _ocupado():
    total = 0
    for ruta in motor.CANCIONES.rglob("*"):
        try:
            if ruta.is_file():
                total += ruta.stat().st_size
        except OSError:
            continue  # puede borrarse mientras se recorre
    return total


def informacion():
    tarjetas = equipo.tarjetas()
    return {
        "grafica": tarjetas[0]["nombre"] if tarjetas else None,
        "usaGrafica": bool(tarjetas) and _puede_usar(tarjetas[0]),
        "torch": _version("torch"),
        "ytdlp": _version("yt-dlp"),
        "ffmpeg": bool(motor.buscar_ffmpeg()),
        "node": bool(shutil.which("node") or shutil.which("deno")),
        "modelo": motor.MODELO.exists(),
        "canciones": len(motor.listar_canciones()),
        "bytes": _ocupado(),
        "carpeta": str(motor.BASE),
        "registro": _registro(),
    }


def abrir_carpeta():
    """Abre en el Explorador la carpeta donde se guarda todo."""
    motor.BASE.mkdir(parents=True, exist_ok=True)
    try:
        os.startfile(motor.BASE)
    except (AttributeError, OSError) as e:
        raise motor.ErrorMotor(f"No se ha podido abrir la carpeta: {motor.BASE}") from e
