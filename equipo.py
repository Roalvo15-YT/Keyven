"""Qué tarjetas gráficas tiene este PC. Se pregunta a DirectX, sin cargar PyTorch."""

import ctypes
import functools
import sys
import uuid

NVIDIA, AMD, INTEL, MICROSOFT = 0x10DE, 0x1002, 0x8086, 0x1414
_POR_SOFTWARE = 2  # DXGI_ADAPTER_FLAG_SOFTWARE


class _Descripcion(ctypes.Structure):  # DXGI_ADAPTER_DESC1
    _fields_ = [
        ("nombre", ctypes.c_wchar * 128),
        ("fabricante", ctypes.c_uint), ("modelo", ctypes.c_uint),
        ("subsistema", ctypes.c_uint), ("revision", ctypes.c_uint),
        ("memoria_propia", ctypes.c_size_t), ("memoria_sistema", ctypes.c_size_t),
        ("memoria_compartida", ctypes.c_size_t),
        ("luid_baja", ctypes.c_uint32), ("luid_alta", ctypes.c_int32),
        ("banderas", ctypes.c_uint),
    ]


def _metodo(objeto, numero, *tipos):
    """La función número `numero` de la tabla de un objeto COM."""
    tabla = ctypes.cast(objeto, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
    funcion = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, *tipos)(tabla[numero])
    return lambda *args: funcion(objeto, *args)


def _preguntar_a_directx():
    iid = (ctypes.c_ubyte * 16)(*uuid.UUID("770aae78-f26f-4dba-a829-253c83d1b387").bytes_le)
    fabrica = ctypes.c_void_p()  # IDXGIFactory1
    if ctypes.windll.dxgi.CreateDXGIFactory1(iid, ctypes.byref(fabrica)) != 0:
        return []
    encontradas = []
    try:
        enumerar = _metodo(fabrica, 12, ctypes.c_uint, ctypes.POINTER(ctypes.c_void_p))  # EnumAdapters1
        for indice in range(16):
            adaptador = ctypes.c_void_p()
            if enumerar(indice, ctypes.byref(adaptador)) != 0:
                break
            try:
                d = _Descripcion()
                describir = _metodo(adaptador, 10, ctypes.POINTER(_Descripcion))  # GetDesc1
                if describir(ctypes.byref(d)) == 0 and not d.banderas & _POR_SOFTWARE \
                        and d.fabricante != MICROSOFT:
                    encontradas.append({"nombre": d.nombre.strip(), "fabricante": d.fabricante,
                                        "memoria": d.memoria_propia, "indice": indice})
            finally:
                _metodo(adaptador, 2)()  # Release
    finally:
        _metodo(fabrica, 2)()
    return encontradas


@functools.lru_cache(maxsize=1)
def tarjetas():
    """[{nombre, fabricante, memoria, indice}], de la mejor a la peor.

    `indice` es el número con el que DirectML conoce cada una. Primero las NVIDIA
    y después, las de más memoria propia (las dedicadas antes que las integradas).
    """
    if sys.platform != "win32":
        return []
    try:
        encontradas = _preguntar_a_directx()
    except OSError:
        return []
    return sorted(encontradas, key=lambda t: (t["fabricante"] != NVIDIA, -t["memoria"]))
