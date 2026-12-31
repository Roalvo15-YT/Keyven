"""La partitura de una canción guardada: páginas dibujadas (SVG) y PDF."""

import base64
import os
import subprocess
import tempfile
import threading
from pathlib import Path

import motor
import partitura

# compas None = elegirlo solo.
POR_DEFECTO = {"compas": None, "tempo": "normal", "nivel": "completa"}
MAX_TITULO = 70  # más largo no cabe en la cabecera de la hoja

_GUION_ROTO = "\xe2\u20ac\u201c"
_candado = threading.Lock()  # Verovio no admite dos dibujos a la vez

_AJUSTES_VEROVIO = {
    "pageWidth": 2100, "pageHeight": 2970,  # A4 en décimas de milímetro
    "pageMarginTop": 100, "pageMarginBottom": 140,
    "pageMarginLeft": 110, "pageMarginRight": 110,
    "scale": 90, "scaleToPageSize": True, "svgViewBox": True,
    "header": "auto", "footer": "none",
}


def validar(opciones):
    """Comprueba las opciones elegidas en pantalla y completa las que falten."""
    if not isinstance(opciones, dict):
        raise motor.ErrorMotor("Opciones de partitura no válidas.")
    limpias = {**POR_DEFECTO, **{k: v for k, v in opciones.items() if k in POR_DEFECTO}}
    if (limpias["compas"] not in (None, *partitura.COMPASES)
            or limpias["tempo"] not in partitura.FACTORES
            or limpias["nivel"] not in partitura.NIVELES):
        raise motor.ErrorMotor("Opciones de partitura no válidas.")
    return limpias


def _abreviar(titulo):
    if len(titulo) <= MAX_TITULO:
        return titulo
    return titulo[:MAX_TITULO].rsplit(" ", 1)[0] + "…"


def escribir(cancion):
    """Crea la partitura y la deja junto a la canción en MusicXML (se abre en MuseScore)."""
    opciones = validar(cancion.get("partitura") or {})
    try:
        xml, datos = partitura.crear(cancion["notas"], _abreviar(cancion["titulo"]), **opciones)
    except ValueError as e:
        raise motor.ErrorMotor(str(e)) from e
    (motor.CANCIONES / cancion["id"] / "partitura.musicxml").write_text(xml, encoding="utf-8")
    return xml, {**datos, "opciones": opciones}


def dibujar(xml, ajustes=_AJUSTES_VEROVIO):
    """Una imagen SVG por página."""
    try:
        import verovio
    except ImportError as e:
        raise motor.ErrorMotor("Falta la librería de partituras. Cierra Keyven y vuelve a abrirlo.") from e
    with _candado:
        # La ruta de los tipos de letra hay que darla aquí: Verovio la recuerda por hilo
        # y el servidor atiende cada petición en uno distinto.
        grabador = verovio.toolkit(False)
        grabador.setResourcePath(str(Path(verovio.__file__).parent / "data"))
        grabador.setOptions(ajustes)
        if not grabador.loadData(xml):
            raise motor.ErrorMotor("No he podido dibujar la partitura.")
        paginas = [grabador.renderToSVG(n) for n in range(1, grabador.getPageCount() + 1)]
    # Verovio escribe mal el guion del número de página.
    return [p.replace(_GUION_ROTO, "\u2013") for p in paginas]


# Toda la canción en un solo renglón: la práctica lo va desplazando.
_AJUSTES_TIRA = {
    "breaks": "none", "adjustPageWidth": True, "adjustPageHeight": True,
    "pageWidth": 100000, "pageHeight": 60000,
    "pageMarginTop": 10, "pageMarginBottom": 10, "pageMarginLeft": 20, "pageMarginRight": 20,
    "scale": 100, "svgViewBox": True, "header": "none", "footer": "none",
}
MAX_NOTAS = 20000


def _escritas(notas):
    """Las notas que manda la práctica, cada una como [tecla, inicio, duración, mano]."""
    def segundos(x):
        return type(x) in (int, float) and 0 <= x <= 36000

    if not (isinstance(notas, list) and 0 < len(notas) <= MAX_NOTAS and all(
            isinstance(n, list) and len(n) == 4 and type(n[0]) is int and 0 <= n[0] <= 127
            and segundos(n[1]) and segundos(n[2]) and n[3] in ("I", "D") for n in notas)):
        raise motor.ErrorMotor("Las notas para la partitura no son válidas.")
    return [{"p": p, "t": t, "d": d, "m": m} for p, t, d, m in notas]


def seguir(cancion, notas):
    """La partitura que se sigue al practicar: el dibujo y cómo se llama cada nota en él.

    Lleva las notas tal como se van a tocar (octava, nivel y manos) sobre los mismos
    compases que la de la pestaña Partitura.
    """
    escritas = _escritas(notas)
    opciones = validar(cancion.get("partitura") or {})
    try:
        # Sin título: así en el dibujo no entra nada escrito por nadie.
        xml, datos = partitura.crear(cancion["notas"], "", opciones["compas"], opciones["tempo"],
                                     escritas=escritas)
    except ValueError as e:
        raise motor.ErrorMotor(str(e)) from e
    return {"svg": dibujar(xml, _AJUSTES_TIRA)[0], "ids": datos["ids"]}


def _navegador():
    carpetas = [os.environ.get(v) for v in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")]
    for relativa in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe"):
        for carpeta in filter(None, carpetas):
            exe = Path(carpeta) / relativa
            if exe.is_file():
                return str(exe)
    raise motor.ErrorMotor("Para crear el PDF hace falta Microsoft Edge o Google Chrome.")


def _hojas_html(paginas):
    hojas = []
    for svg in paginas:
        imagen = base64.b64encode(svg.encode("utf-8")).decode("ascii")
        hojas.append(f'<div class="hoja"><img src="data:image/svg+xml;base64,{imagen}"></div>')
    return ('<!doctype html><meta charset="utf-8"><style>'
            "@page{size:A4;margin:0}html,body{margin:0}"
            ".hoja{width:210mm;height:296.6mm;overflow:hidden;break-after:page}"
            ".hoja:last-child{break-after:auto}.hoja img{display:block;width:210mm;height:296.6mm}"
            "</style>" + "".join(hojas))


def pdf(paginas):
    """Pasa las páginas a PDF con el navegador, sin abrir ninguna ventana."""
    exe = _navegador()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporal:
        temporal = Path(temporal)
        pagina, salida = temporal / "partitura.html", temporal / "partitura.pdf"
        pagina.write_text(_hojas_html(paginas), encoding="utf-8")
        try:
            # Perfil propio: con el navegador ya abierto, si no, no llega a imprimir.
            subprocess.run(
                [exe, "--headless", "--disable-gpu", "--no-first-run", "--no-pdf-header-footer",
                 f"--user-data-dir={temporal / 'perfil'}", f"--print-to-pdf={salida}",
                 pagina.as_uri()],
                capture_output=True, timeout=90, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except (OSError, subprocess.TimeoutExpired) as e:
            raise motor.ErrorMotor("El navegador no ha podido crear el PDF.") from e
        if not salida.is_file():
            raise motor.ErrorMotor("El navegador no ha podido crear el PDF.")
        return salida.read_bytes()
