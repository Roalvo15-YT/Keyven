"""Motor: enlace de YouTube -> audio -> notas de piano."""

import bisect
import json
import math
import os
import re
import shutil
import socket
import statistics
import subprocess
import sys
import threading
import time
import traceback
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import equipo
import partitura

# Fuera de la carpeta del programa: así el código se puede mover sin reinstalar.
BASE = Path(os.environ.get("PIANOGUIA_HOME") or Path.home() / ".pianoguia")
CANCIONES = BASE / "canciones"
MODELO = BASE / "modelos" / "piano_transcription.pth"

# Las herramientas que instala Keyven (deno) quedan junto a su Python: que se encuentren.
os.environ["PATH"] = str(Path(sys.executable).parent) + os.pathsep + os.environ.get("PATH", "")
# Y que deno guarde su caché dentro de la carpeta de datos, para que desinstalar no deje restos.
os.environ["DENO_DIR"] = str(BASE / "cache" / "deno")

FRECUENCIA = 16000  # la que espera el modelo
DURACION_MAXIMA = 20 * 60
# Para ver las manos basta una imagen pequeña y sin sonido.
FORMATO_IMAGEN = ("bestvideo[height<=480][vcodec^=avc1]/bestvideo[height<=480]"
                  "/best[height<=480]/worstvideo/worst")

_ID = re.compile(r"[A-Za-z0-9_-]{11}")
_transcriptor = None  # ((clase, tarjeta), PianoTranscription)


class ErrorMotor(Exception):
    """Error con un mensaje que se puede enseñar tal cual al usuario."""


def id_youtube(url):
    """Devuelve el id del vídeo, o None si no es un enlace de YouTube."""
    url = (url or "").strip()
    if not url:
        return None
    if "://" not in url:
        url = "https://" + url
    partes = urlparse(url)
    if partes.scheme not in ("http", "https"):
        return None
    host = (partes.hostname or "").lower()
    for prefijo in ("www.", "m.", "music."):
        host = host.removeprefix(prefijo)
    trozos = [t for t in partes.path.split("/") if t]

    candidato = None
    if host == "youtu.be" and trozos:
        candidato = trozos[0]
    elif host == "youtube.com":
        if partes.path == "/watch":
            candidato = parse_qs(partes.query).get("v", [None])[0]
        elif len(trozos) >= 2 and trozos[0] in ("shorts", "embed", "live"):
            candidato = trozos[1]

    return candidato if candidato and _ID.fullmatch(candidato) else None


def buscar_ffmpeg():
    """El del equipo y, si no tiene, el que viene con las librerías. None si no hay ninguno."""
    ruta = shutil.which("ffmpeg")
    if ruta:
        return ruta
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except (ImportError, RuntimeError):
        return None


def _ffmpeg():
    ruta = buscar_ffmpeg()
    if not ruta:
        raise ErrorMotor("Falta FFmpeg. Cierra Keyven y vuelve a abrirlo para repararlo.")
    return ruta


def _servidores(url):
    """El servidor de una URL de vídeo seguido de los de reserva que indica en `mn`."""
    partes = urlparse(url)
    host = partes.hostname or ""
    hosts = [host]
    if host.endswith(".googlevideo.com") and "---" in host:
        prefijo = host.split("---")[0]
        for nodo in parse_qs(partes.query).get("mn", [""])[0].split(","):
            reserva = f"{prefijo}---{nodo}.googlevideo.com"
            if re.fullmatch(r"[a-z0-9-]+", nodo) and reserva not in hosts:
                hosts.append(reserva)
    return hosts


def _responde(host):
    try:
        with socket.create_connection((host, 443), timeout=5):
            return True
    except OSError:
        return False


def servidor_accesible(url):
    """Cambia a un servidor de reserva si el principal no contesta.

    A veces la caché de YouTube que tiene la operadora está caída. El navegador
    salta solo a otra; yt-dlp insiste en la primera hasta rendirse.
    """
    hosts = _servidores(url)
    if len(hosts) == 1:
        return url
    elegido = next((h for h in hosts if _responde(h)), hosts[0])
    return urlparse(url)._replace(netloc=elegido).geturl()


def _rechazo(info, *, incomplete=False):
    """Por qué no se puede usar el vídeo, o None."""
    if info.get("is_live"):
        return "es una emisión en directo"
    if (info.get("duration") or 0) > DURACION_MAXIMA:
        return "dura más de 20 minutos"
    return None


def _bajar(video_id, carpeta, nombre, formato, al_progresar):
    """Descarga `formato` como carpeta/nombre.ext. Devuelve (fichero o None, ficha del vídeo)."""
    import yt_dlp

    class CambiarServidor(yt_dlp.postprocessor.PostProcessor):
        def run(self, info):
            if info.get("url"):
                info["url"] = servidor_accesible(info["url"])
            return [], info

    def al_avanzar(d):
        if d.get("status") == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate")
            if total:
                al_progresar(d.get("downloaded_bytes", 0) / total)

    opciones = {
        "format": formato,
        "outtmpl": str(carpeta / f"{nombre}.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "noprogress": True,
        "no_warnings": True,
        "overwrites": True,
        "progress_hooks": [al_avanzar],
        "match_filter": _rechazo,
        # YouTube exige un intérprete de JavaScript; vale Node o Deno.
        "js_runtimes": {"node": {}, "deno": {}},
        "ffmpeg_location": _ffmpeg(),
        # Dentro de la carpeta de datos, para que desinstalar no deje restos.
        "cachedir": str(BASE / "cache"),
    }
    try:
        with yt_dlp.YoutubeDL(opciones) as ydl:
            ydl.add_post_processor(CambiarServidor(), when="before_dl")
            info = ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=True)
    except yt_dlp.utils.DownloadError as e:
        detalle = re.sub(r"\x1b\[[0-9;]*m", "", str(e)).removeprefix("ERROR: ")
        raise ErrorMotor(f"YouTube no me ha dejado descargar el vídeo: {detalle}") from e

    bajados = [f for f in carpeta.glob(f"{nombre}.*") if f.suffix != ".part"]
    return (bajados[0] if bajados else None), info or {}


def _descargar(video_id, carpeta, avisar):
    """El audio del vídeo y su título."""
    fuente, info = _bajar(video_id, carpeta, "fuente", "bestaudio[ext=m4a]/bestaudio/best",
                          lambda parte: avisar("descargando", parte))
    if not fuente:
        motivo = _rechazo(info) or "no se ha descargado nada"
        raise ErrorMotor(f"No puedo usar este vídeo: {motivo}.")
    return fuente, info.get("title") or video_id


def _convertir(fuente, destino):
    """Deja el audio en m4a, que el navegador reproduce y permite saltar."""
    if fuente.suffix == ".m4a":
        fuente.replace(destino)
        return
    subprocess.run(
        [_ffmpeg(), "-v", "error", "-y", "-i", str(fuente), "-vn",
         "-c:a", "aac", "-b:a", "160k", str(destino)],
        check=True,
    )
    fuente.unlink()


class LecturaDeManos:
    """Baja la imagen del vídeo y la mira en otro hilo, mientras se reconocen las notas.

    La imagen la lee el procesador, así que no le quita nada a la tarjeta gráfica.
    Si algo falla, la canción sale igual, con el reparto automático.
    """

    def __init__(self, video_id, carpeta, duracion):
        self.parte = 0.0  # de 0 a 1
        self.visto = None  # lo apuntado por manos_video.mirar
        self.error = None  # por qué no se ha podido mirar
        self._hilo = threading.Thread(target=self._mirar, args=(video_id, carpeta, duracion), daemon=True)
        self._hilo.start()

    def _anotar(self, parte):
        self.parte = parte

    def _mirar(self, video_id, carpeta, duracion):
        try:
            import manos_video

            imagen, _info = _bajar(video_id, carpeta, "imagen", FORMATO_IMAGEN,
                                   lambda p: self._anotar(p * 0.5))
            if not imagen:
                raise ErrorMotor("No he podido descargar la imagen del vídeo.")
            self.visto = manos_video.mirar(imagen, duracion, _ffmpeg(), lambda p: self._anotar(0.5 + p * 0.5))
        except Exception as e:
            traceback.print_exc()
            self.error = str(e)
        finally:
            for resto in carpeta.glob("imagen.*"):  # la imagen solo hacía falta para esto
                resto.unlink(missing_ok=True)

    def leer(self, notas, avisar):
        """Lo que la canción toma del vídeo: (notas, manos).

        `notas` son las del propio vídeo, con su mano, cuando las barras se ven claras; si no, es
        None y `manos` dice "I" o "D" por cada nota del audio (o None si el vídeo no lo enseña).
        """
        while self._hilo.is_alive():
            avisar("manos", self.parte)
            self._hilo.join(0.4)
        avisar("manos", 1)
        if self.visto is None:
            return None, None
        try:
            import manos_video

            try:
                nuevas, informe = manos_video.seguir(self.visto, notas, _reparto_automatico)
                print("Notas del vídeo:", "se siguen" if nuevas else "no se siguen", informe, flush=True)
                if nuevas:
                    return nuevas, None
            except Exception:
                traceback.print_exc()  # las manos aún se pueden leer
            manos, informe = manos_video.repartir(self.visto, notas, _reparto_automatico(notas))
        except Exception as e:
            traceback.print_exc()
            self.error = str(e)
            return None, None
        print("Manos en el vídeo:", "leídas" if manos else "no se ven", informe, flush=True)
        return None, manos


def _reparto_automatico(notas):
    """Las manos sin mirar el vídeo, en el mismo orden que las notas."""
    sueltas = [{**{k: v for k, v in n.items() if k not in ("mv", "me")}, "_i": i} for i, n in enumerate(notas)]
    manos = [None] * len(notas)
    for n in partitura.asignar_manos(sueltas):
        manos[n["_i"]] = n["m"]
    return manos


def poner_manos(notas, manos):
    """Apunta en cada nota la mano vista en el vídeo ("mv"); con manos=None, la quita."""
    for i, nota in enumerate(notas):
        if manos:
            nota["mv"] = manos[i]
        else:
            nota.pop("mv", None)
    return notas


# Cuando las notas salen del vídeo, las reconocidas en el audio se guardan aparte para poder volver.
NOTAS_AUDIO = "notas_audio.json"


def notas_del_audio(video_id):
    """Las notas tal como se reconocieron en el audio, sin nada leído del vídeo."""
    carpeta = CANCIONES / video_id
    ruta = carpeta / NOTAS_AUDIO
    if not ruta.exists():
        ruta = carpeta / "notas.json"
    return poner_manos(json.loads(ruta.read_text(encoding="utf-8")), None)


def cargar_audio(ruta):
    """Audio mono a 16 kHz como array de numpy."""
    import numpy as np

    res = subprocess.run(
        [_ffmpeg(), "-v", "error", "-i", str(ruta), "-f", "f32le",
         "-ac", "1", "-ar", str(FRECUENCIA), "-"],
        capture_output=True,
    )
    if res.returncode != 0 or not res.stdout:
        raise ErrorMotor("No he podido leer el audio del vídeo.")
    return np.frombuffer(res.stdout, dtype=np.float32).copy()


def formas_de_convertir(preferencia="grafica"):
    """Qué probar, de lo mejor a lo de reserva: [(clase, nombre para la pantalla, tarjeta)].

    La última siempre es el procesador con PyTorch, que funciona en cualquier PC.
    """
    import torch

    import onnx_modelo

    formas = []
    if preferencia != "cpu":
        # CUDA primero donde esté instalado: se prepara en 4 s y DirectML en unos 17.
        if torch.cuda.is_available():
            formas.append(("cuda", torch.cuda.get_device_name(0), None))
        tarjetas = equipo.tarjetas()
        if tarjetas and onnx_modelo.hay_directml():  # NVIDIA, AMD o Intel
            formas.append(("directml", tarjetas[0]["nombre"], tarjetas[0]["indice"]))
    if onnx_modelo.disponible():
        formas.append(("onnx", "Procesador", None))
    formas.append(("cpu", "Procesador", None))
    return formas


def _cargar(clase, tarjeta):
    """El transcriptor preparado de esa forma. Se guarda el último para la canción siguiente."""
    global _transcriptor
    if _transcriptor and _transcriptor[0] == (clase, tarjeta):
        return _transcriptor[1]
    _transcriptor = None  # soltar el anterior antes de cargar otro

    import torch
    from piano_transcription_inference import PianoTranscription

    import onnx_modelo

    dispositivo = torch.device("cuda" if clase == "cuda" else "cpu")
    transcriptor = PianoTranscription(device=dispositivo, checkpoint_path=str(MODELO))
    if clase in ("directml", "onnx"):
        convertido = MODELO.with_suffix(".onnx")
        if not convertido.exists():
            onnx_modelo.exportar(transcriptor.model, transcriptor.segment_samples, convertido)
        transcriptor.model = onnx_modelo.Modelo(convertido, tarjeta)
    _transcriptor = ((clase, tarjeta), transcriptor)
    return transcriptor


def _inferir(transcriptor, audio, ruta_midi, avisar):
    # La librería corta el audio en trozos solapados a la mitad y pasa uno cada vez.
    total = max(1, 2 * math.ceil(len(audio) / transcriptor.segment_samples) - 1)
    hechos = 0

    def al_terminar_trozo(*_):
        nonlocal hechos
        hechos += 1
        if hechos < total:
            avisar("transcribiendo", hechos / total)
        else:
            avisar("anotando")  # queda convertir la salida del modelo en notas

    avisar("transcribiendo", 0)
    gancho = transcriptor.model.register_forward_hook(al_terminar_trozo)
    try:
        return transcriptor.transcribe(audio, str(ruta_midi) if ruta_midi else None)
    finally:
        gancho.remove()


def transcribir(audio, ruta_midi=None, avisar=lambda estado, progreso=None, con=None: None,
                preferencia="grafica"):
    """Devuelve la lista de notas [{p, t, d, v}] ordenada por tiempo.

    `preferencia` es "grafica" o "cpu". Si la gráfica falla (sin memoria, driver
    antiguo...) se sigue con el procesador. Avisa con ("transcribiendo", fracción)
    tras cada trozo y con "anotando" al acabar; `con` dice con qué se convierte.
    """
    global _transcriptor
    if not MODELO.exists():
        raise ErrorMotor("Falta el modelo de transcripción. Cierra Keyven y vuelve a abrirlo.")

    formas = formas_de_convertir(preferencia)
    fallada = None
    for numero, (clase, nombre, tarjeta) in enumerate(formas):
        if fallada and nombre == "Procesador":
            nombre = f"Procesador ({fallada} ha fallado)"
        avisar("preparando", con=nombre)
        try:
            resultado = _inferir(_cargar(clase, tarjeta), audio, ruta_midi, avisar)
            break
        except Exception:
            _transcriptor = None
            if numero == len(formas) - 1:
                raise
            traceback.print_exc()  # queda en el registro del programa
            if formas[numero][1] != "Procesador":
                fallada = formas[numero][1]

    notas = [
        {
            "p": int(e["midi_note"]),
            "t": round(float(e["onset_time"]), 3),
            "d": round(float(e["offset_time"] - e["onset_time"]), 3),
            "v": int(e["velocity"]),
        }
        for e in resultado["est_note_events"]
    ]
    notas.sort(key=lambda n: (n["t"], n["p"]))
    if notas:
        notas = quitar_dudosas(notas, resultado["output_dict"]["reg_onset_output"])
        soltar(notas)
    return notas


# El reconocedor añade notas que nadie toca (resonancias, sobre todo con pedal). Una nota se queda
# según lo seguro que esté de su ataque y la fuerza que tiene frente a las demás: cuanto más floja,
# más seguro hay que estar. Ajustado con las notas leídas del vídeo de seis tutoriales.
MINIMO_CREIBLE = 3.6
# En una canción densa o de sonido raro duda de todas, y con el mismo listón se perderían notas
# buenas: si su seguridad mediana no llega a esta (en logit, un 88 %), el listón baja lo mismo.
SEGURIDAD_HABITUAL = 2.0


def quitar_dudosas(notas, ataques):
    """Las notas sin las que casi seguro son inventadas.

    `notas` van ordenadas por tiempo y `ataques` es la salida del modelo: cien filas por segundo
    y una columna por tecla desde el La más grave, con lo probable que es que ahí empiece algo.
    """
    media = max(statistics.median(n["v"] for n in notas), 1)
    logits = []
    for n in notas:
        fila = round(n["t"] * 100)
        seguro = float(ataques[max(fila - 2, 0):fila + 3, n["p"] - 21].max())
        seguro = min(max(seguro, 0.02), 0.98)
        logits.append(math.log(seguro / (1 - seguro)))
    liston = MINIMO_CREIBLE + min(0.0, statistics.median(logits) - SEGURIDAD_HABITUAL)
    quedan, ultima = [], {}
    for n, seguro in zip(notas, logits):
        if seguro + 4 * n["v"] / media >= liston:
            quedan.append(n)
            ultima[n["p"]] = n
            continue
        # Si partía en dos una nota que seguía sonando, esta recupera lo que le quitó.
        previa = ultima.get(n["p"])
        if previa and n["t"] - (previa["t"] + previa["d"]) < 0.05:
            previa["d"] = round(n["t"] + n["d"] - previa["t"], 3)
    return quedan


def soltar(notas):
    """Cada mano suelta sus teclas cuando toca lo siguiente.

    Con el pedal pisado el sonido sigue, y el reconocedor daba las teclas por pulsadas hasta
    que se levantaba: se veían muchas más a la vez de las que hay que tocar.
    """
    manos = _reparto_automatico(notas)
    ataques = {mano: sorted(n["t"] for n, m in zip(notas, manos) if m == mano) for mano in "ID"}
    for n, mano in zip(notas, manos):
        siguiente = bisect.bisect_right(ataques[mano], n["t"] + 0.06)  # lo que va a la vez no cuenta
        if siguiente < len(ataques[mano]):
            n["d"] = round(min(n["d"], ataques[mano][siguiente] - n["t"]), 3)


# Las manos que el usuario cambia en el editor, aparte de las notas: [tecla, inicio, "I" o "D"].
# Así no se pierden aunque las notas pasen a ser las del vídeo o las del audio.
REPARTO = "reparto.json"
MARGEN_REPARTO = 0.06  # la misma nota puede empezar unos milisegundos antes o después


def leer_reparto(video_id):
    """Las manos elegidas a mano en esa canción."""
    try:
        return json.loads((CANCIONES / video_id / REPARTO).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def poner_reparto(notas, elegidas):
    """Apunta en "me" la mano elegida para cada nota. Manda sobre la del vídeo y la calculada."""
    por_tecla = {}
    for nota in notas:
        por_tecla.setdefault(nota["p"], []).append(nota)
    for tecla, inicio, mano in elegidas:
        cerca = min(por_tecla.get(tecla, ()), key=lambda n: abs(n["t"] - inicio), default=None)
        if cerca is not None and abs(cerca["t"] - inicio) <= MARGEN_REPARTO:
            cerca["me"] = mano
    return notas


def leer_cancion(video_id):
    """Canción ya procesada, o None."""
    if not _ID.fullmatch(video_id or ""):
        return None
    carpeta = CANCIONES / video_id
    try:
        meta = json.loads((carpeta / "meta.json").read_text(encoding="utf-8"))
        notas = json.loads((carpeta / "notas.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return {**meta, "notas": poner_reparto(notas, leer_reparto(video_id))}


def listar_canciones():
    metas = []
    for ruta in CANCIONES.glob("*/meta.json"):
        try:
            metas.append(json.loads(ruta.read_text(encoding="utf-8")))
        except (OSError, ValueError):
            continue
    return sorted(metas, key=lambda m: m.get("fecha", 0), reverse=True)


def procesar(video_id, avisar=lambda estado, progreso=None, titulo=None, con=None: None,
             preferencia="grafica"):
    """Descarga y transcribe un vídeo. Si ya está hecho no repite el trabajo."""
    if leer_cancion(video_id):
        return
    carpeta = CANCIONES / video_id
    carpeta.mkdir(parents=True, exist_ok=True)

    avisar("descargando", 0)
    fuente, titulo = _descargar(video_id, carpeta, avisar)
    avisar("preparando", titulo=titulo)
    audio_m4a = carpeta / "audio.m4a"
    _convertir(fuente, audio_m4a)
    audio = cargar_audio(audio_m4a)
    lectura = LecturaDeManos(video_id, carpeta, len(audio) / FRECUENCIA)
    notas = transcribir(audio, carpeta / "notas.mid", avisar, preferencia)
    if not notas:
        raise ErrorMotor("No he detectado notas de piano en este vídeo.")
    del_video, manos = lectura.leer(notas, avisar)
    if del_video:
        (carpeta / NOTAS_AUDIO).write_text(json.dumps(notas), encoding="utf-8")
        notas = del_video
    else:
        (carpeta / NOTAS_AUDIO).unlink(missing_ok=True)
        poner_manos(notas, manos)

    (carpeta / "notas.json").write_text(json.dumps(notas), encoding="utf-8")
    meta = {
        "id": video_id,
        "titulo": titulo,
        "duracion": round(len(audio) / FRECUENCIA, 2),
        "fecha": time.time(),
    }
    if not lectura.error:
        meta["manos"] = "video" if manos or del_video else "no"  # sin la clave: no se ha llegado a mirar
    if del_video:
        meta["notas_del_video"] = True
    # meta.json se escribe el último: es la marca de "canción completa".
    (carpeta / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
