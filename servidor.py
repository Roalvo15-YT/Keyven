"""Servidor local de Keyven. Solo escucha en este ordenador."""

import argparse
import ctypes
import json
import os
import queue
import select
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote

import biblioteca
import desinstalar
import grabado
import motor
import sistema

WEB = Path(__file__).resolve().parent / "web"
TIPOS = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
}

trabajos = {}  # id de vídeo -> {estado, progreso, error, titulo, con, manos}
preferencias = {}  # id de vídeo -> "grafica" o "cpu"
cola = queue.Queue()  # (qué hacer: "cancion" o "manos", id de vídeo)
candado = threading.Lock()
despedida = threading.Event()  # se activa al pulsar Salir en el icono del programa
desinstalacion = {}  # al desinstalar, lo que las páginas necesitan saber
ESPERA_SALIDA = 20  # segundos que cada página se queda esperando antes de volver a preguntar

conectadas = 0  # páginas que ahora mismo tienen abierta su conexión de espera
candado_paginas = threading.Lock()
cierre = None  # temporizador en marcha desde que se cerró la última página
MARGEN_CIERRE = 6  # segundos de espera, por si la página solo se estaba recargando


def pagina_conectada():
    global conectadas, cierre
    with candado_paginas:
        conectadas += 1
        if cierre:
            cierre.cancel()
            cierre = None


def pagina_desconectada(apagar=None):
    """Con `apagar`, ha sido la página la que ha cortado: si no queda otra, se apaga."""
    global conectadas
    with candado_paginas:
        conectadas -= 1
        if apagar and not conectadas:
            _programar_cierre(apagar)


def _programar_cierre(apagar):
    global cierre
    if cierre:
        cierre.cancel()
    cierre = threading.Timer(MARGEN_CIERRE, _cerrar_si_nadie, [apagar])
    cierre.daemon = True
    cierre.start()


def _cerrar_si_nadie(apagar):
    with candado_paginas:
        if cierre is not threading.current_thread():
            return  # entretanto ha vuelto una página
        if hay_trabajos():
            _programar_cierre(apagar)  # no se deja una canción a medio convertir
            return
    print("Se ha cerrado la pestaña: Keyven se apaga.", flush=True)
    apagar()


def hay_trabajos():
    """¿Queda alguna canción a medio convertir?"""
    return any(t["estado"] not in ("listo", "error") for t in list(trabajos.values()))


def _ejecutable():
    """El Keyven.exe que hay que borrar: el que ha arrancado esto o, si no, el del escritorio."""
    if os.environ.get("KEYVEN_EXE"):
        return os.environ["KEYVEN_EXE"]
    if os.environ.get("PIANOGUIA_HOME") or os.name != "nt":
        return None
    escritorio = ctypes.create_unicode_buffer(260)
    ctypes.windll.shell32.SHGetFolderPathW(None, 0x10, None, 0, escritorio)
    exe = Path(escritorio.value) / "Keyven.exe"
    return str(exe) if exe.is_file() else None


def lanzar_desinstalador(conservar):
    """Copia el desinstalador fuera y lo deja corriendo: este programa no puede borrarse a sí mismo."""
    carpeta = Path(tempfile.mkdtemp(prefix=desinstalar.PREFIJO))
    copia = shutil.copy(desinstalar.__file__, carpeta)
    orden = [sys._base_executable, "-I", str(copia), "--base", str(motor.BASE)]
    if conservar:
        orden.append("--conservar")
    exe = _ejecutable()
    if exe:
        orden += ["--ejecutable", exe]
    # Sin heredar la salida: el ejecutable esperaría a que este proceso la cerrase.
    subprocess.Popen(orden, cwd=carpeta, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def trabajador():
    """Procesa los vídeos de uno en uno (la tarjeta gráfica solo da para uno)."""
    while True:
        tarea, video_id = cola.get()

        def avisar(estado, progreso=None, titulo=None, con=None, manos=None):
            # El título y con qué se convierte llegan una vez; se conservan en los avisos siguientes.
            antes = trabajos.get(video_id, {})
            trabajos[video_id] = {"estado": estado, "progreso": progreso, "error": None,
                                  "titulo": titulo or antes.get("titulo"), "con": con or antes.get("con"),
                                  "manos": manos or antes.get("manos")}

        try:
            if tarea == "manos":
                releer_manos(video_id, avisar)
            else:
                motor.procesar(video_id, avisar, preferencia=preferencias.pop(video_id, "grafica"))
            crear_partitura(video_id, avisar)
            hecha = motor.leer_cancion(video_id) or {}
            avisar("listo", manos="notas" if hecha.get("notas_del_video") else hecha.get("manos"))
        except motor.ErrorMotor as e:
            trabajos[video_id] = {"estado": "error", "progreso": None, "error": str(e)}
        except Exception as e:  # el hilo no puede morir por un vídeo
            traceback.print_exc()
            trabajos[video_id] = {"estado": "error", "progreso": None,
                                  "error": f"Error inesperado: {e}"}


def releer_manos(video_id, avisar):
    """Mira en el vídeo las manos de una canción que ya estaba en la biblioteca."""
    cancion = motor.leer_cancion(video_id)
    if not cancion:
        raise motor.ErrorMotor("Esa canción ya no existe.")
    avisar("manos", 0, titulo=cancion["titulo"])
    lectura = motor.LecturaDeManos(video_id, motor.CANCIONES / video_id, cancion["duracion"])
    del_video, manos = lectura.leer(motor.notas_del_audio(video_id), avisar)
    if lectura.error:
        raise motor.ErrorMotor(lectura.error)
    biblioteca.guardar_manos(video_id, manos, del_video=del_video)


def crear_partitura(video_id, avisar):
    """La partitura queda hecha junto a la canción; si falla, la canción vale igual."""
    avisar("partitura")
    try:
        grabado.escribir(motor.leer_cancion(video_id))
    except Exception:
        traceback.print_exc()


def _libre(video_id):
    """¿No hay nada haciéndose ahora con ese vídeo?"""
    return trabajos.get(video_id, {}).get("estado") in (None, "listo", "error")


def _encolar(tarea, video_id):
    trabajos[video_id] = {"estado": "en_cola", "progreso": None, "error": None}
    cola.put((tarea, video_id))


def pedir_cancion(video_id, preferencia="grafica"):
    with candado:
        if _libre(video_id):
            if motor.leer_cancion(video_id):
                trabajos[video_id] = {"estado": "listo", "progreso": None, "error": None}
            else:
                preferencias[video_id] = preferencia
                _encolar("cancion", video_id)
    return {"id": video_id, **trabajos[video_id]}


def pedir_manos(video_id):
    with candado:
        if not motor.leer_cancion(video_id):
            raise biblioteca.NoExiste("Esa canción ya no existe.")
        if _libre(video_id):
            _encolar("manos", video_id)
    return {"id": video_id, **trabajos[video_id]}


def quitar_manos(video_id):
    """Vuelve al reparto automático en una canción que tenía las manos del vídeo."""
    with candado:
        if not _libre(video_id):
            raise motor.ErrorMotor("Espera a que termine lo que se está haciendo con esta canción.")
        meta = biblioteca.guardar_manos(video_id, None, mirado=False)
    crear_partitura(video_id, lambda *_a, **_k: None)
    return meta


class Peticion(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, formato, *args):
        pass

    def _host_valido(self):
        # Evita que otra web use este servidor apuntando un dominio a 127.0.0.1.
        puerto = self.server.server_address[1]
        return self.headers.get("Host") in (f"localhost:{puerto}", f"127.0.0.1:{puerto}")

    def _enviar(self, codigo, cuerpo, tipo, extra=None):
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(cuerpo)))
        self.send_header("Cache-Control", "no-store")
        for clave, valor in (extra or {}).items():
            self.send_header(clave, valor)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(cuerpo)

    def _json(self, datos, codigo=HTTPStatus.OK):
        self._enviar(codigo, json.dumps(datos, ensure_ascii=False).encode("utf-8"),
                     "application/json; charset=utf-8")

    def _error(self, codigo, mensaje):
        self._json({"error": mensaje}, codigo)

    def _audio(self, ruta):
        """Sirve el audio por rangos para que se pueda saltar a cualquier punto."""
        total = ruta.stat().st_size
        inicio, fin = 0, total - 1
        rango = self.headers.get("Range", "")
        parcial = rango.startswith("bytes=")
        if parcial:
            a, _, b = rango[6:].split(",")[0].partition("-")
            try:
                if a:
                    inicio = int(a)
                    fin = min(int(b), total - 1) if b else total - 1
                else:
                    inicio = max(total - int(b), 0)
            except ValueError:
                return self._error(HTTPStatus.BAD_REQUEST, "Rango no válido")
            if inicio > fin:
                return self._enviar(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE, b"", "audio/mp4",
                                    {"Content-Range": f"bytes */{total}"})

        # Se lee de golpe y se cierra: en Windows un fichero abierto no se puede borrar,
        # y son pocos megas como mucho.
        with ruta.open("rb") as f:
            f.seek(inicio)
            datos = f.read(fin - inicio + 1)
        self.send_response(HTTPStatus.PARTIAL_CONTENT if parcial else HTTPStatus.OK)
        self.send_header("Content-Type", "audio/mp4")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(len(datos)))
        if parcial:
            self.send_header("Content-Range", f"bytes {inicio}-{fin}/{total}")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(datos)

    def _partitura(self, cancion, en_pdf):
        try:
            xml, datos = grabado.escribir(cancion)
            paginas = grabado.dibujar(xml)
            if not en_pdf:
                return self._json({**datos, "paginas": paginas})
            cuerpo = grabado.pdf(paginas)
        except motor.ErrorMotor as e:
            return self._error(HTTPStatus.BAD_REQUEST, str(e))
        except Exception as e:  # que la pantalla diga qué pasa en vez de cortarse la conexión
            traceback.print_exc()
            return self._error(HTTPStatus.INTERNAL_SERVER_ERROR, f"No se ha podido crear la partitura: {e}")
        nombre = quote(cancion["titulo"] + ".pdf", safe="")
        self._enviar(HTTPStatus.OK, cuerpo, "application/pdf",
                     {"Content-Disposition": f"attachment; filename=\"partitura.pdf\"; filename*=UTF-8''{nombre}"})

    def _seguimiento(self, clave, notas):
        cancion = motor.leer_cancion(clave)
        if not cancion:
            return self._error(HTTPStatus.NOT_FOUND, "Esa canción ya no está.")
        try:
            resultado = grabado.seguir(cancion, notas)
        except motor.ErrorMotor:
            raise
        except Exception as e:
            traceback.print_exc()
            return self._error(HTTPStatus.INTERNAL_SERVER_ERROR, f"No se ha podido crear la partitura: {e}")
        self._json(resultado)

    def _conexion_cerrada(self):
        """¿Ha cortado el navegador mientras esperábamos? (cerró la pestaña, o entero)"""
        try:
            if not select.select([self.connection], [], [], 0)[0]:
                return False
            return not self.connection.recv(1, socket.MSG_PEEK)
        except OSError:
            return True

    def _esperar_salida(self):
        """Cada página se queda aquí esperando: mientras no corte, es que sigue abierta.

        Responde al pulsar Salir o al cabo de un rato, y la página vuelve a preguntar.
        """
        pagina_conectada()
        salir = se_fue = False
        try:
            limite = time.monotonic() + ESPERA_SALIDA
            while not (salir or se_fue) and time.monotonic() < limite:
                salir = despedida.wait(min(0.5, ESPERA_SALIDA))
                se_fue = not salir and self._conexion_cerrada()
        finally:
            pagina_desconectada(self.server.shutdown if se_fue else None)
        if not se_fue:
            aviso = {"salir": salir}
            if salir:
                aviso.update(desinstalacion)  # para que la página sepa si borrar lo que guarda
            self._json(aviso)

    def do_GET(self):
        try:
            self._get()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            self.close_connection = True  # el navegador canceló al saltar en el audio

    do_HEAD = do_GET

    def _get(self):
        if not self._host_valido():
            return self._error(HTTPStatus.FORBIDDEN, "Host no permitido")
        ruta = self.path.split("?")[0]
        trozos = [t for t in ruta.split("/") if t]

        if trozos[:1] == ["api"]:
            if trozos == ["api", "canciones"]:
                return self._json(motor.listar_canciones())
            if trozos == ["api", "biblioteca"]:
                return self._json(biblioteca.ver())
            if trozos == ["api", "salida"]:
                return self._esperar_salida()
            if trozos == ["api", "sistema"]:
                return self._json(sistema.informacion())
            if len(trozos) >= 3 and trozos[1] == "canciones":
                cancion = motor.leer_cancion(trozos[2])
                if cancion and len(trozos) == 3:
                    return self._json(cancion)
                if cancion and trozos[3:] == ["audio"]:
                    return self._audio(motor.CANCIONES / trozos[2] / "audio.m4a")
                if cancion and trozos[3:] in (["partitura"], ["partitura.pdf"]):
                    return self._partitura(cancion, en_pdf=trozos[3].endswith(".pdf"))
            if len(trozos) == 3 and trozos[1] == "trabajos" and trozos[2] in trabajos:
                return self._json({"id": trozos[2], **trabajos[trozos[2]]})
            return self._error(HTTPStatus.NOT_FOUND, "No encontrado")

        nombre = trozos[0] if trozos else "index.html"
        archivo = WEB / nombre
        # Solo se sirven los ficheros que hay directamente dentro de web/.
        if len(trozos) <= 1 and archivo.suffix in TIPOS and archivo.name == nombre and archivo.is_file():
            return self._enviar(HTTPStatus.OK, archivo.read_bytes(), TIPOS[archivo.suffix])
        return self._error(HTTPStatus.NOT_FOUND, "No encontrado")

    def do_POST(self):
        self._cambiar()

    do_PATCH = do_DELETE = do_POST

    def _cambiar(self):
        """Todo lo que modifica algo pasa por las mismas comprobaciones."""
        try:
            largo = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            largo = -1
        # El editor y la partitura de la práctica mandan notas; lo demás son órdenes cortas.
        con_notas = self.path.startswith(("/api/reparto/", "/api/seguimiento/"))
        if not 0 <= largo <= (1_000_000 if con_notas else 10_000):
            self.close_connection = True
            return self._error(HTTPStatus.BAD_REQUEST, "Petición no válida")
        cuerpo = self.rfile.read(largo)

        if not self._host_valido():
            return self._error(HTTPStatus.FORBIDDEN, "Host no permitido")
        origen = self.headers.get("Origin")
        if origen and origen != f"http://{self.headers.get('Host')}":
            return self._error(HTTPStatus.FORBIDDEN, "Origen no permitido")

        datos = {}
        if self.command != "DELETE":
            if not (self.headers.get("Content-Type") or "").startswith("application/json"):
                return self._error(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "Se esperaba JSON")
            try:
                datos = json.loads(cuerpo)
            except ValueError:
                datos = None
            if not isinstance(datos, dict):
                return self._error(HTTPStatus.BAD_REQUEST, "Petición no válida")

        try:
            self._accion([t for t in self.path.split("/") if t], datos)
        except biblioteca.NoExiste as e:
            self._error(HTTPStatus.NOT_FOUND, str(e))
        except motor.ErrorMotor as e:
            self._error(HTTPStatus.BAD_REQUEST, str(e))
        except OSError as e:
            traceback.print_exc()
            self._error(HTTPStatus.INTERNAL_SERVER_ERROR, f"No se ha podido guardar el cambio: {e}")

    def _despedir(self):
        despedida.set()
        time.sleep(0.5)  # que las páginas lo reciban antes de que se cierre el programa
        despedida.clear()

    def _desinstalar(self, datos):
        conservar = datos.get("conservar")
        if datos.get("confirmar") != "desinstalar" or not isinstance(conservar, bool):
            return self._error(HTTPStatus.BAD_REQUEST, "Falta confirmar la desinstalación.")
        if hay_trabajos():
            raise motor.ErrorMotor("Hay una canción convirtiéndose. Espera a que termine para desinstalar.")
        if not desinstalar.es_instalacion(motor.BASE):
            raise motor.ErrorMotor(f"No encuentro una instalación de Keyven en {motor.BASE}.")
        lanzar_desinstalador(conservar)
        desinstalacion.update(desinstalado=True, conservar=conservar)
        self._despedir()
        self._json({})
        # Un momento para que llegue la respuesta, y se apaga para soltar sus ficheros.
        threading.Timer(1.0, self.server.shutdown).start()

    def _accion(self, trozos, datos):
        metodo = self.command
        if trozos[:1] == ["api"] and len(trozos) in (2, 3):
            tipo, clave = trozos[1], trozos[2] if len(trozos) == 3 else None

            if (metodo, tipo, clave) == ("POST", "canciones", None):
                video_id = motor.id_youtube(str(datos.get("url") or ""))
                if not video_id:
                    raise motor.ErrorMotor("Eso no parece un enlace de YouTube.")
                preferencia = "cpu" if datos.get("dispositivo") == "cpu" else "grafica"
                return self._json(pedir_cancion(video_id, preferencia))
            if (metodo, tipo) == ("POST", "manos") and clave:
                return self._json(pedir_manos(clave))
            if (metodo, tipo) == ("DELETE", "manos") and clave:
                return self._json(quitar_manos(clave))
            if (metodo, tipo) == ("POST", "seguimiento") and clave:
                return self._seguimiento(clave, datos.get("notas"))
            if (metodo, tipo) in (("PATCH", "reparto"), ("DELETE", "reparto")) and clave:
                if metodo == "PATCH":
                    biblioteca.cambiar_reparto(clave, datos.get("cambios"))
                else:
                    biblioteca.quitar_reparto(clave)
                crear_partitura(clave, lambda *_a, **_k: None)
                return self._json({})
            if (metodo, tipo) == ("PATCH", "canciones") and clave:
                return self._json(biblioteca.cambiar_cancion(clave, datos))
            if (metodo, tipo) == ("DELETE", "canciones") and clave:
                biblioteca.borrar_cancion(clave)
                return self._json({})
            if (metodo, tipo, clave) == ("POST", "salir", None):
                self._despedir()
                return self._json({})
            if (metodo, tipo, clave) == ("POST", "desinstalar", None):
                return self._desinstalar(datos)
            if (metodo, tipo, clave) == ("POST", "sistema", "carpeta"):
                sistema.abrir_carpeta()
                return self._json({})
            if (metodo, tipo, clave) == ("POST", "carpetas", None):
                return self._json(biblioteca.crear_carpeta(datos.get("nombre")))
            if (metodo, tipo) == ("PATCH", "carpetas") and clave:
                return self._json(biblioteca.renombrar_carpeta(clave, datos.get("nombre")))
            if (metodo, tipo) == ("DELETE", "carpetas") and clave:
                biblioteca.borrar_carpeta(clave)
                return self._json({})
        self._error(HTTPStatus.NOT_FOUND, "No encontrado")


def abrir_navegador(url):
    """Web MIDI funciona en Chrome y Edge, así que se busca uno de los dos."""
    carpetas = [os.environ.get(v) for v in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA")]
    for relativa in (r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe"):
        for carpeta in filter(None, carpetas):
            exe = Path(carpeta) / relativa
            if exe.is_file():
                subprocess.Popen([str(exe), url])
                return
    webbrowser.open(url)


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--puerto", type=int, default=8765)
    args.add_argument("--abrir", action="store_true", help="abre el navegador")
    opciones = args.parse_args()

    motor.CANCIONES.mkdir(parents=True, exist_ok=True)
    threading.Thread(target=trabajador, daemon=True).start()
    url = f"http://localhost:{opciones.puerto}"
    try:
        servidor = ThreadingHTTPServer(("127.0.0.1", opciones.puerto), Peticion)
    except OSError:
        print(f"El puerto {opciones.puerto} está ocupado. ¿Ya tienes Keyven abierto?")
        if opciones.abrir:
            abrir_navegador(url)
        raise SystemExit(1)

    print(f"Keyven funcionando en {url}  (cierra esta ventana para salir)", flush=True)
    if opciones.abrir:
        abrir_navegador(url)
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
