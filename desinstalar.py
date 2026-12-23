"""Borra Keyven, con o sin las canciones.

El programa no puede borrar el Python con el que está corriendo, así que copia este fichero a la
carpeta temporal y lo lanza con el Python del sistema. Por eso solo usa la biblioteca estándar.
"""

import argparse
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path

# Solo lo que crea Keyven: si en la carpeta hay algo más, no se toca.
# "app" va al final: mientras esté, la carpeta se sigue reconociendo como instalación.
CONTENIDO = ("canciones", "modelos", "venv", "python", "herramientas", "cache", "carpetas.json",
             "carpetas.json.tmp", "carpetas.roto", "registro.txt", "instalacion.txt", "instalado.txt",
             "piano.ico", "Keyven.exe", "app")
# Lo que se queda si se pide conservar: las canciones, sus carpetas y la copia del ejecutable,
# para volver a instalarlo.
CONSERVABLE = ("canciones", "carpetas.json", "carpetas.roto", "Keyven.exe")
PACIENCIA = 90  # segundos que se insiste mientras algo siga en uso
PREFIJO = "keyven-desinstalar-"


def es_instalacion(base):
    return base.name == ".pianoguia" or (base / "app" / "servidor.py").is_file()


def _quitar_solo_lectura(funcion, ruta, _error):
    os.chmod(ruta, stat.S_IWRITE)
    funcion(ruta)


def borrar(ruta, limite):
    """Borra un fichero o una carpeta, insistiendo mientras esté en uso. False si no puede."""
    # abspath y no resolve: si es un enlace a otro sitio, no hay que seguirlo.
    ruta = os.path.abspath(ruta)
    if os.name == "nt":
        ruta = "\\\\?\\" + ruta  # las librerías tienen rutas de más de 260 caracteres
    while True:
        try:
            if os.path.isdir(ruta):
                shutil.rmtree(ruta, onerror=_quitar_solo_lectura)
            elif os.path.lexists(ruta):
                os.remove(ruta)
            return True
        except OSError:
            if time.monotonic() > limite:
                return False
            time.sleep(0.5)


def carpeta_en_uso(base):
    """La carpeta del Python instalado por Keyven, si es el que está ejecutando esto."""
    propia = os.path.join(os.path.realpath(base), "python")
    yo = os.path.realpath(sys.executable)
    return Path(base) / "python" if os.path.normcase(yo).startswith(os.path.normcase(propia) + os.sep) else None


def borrar_al_salir(carpeta, base):
    """Este Python no puede borrarse a sí mismo: lo hace cmd en cuanto haya terminado."""
    # Dos intentos, por si algo (un antivirus) todavía lo tiene abierto. rmdir sin /s solo
    # quita la carpeta de datos si ha quedado vacía.
    orden = (f'cmd /d /s /c "ping -n 4 127.0.0.1 >nul & rmdir /s /q "{carpeta}" & '
             f'ping -n 6 127.0.0.1 >nul & rmdir /s /q "{carpeta}" & rmdir "{base}""')
    subprocess.Popen(orden, cwd=tempfile.gettempdir(), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def desinstalar(base, ejecutable=None, conservar=False, paciencia=PACIENCIA):
    """Devuelve lo que no se ha podido borrar. La carpeta en uso se queda para borrar_al_salir."""
    base = Path(os.path.abspath(base))
    if not es_instalacion(base):
        raise ValueError(f"{base} no es una instalación de Keyven: no se ha borrado nada.")
    limite = time.monotonic() + paciencia
    quedan = []
    # El ejecutable primero: así no se puede volver a abrir a medio borrar.
    if ejecutable and not borrar(ejecutable, limite):
        quedan.append(str(ejecutable))
    pendiente = carpeta_en_uso(base)
    borrables = [n for n in CONTENIDO if not (conservar and n in CONSERVABLE)
                 and not (pendiente and n == pendiente.name)]
    quedan += [str(base / nombre) for nombre in borrables if not borrar(base / nombre, limite)]
    if conservar:
        return quedan
    try:
        base.rmdir()  # solo si ha quedado vacía
    except OSError:
        if base.exists() and not quedan and any(p != pendiente for p in base.iterdir()):
            quedan.append(f"{base} (tiene ficheros que Keyven no creó)")
    return quedan


def avisar(texto, problema=False):
    if os.name != "nt":
        print(texto)
        return
    import ctypes
    icono = 0x30 if problema else 0x40  # advertencia o información
    ctypes.windll.user32.MessageBoxW(None, texto, "Keyven", icono | 0x10000 | 0x40000)  # delante de todo


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--base", required=True, help="carpeta de datos de Keyven")
    args.add_argument("--ejecutable", help="Keyven.exe que hay que borrar")
    args.add_argument("--conservar", action="store_true", help="no borra las canciones")
    opciones = args.parse_args()
    try:
        quedan = desinstalar(opciones.base, opciones.ejecutable, opciones.conservar)
    except ValueError as e:
        avisar(str(e), problema=True)
        return 1
    if quedan:
        avisar("Keyven se ha desinstalado, pero ha quedado sin borrar:\n\n" + "\n".join(quedan), problema=True)
    elif opciones.conservar:
        base = Path(os.path.abspath(opciones.base))
        avisar(f"Keyven se ha desinstalado.\n\nTus canciones siguen en:\n{base / 'canciones'}\n"
               "y tus ajustes, en el navegador.\n\n"
               f"Para volver a instalarlo, abre:\n{base / 'Keyven.exe'}")
    else:
        avisar("Keyven se ha desinstalado.\n\nSe han borrado el programa, las canciones, el modelo y los ajustes.")
    pendiente = carpeta_en_uso(os.path.abspath(opciones.base))
    if pendiente:
        borrar_al_salir(pendiente, pendiente.parent)
    return 0


def _borrar_copia():
    """La copia temporal de este fichero se borra a sí misma (nunca el original)."""
    carpeta = Path(__file__).resolve().parent
    if carpeta.name.startswith(PREFIJO):
        os.chdir(tempfile.gettempdir())
        shutil.rmtree(carpeta, ignore_errors=True)


if __name__ == "__main__":
    try:
        sys.exit(main())
    finally:
        _borrar_copia()
