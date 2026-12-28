"""Gestión de las canciones guardadas: carpetas, nombres y borrado."""

import json
import math
import os
import re
import shutil
import threading
import uuid

import grabado
import motor

MAX_TITULO = 200
MAX_CARPETA = 60
NIVELES = ("completa", "sencilla")  # los del desplegable «Nivel» de la práctica
MAX_CAMBIOS = 20_000  # notas que se pueden cambiar de mano de una vez

_candado = threading.Lock()


class NoExiste(Exception):
    """La canción o la carpeta pedida no está."""


def _fichero_carpetas():
    return motor.BASE / "carpetas.json"


def _escribir(ruta, datos):
    """Sustituye el fichero de una vez, para no dejarlo a medias si algo falla."""
    ruta.parent.mkdir(parents=True, exist_ok=True)
    temporal = ruta.with_name(ruta.name + ".tmp")
    temporal.write_text(json.dumps(datos, ensure_ascii=False), encoding="utf-8")
    os.replace(temporal, ruta)


def _leer_carpetas():
    try:
        carpetas = json.loads(_fichero_carpetas().read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []
    except ValueError:
        # Se aparta el fichero estropeado en vez de sobrescribirlo sin más.
        os.replace(_fichero_carpetas(), _fichero_carpetas().with_suffix(".roto"))
        return []
    return [c for c in carpetas if isinstance(c, dict) and c.get("id") and c.get("nombre")]


def _limpiar(texto, maximo, que):
    if not isinstance(texto, str):
        raise motor.ErrorMotor(f"El nombre {que} no es válido.")
    texto = " ".join(texto.split())
    if not texto:
        raise motor.ErrorMotor(f"Escribe un nombre {que}.")
    return texto[:maximo]


def _buscar_carpeta(carpetas, carpeta_id):
    for carpeta in carpetas:
        if carpeta["id"] == carpeta_id:
            return carpeta
    raise NoExiste("Esa carpeta ya no existe.")


def _leer_meta(video_id):
    if not motor.leer_cancion(video_id):
        raise NoExiste("Esa canción ya no existe.")
    return json.loads((motor.CANCIONES / video_id / "meta.json").read_text(encoding="utf-8"))


def ver():
    """Todo lo que necesita el gestor: carpetas y canciones."""
    with _candado:
        carpetas = _leer_carpetas()
        validas = {c["id"] for c in carpetas}
        canciones = motor.listar_canciones()
    for cancion in canciones:
        if cancion.get("carpeta") not in validas:
            cancion["carpeta"] = None
    return {"carpetas": carpetas, "canciones": canciones}


def _anotar_progreso(progreso, nuevo):
    """El avance del entrenamiento: por cada nivel, una cadena con un 0 o un 1 por paso."""
    if not (isinstance(nuevo, dict) and nuevo.get("nivel") in NIVELES
            and isinstance(nuevo.get("hechos"), str) and re.fullmatch(r"[01]{0,4000}", nuevo["hechos"])):
        raise motor.ErrorMotor("El avance del entrenamiento no es válido.")
    return {**(progreso or {}), nuevo["nivel"]: nuevo["hechos"]}


def cambiar_cancion(video_id, cambios):
    """Aplica {titulo?, carpeta?, partitura?, progreso?} a una canción. carpeta=None la deja sin carpeta."""
    with _candado:
        meta = _leer_meta(video_id)
        if "titulo" in cambios:
            meta["titulo"] = _limpiar(cambios["titulo"], MAX_TITULO, "para la canción")
        if "carpeta" in cambios:
            if cambios["carpeta"] is not None:
                _buscar_carpeta(_leer_carpetas(), cambios["carpeta"])
            meta["carpeta"] = cambios["carpeta"]
        if "partitura" in cambios:
            meta["partitura"] = grabado.validar(cambios["partitura"])
        if "progreso" in cambios:
            meta["progreso"] = _anotar_progreso(meta.get("progreso"), cambios["progreso"])
        _escribir(motor.CANCIONES / video_id / "meta.json", meta)
    return meta


def guardar_manos(video_id, manos, mirado=True, del_video=None):
    """Guarda lo leído en el vídeo, o lo quita si no se pasa nada, y devuelve la ficha.

    `manos` es la mano de cada nota del audio y `del_video`, las notas sacadas del propio
    vídeo. Las del audio se conservan aparte mientras la canción use otras.
    """
    with _candado:
        meta = _leer_meta(video_id)
        carpeta = motor.CANCIONES / video_id
        audio = motor.notas_del_audio(video_id)
        if manos and len(manos) != len(audio):
            raise motor.ErrorMotor("Las notas de la canción han cambiado. Vuelve a intentarlo.")
        if manos or del_video:
            meta["manos"] = "video"
        elif mirado:
            meta["manos"] = "no"
        else:
            meta.pop("manos", None)
        antes = motor.leer_cancion(video_id)["notas"]
        if del_video:
            _escribir(carpeta / motor.NOTAS_AUDIO, audio)
            notas = del_video
            meta["notas_del_video"] = True
        else:
            notas = motor.poner_manos(audio, manos)
            meta.pop("notas_del_video", None)
        # Si cambian las notas, los pasos ya superados del entrenamiento dejan de valer.
        if [(n["p"], n["t"]) for n in notas] != [(n["p"], n["t"]) for n in antes]:
            meta.pop("progreso", None)
        _escribir(carpeta / "notas.json", notas)
        _escribir(carpeta / "meta.json", meta)
        if not del_video:
            (carpeta / motor.NOTAS_AUDIO).unlink(missing_ok=True)
    return meta


def _es_eleccion(cambio):
    """¿Es [tecla, inicio, mano]?"""
    if not (isinstance(cambio, list) and len(cambio) == 3):
        return False
    tecla, inicio, mano = cambio
    return (type(tecla) is int and 0 <= tecla <= 127 and type(inicio) in (int, float)
            and math.isfinite(inicio) and inicio >= 0 and mano in ("I", "D"))


def cambiar_reparto(video_id, cambios):
    """Apunta las manos elegidas en el editor. Lo último que se elige para una nota es lo que vale."""
    if not (isinstance(cambios, list) and 0 < len(cambios) <= MAX_CAMBIOS and all(map(_es_eleccion, cambios))):
        raise motor.ErrorMotor("Los cambios de manos no son válidos.")
    with _candado:
        _leer_meta(video_id)
        elegidas = {(tecla, inicio): mano for tecla, inicio, mano in motor.leer_reparto(video_id)}
        for tecla, inicio, mano in cambios:
            elegidas.pop((tecla, inicio), None)  # al final, para que mande sobre las anteriores
            elegidas[tecla, inicio] = mano
        _escribir(motor.CANCIONES / video_id / motor.REPARTO,
                  [[tecla, inicio, mano] for (tecla, inicio), mano in elegidas.items()])


def quitar_reparto(video_id):
    """Olvida las manos elegidas: vuelven las del vídeo o las calculadas."""
    with _candado:
        _leer_meta(video_id)
        (motor.CANCIONES / video_id / motor.REPARTO).unlink(missing_ok=True)


def borrar_cancion(video_id):
    with _candado:
        _leer_meta(video_id)
        carpeta = motor.CANCIONES / video_id
        # Sin meta.json la canción deja de existir aunque Windows retenga algún fichero.
        (carpeta / "meta.json").unlink()
        shutil.rmtree(carpeta, ignore_errors=True)


def _comprobar_repetida(carpetas, nombre, salvo=None):
    if any(c["nombre"].casefold() == nombre.casefold() and c["id"] != salvo for c in carpetas):
        raise motor.ErrorMotor(f"Ya hay una carpeta llamada «{nombre}».")


def crear_carpeta(nombre):
    with _candado:
        carpetas = _leer_carpetas()
        nombre = _limpiar(nombre, MAX_CARPETA, "para la carpeta")
        _comprobar_repetida(carpetas, nombre)
        nueva = {"id": uuid.uuid4().hex[:10], "nombre": nombre}
        _escribir(_fichero_carpetas(), carpetas + [nueva])
    return nueva


def renombrar_carpeta(carpeta_id, nombre):
    with _candado:
        carpetas = _leer_carpetas()
        carpeta = _buscar_carpeta(carpetas, carpeta_id)
        nombre = _limpiar(nombre, MAX_CARPETA, "para la carpeta")
        _comprobar_repetida(carpetas, nombre, salvo=carpeta_id)
        carpeta["nombre"] = nombre
        _escribir(_fichero_carpetas(), carpetas)
    return carpeta


def borrar_carpeta(carpeta_id):
    """Borra la carpeta. Sus canciones no se borran: quedan sin carpeta."""
    with _candado:
        carpetas = _leer_carpetas()
        _buscar_carpeta(carpetas, carpeta_id)
        for meta in motor.listar_canciones():
            if meta.get("carpeta") == carpeta_id:
                meta["carpeta"] = None
                _escribir(motor.CANCIONES / meta["id"] / "meta.json", meta)
        _escribir(_fichero_carpetas(), [c for c in carpetas if c["id"] != carpeta_id])
