"""Las notas y las manos de un tutorial, leídas de su imagen.

Muchos tutoriales pintan de un color las notas de la mano izquierda y de otro las de la
derecha. Aquí se busca el teclado en la imagen, se mira qué color toma cada tecla (o la
barra que cae sobre ella) cuando suena una nota y, si salen dos colores bien distintos,
cada uno es una mano. Si además las barras se ven limpias y cuadran con el sonido, las
notas salen de ellas: es lo que el tutorial enseña a tocar. Si el vídeo no lo enseña, no
se inventa nada.
"""

import math
import subprocess

import numpy as np

ANCHO, ALTO = 854, 480  # todos los vídeos se miran a este tamaño
FPS = 30

# Posición de cada tecla negra dentro de su octava, contada en teclas blancas desde Do.
NEGRAS = (1, 2, 4, 5, 6)  # Do#, Re#, Fa#, Sol#, La#
SEMITONO_NEGRA = (1, 3, 6, 8, 10)
SEMITONO_BLANCA = (0, 2, 4, 5, 7, 9, 11)
# Huecos entre negras seguidas: 0 corto (una blanca), 1 largo (dos).
CICLO = (0, 1, 0, 0, 1)

MINIMO_TOCADAS = 0.6  # parte de las notas que hay que ver encenderse
MINIMO_JUNTAS = 0.9  # parte de las notas cuyo color está cerca de uno de los dos
CERCA = 18  # grados de tono
SEPARACION = 22  # grados entre los dos colores
ALTURA = 5  # semitonos que la derecha toca por encima de la izquierda, de media
A_LA_VEZ = 0.5  # parte de las notas que tienen el otro color sonando cerca (±4 s)
PARECIDO = 0.55  # coincidencia mínima con el reparto automático
SATURACION = 0.17  # por debajo es blanco o gris, no un color
DESFASE = 27  # fotogramas que puede adelantarse o retrasarse lo que se ve

# Las barras que caen, para sacar de ellas las notas.
REFERENCIA = 70  # se leen en la fila que está estos píxeles por encima del teclado (más abajo hay brillos)
TIRA = 96  # alto de la franja con la que se mide a qué velocidad caen
LETRA = 40  # un corte más corto y claro que esto es la letra escrita en la barra
MINIMO_BARRA = 0.8  # fotogramas que dura, como poco, una barra
ARMONICOS = (12, 19, 24, 28, 31)  # semitonos: lo que el audio se suele inventar por encima de una nota
# Para que las notas salgan del vídeo hace falta que las barras y el sonido digan casi lo mismo:
# (parte de las barras que el audio también oye, parte de las notas del audio que tienen barra).
DE_FIAR = ((0.93, 0.85), (0.85, 0.97))


# ---------- Leer el vídeo ----------

def _fotogramas(ffmpeg, ruta, filtro, ancho, alto, antes=()):
    """Fotogramas RGB de uno en uno. `antes` son opciones para la lectura.

    Se descodifica con el procesador a propósito: a 480p es de cuatro a ocho veces
    más rápido que con la tarjeta, que además queda libre para reconocer las notas.
    """
    orden = [ffmpeg, "-v", "error", "-nostdin", *antes, "-i", str(ruta), "-an", "-vf", filtro,
             "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]
    proceso = subprocess.Popen(orden, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    bytes_por_foto = ancho * alto * 3
    try:
        while True:
            datos = proceso.stdout.read(bytes_por_foto)
            if len(datos) < bytes_por_foto:
                return
            yield np.frombuffer(datos, np.uint8).reshape(alto, ancho, 3)
    finally:
        proceso.stdout.close()
        proceso.kill()
        proceso.wait()


def _repartidas(fotogramas):
    """Entre 80 y 160 fotogramas repartidos por todo el vídeo, sin guardar el resto."""
    guardadas, paso = [], 1
    for i, foto in enumerate(fotogramas):
        if i % paso == 0:
            guardadas.append(foto)
            if len(guardadas) == 160:
                guardadas, paso = guardadas[::2], paso * 2
    return guardadas


def _muestras(ffmpeg, ruta, duracion):
    """Unas decenas de fotogramas de todo el vídeo, para encontrar el teclado."""
    tamano = f"scale={ANCHO}:{ALTO}"
    # Los fotogramas clave salen casi gratis: no hay que descodificar el resto.
    fotos = _repartidas(_fotogramas(ffmpeg, ruta, tamano, ANCHO, ALTO, antes=["-skip_frame", "nokey"]))
    if len(fotos) < 24:
        cada = max(duracion, 1) / 60
        fotos = _repartidas(_fotogramas(ffmpeg, ruta, f"fps=1/{cada:.3f},{tamano}", ANCHO, ALTO))
    return np.stack(fotos) if fotos else None


# ---------- Encontrar el teclado ----------

def _tramos_oscuros(fila):
    """(centros, anchos) de los tramos oscuros entre claros de una fila de brillos."""
    bajo, alto = np.percentile(fila, (10, 90))
    if alto < 100 or alto - bajo < 55:
        return None
    oscuro = fila < (bajo + alto) / 2
    cambios = np.diff(oscuro.astype(np.int8))
    inicios, finales = np.flatnonzero(cambios == 1) + 1, np.flatnonzero(cambios == -1) + 1
    if not len(inicios) or not len(finales):
        return None
    finales = finales[finales > inicios[0]]
    n = min(len(inicios), len(finales))
    if n < 8:
        return None
    anchos = finales[:n] - inicios[:n]
    tipico = np.median(anchos)
    vale = (anchos > max(2, 0.55 * tipico)) & (anchos < 1.6 * tipico)
    if vale.sum() < 8:
        return None
    return (inicios[:n][vale] + finales[:n][vale] - 1) / 2, anchos[vale]


def _encajar(centros):
    """El tramo más largo que sigue el dibujo de las teclas negras: (desde, cuántas, fase)."""
    huecos = np.diff(centros)
    corto = np.median(huecos[huecos <= np.percentile(huecos, 60)])
    tipos = np.where(huecos < 1.45 * corto, 0, np.where(huecos < 2.6 * corto, 1, 2))
    mejor = (0, 0, 0)
    for fase in range(5):
        seguidos = 0
        for i, tipo in enumerate(tipos):
            seguidos = seguidos + 1 if tipo == CICLO[(fase + i) % 5] else 0
            if seguidos + 1 > mejor[1]:
                desde = i - seguidos + 1
                mejor = (desde, seguidos + 1, (fase + desde) % 5)
    return mejor


def _buscar_teclado(fondo):
    """Dónde están las teclas en la imagen en reposo, o None.

    Devuelve las filas de las negras (y1, y2), la última de las blancas (y3), y el
    origen y el ancho de la rejilla de teclas blancas (x = origen + ancho * posición).
    """
    brillo = fondo @ (0.299, 0.587, 0.114)
    filas = {}
    for y in range(ALTO):
        tramos = _tramos_oscuros(brillo[y])
        if not tramos:
            continue
        centros, anchos = tramos
        desde, cuantas, fase = _encajar(centros)
        if cuantas >= 8:
            filas[y] = (centros[desde:desde + cuantas], anchos[desde:desde + cuantas], fase)

    # Las filas seguidas que ven las mismas teclas forman la banda de las negras.
    bandas = []
    for y, (centros, _anchos, fase) in sorted(filas.items()):
        banda = bandas[-1] if bandas else None
        if (banda and y - banda[-1] <= 2 and len(centros) == len(filas[banda[-1]][0])
                and fase == filas[banda[-1]][2] and np.abs(centros - filas[banda[-1]][0]).max() < 4):
            banda.append(y)
        else:
            bandas.append([y])
    bandas = [b for b in bandas if len(b) >= 10]
    if not bandas:
        return None
    banda = max(bandas, key=lambda b: len(b) * len(filas[b[0]][0]))
    y1, y2 = banda[0], banda[-1]
    centros = np.median([filas[y][0] for y in banda], axis=0)
    ancho_negra = float(np.median([filas[y][1] for y in banda]))
    fase = filas[banda[0]][2]

    posiciones = np.array([NEGRAS[(fase + i) % 5] + 7 * ((fase + i) // 5) for i in range(len(centros))])
    ancho, origen = np.polyfit(posiciones, centros, 1)
    if not 4 <= ancho <= 80:
        return None

    # Las blancas siguen hacia abajo mientras la fila siga siendo mayormente clara.
    columnas = np.clip((origen + ancho * (np.arange(posiciones[0], posiciones[-1]) + 0.5)).astype(int), 0, ANCHO - 1)
    claro = np.median(brillo[y1:y2 + 1][:, columnas].max(axis=0))
    y3 = y2
    while y3 + 1 < ALTO and np.mean(brillo[y3 + 1, columnas] > 0.45 * claro) >= 0.6:
        y3 += 1
    if y3 - y2 < 6:
        return None
    return {"y1": y1, "y2": y2, "y3": y3, "origen": float(origen), "ancho": float(ancho),
            "negra": ancho_negra, "claro": float(claro), "medidas": dict(zip(posiciones.tolist(), centros))}


def _teclas(teclado, fondo):
    """[(semitono contado desde un Do cualquiera, x, es negra)] de las teclas que se ven."""
    brillo = fondo @ (0.299, 0.587, 0.114)
    y2, y3 = teclado["y2"], teclado["y3"]
    fila = brillo[y2 + (y3 - y2) // 4:y2 + 3 * (y3 - y2) // 4 + 1]
    origen, ancho = teclado["origen"], teclado["ancho"]
    blancas = []
    for j in range(int(np.floor(-origen / ancho)), int(np.ceil((ANCHO - origen) / ancho))):
        x = origen + ancho * (j + 0.5)
        if 1 <= x < ANCHO - 1 and np.median(fila[:, int(x)]) > 0.45 * teclado["claro"]:
            blancas.append((j, x))
    if len(blancas) < 14:
        return []
    visibles = {j for j, _x in blancas}
    teclas = [(12 * (j // 7) + SEMITONO_BLANCA[j % 7], x, False) for j, x in blancas]
    for octava in range(min(visibles) // 7 - 1, max(visibles) // 7 + 2):
        for posicion, semitono in zip(NEGRAS, SEMITONO_NEGRA):
            u = posicion + 7 * octava
            if u - 1 in visibles or u in visibles:  # la blanca de su izquierda o la de su derecha
                x = teclado["medidas"].get(u, origen + ancho * u)
                if 1 <= x < ANCHO - 1:
                    teclas.append((12 * octava + semitono, float(x), True))
    return sorted(teclas)


def _puntos(teclado, teclas):
    """Por cada forma de mirar, las filas y columnas que se muestrean de cada tecla."""
    y1, y2, y3 = teclado["y1"], teclado["y2"], teclado["y3"]
    # Las barras se miran a varias alturas: justo encima del teclado suele haber brillos.
    alturas = {"barras": 5, "barras altas": 20, "barras lejanas": 70}
    miradas = {nombre: [] for nombre in ("teclas", *alturas)}
    for _semitono, x, negra in teclas:
        medio = teclado["negra"] * 0.22 if negra else teclado["ancho"] * 0.22
        columnas = (x - medio, x, x + medio)
        desde, alto, partes = (y1, y2 - y1, (0.5, 0.65, 0.8, 0.9)) if negra else (y2, y3 - y2, (0.3, 0.45, 0.6, 0.75))
        miradas["teclas"].append([(desde + alto * f, c) for f in partes for c in columnas])
        estrecho = (x - teclado["ancho"] * 0.15, x, x + teclado["ancho"] * 0.15)
        for nombre, altura in alturas.items():
            miradas[nombre].append([(y1 - altura - d, c) for d in (0, 3, 6, 9) for c in estrecho])
    salida = {}
    for nombre, puntos in miradas.items():
        puntos = np.array(puntos)
        if puntos[..., 0].min() >= 0:  # las barras necesitan sitio por encima del teclado
            salida[nombre] = (np.round(puntos[..., 0]).astype(int),
                              np.clip(np.round(puntos[..., 1]).astype(int), 0, ANCHO - 1))
    return salida


# ---------- Las barras que caen ----------

def _velocidad(tiras):
    """Píxeles que bajan las barras en cada fotograma, o None si no hay nada que caiga a ritmo fijo.

    Es el corrimiento que mejor casa un fotograma con otro. Las barras repetidas a intervalos
    iguales casan con varios: se prueba a uno, dos y tres fotogramas y manda la separación en
    la que más fotogramas coinciden.
    """
    brillo = tiras.max(axis=-1).astype(np.float32).reshape(len(tiras), tiras.shape[1], -1)
    bordes = np.diff(brillo, axis=1)  # solo los bordes: un fondo quieto no cuenta
    alto = bordes.shape[1] // 2
    mejor = (0.0, None)
    for paso in (1, 2, 3):
        votos = []
        for f in range(0, len(bordes) - paso, 7):
            antes, despues = bordes[f][:alto], bordes[f + paso]
            energia = (antes ** 2).sum()
            if energia < 1e5:  # sin barras a la vista
                continue
            errores = np.array([((despues[s:s + alto] - antes) ** 2).sum() for s in range(alto)])
            s = int(np.argmin(errores))
            if not 0 < s < alto - 1 or errores[s] > 0.35 * energia:
                continue
            a, b, c = errores[s - 1:s + 2]
            curva = a - 2 * b + c
            votos.append((s + (0.5 * (a - c) / curva if curva else 0.0)) / paso)
        if len(votos) < 10:
            continue
        v = float(np.median(votos))
        cerca = [x for x in votos if abs(x - v) < 0.1 * v]
        if len(cerca) / len(votos) > mejor[0]:
            mejor = (len(cerca) / len(votos), float(np.mean(cerca)))
    return mejor[1] if mejor[0] >= 0.6 else None


class _Cosedor:
    """Cose en una sola imagen lo que las barras van recorriendo, a resolución de píxel.

    De cada fotograma bastan las filas que las barras acaban de bajar: la muestra `i` de la
    imagen cosida cruza la fila de referencia en el fotograma (i - adelanto) / velocidad.
    """

    def __init__(self):
        self.esperan, self.trozos = [], []  # las franjas enteras, hasta saber la velocidad
        self.velocidad, self.adelanto, self.hechas, self.vistas = None, 0, 0, 0

    def anadir(self, franja, pasadas=None):
        """`franja` acaba en la fila de referencia; `pasadas`, del primer fotograma, va por debajo."""
        if pasadas is not None:  # las notas que al empezar ya habían cruzado la referencia
            self.trozos.append(pasadas[::-1].copy())
            self.adelanto = len(pasadas)
        self.vistas += 1
        if self.velocidad:
            self._coser(franja)
        elif self.vistas <= 2700:  # un minuto y medio sin ver caer nada: no hay barras
            self.esperan.append(franja)
            if not self.vistas % 900:
                self._medir()

    def _medir(self):
        self.velocidad = _velocidad(np.stack(self.esperan)) if len(self.esperan) > 3 else None
        if self.velocidad:
            for franja in self.esperan:
                self._coser(franja)
            self.esperan = []

    def _coser(self, franja):
        f, v = self.hechas, self.velocidad
        muestras = np.arange(math.ceil(f * v), math.ceil((f + 1) * v))
        filas = len(franja) - 1 - np.round(muestras - f * v).astype(int)
        self.trozos.append(franja[np.clip(filas, 0, len(franja) - 1)])
        self.hechas += 1

    def terminar(self):
        """La imagen cosida (muestra, tecla, 3 puntos, RGB), o None si no caen barras."""
        if not self.velocidad and self.esperan:
            self._medir()
        return np.concatenate(self.trozos) if self.velocidad else None


def _tramos(mascara):
    """(inicios, finales) de los tramos seguidos de una fila de ciertos y falsos."""
    cambios = np.diff(np.concatenate(([0], mascara.astype(np.int8), [0])))
    return np.flatnonzero(cambios == 1), np.flatnonzero(cambios == -1)


def _barras(rollo, velocidad):
    """[(tecla, muestra en que empieza, en que acaba, tono)] de cada barra de la imagen cosida."""
    barras = []
    for k in range(rollo.shape[1]):
        colores = rollo[:, k]  # (muestra, 3 puntos: borde, centro y borde, RGB)
        reposo = np.percentile(colores[::7], 20, axis=0)
        activa, tono = _encendidas(colores, reposo)
        encendida = activa[:, 0] & activa[:, 2]
        if not encendida.any():
            continue
        # Dos negras vecinas pueden tapar los dos bordes de una blanca: en su centro tiene que haber algo.
        centro = np.linalg.norm(colores[:, 1] - reposo[1], axis=-1) > 60
        brillo = colores[:, [0, 2]].max(axis=(1, 2)).astype(np.float32)
        # La letra escrita en la barra la parte en dos, pero es clara; entre dos notas el hueco es oscuro.
        inicios, finales = _tramos(encendida)
        for a, b, siguiente in zip(inicios[:-1], finales[:-1], inicios[1:]):
            if siguiente - b <= LETRA and brillo[b:siguiente].min() >= 0.6 * np.median(brillo[a:b]):
                encendida[b:siguiente] = True
        for i, j in zip(*_tramos(encendida)):
            # Y al revés: dos repeticiones pegadas las separa una rayita más oscura.
            for a, b in zip(*_tramos(brillo[i:j] >= 0.6 * np.median(brillo[i:j]))):
                a, b = int(a + i), int(b + i)
                if b - a >= MINIMO_BARRA * velocidad and centro[a:b].mean() > 0.5:
                    barras.append((k, a, b, _media_tonos(tono[a:b, 0])))
    return barras


# ---------- Colores ----------

def _tono(rgb):
    """Tono en grados (0-360) y saturación (0-1) de colores (..., 3)."""
    r, g, b = (rgb[..., i].astype(np.float32) for i in range(3))
    maximo, minimo = rgb.max(axis=-1).astype(np.float32), rgb.min(axis=-1).astype(np.float32)
    rango = np.maximum(maximo - minimo, 1e-6)
    tono = np.where(maximo == r, (g - b) / rango % 6,
                    np.where(maximo == g, (b - r) / rango + 2, (r - g) / rango + 4)) * 60
    return tono, (maximo - minimo) / np.maximum(maximo, 1)


def _distancia(a, b):
    """Grados entre dos tonos."""
    return np.abs((a - b + 180) % 360 - 180)


def _media_tonos(tonos):
    rad = np.radians(tonos)
    return float(np.degrees(np.arctan2(np.sin(rad).sum(), np.cos(rad).sum())) % 360)


def _encendidas(colores, reposo):
    """Qué teclas están pintadas en cada fotograma y de qué tono."""
    tono, saturacion = _tono(colores)
    cambio = np.linalg.norm(colores.astype(np.float32) - reposo, axis=-1)
    return (cambio > 60) & (saturacion > SATURACION) & (colores.max(axis=-1) > 90), tono


# ---------- Casar lo que se ve con lo que suena ----------

def _casar(activa, tono, semitonos, notas):
    """Busca la octava y el desfase, y devuelve el tono visto para cada nota (o NaN)."""
    n_fotos, n_teclas = activa.shape
    empieza = activa.copy()
    empieza[1:] &= ~activa[:-1] | (_distancia(tono[1:], tono[:-1]) > 25)
    cerca = empieza.copy()
    for d in (1, 2):
        cerca[d:] |= empieza[:-d]
        cerca[:-d] |= empieza[d:]

    alturas = np.array([n["p"] for n in notas])
    fotos = np.round(np.array([n["t"] for n in notas]) * FPS).astype(int)
    columna = {s: i for i, s in enumerate(semitonos)}

    mejor = (-1, 0, None)  # (aciertos, desfase, tecla de cada nota)
    for octava in range(-10, 21):
        teclas = np.array([columna.get(p - 12 * octava, -1) for p in alturas])
        if np.mean(teclas >= 0) < 0.8:
            continue
        for desfase in sorted(range(-DESFASE, DESFASE + 1), key=abs):  # a igualdad, el más pequeño
            donde = fotos + desfase
            vale = (teclas >= 0) & (donde >= 0) & (donde < n_fotos)
            aciertos = int(cerca[donde[vale], teclas[vale]].sum())
            if aciertos > mejor[0]:
                mejor = (aciertos, desfase, teclas)
    if mejor[2] is None:
        return None, None
    _aciertos, desfase, teclas = mejor

    vistos = np.full(len(notas), np.nan)
    for i, (nota, tecla) in enumerate(zip(notas, teclas)):
        if tecla < 0:
            continue
        esperado = fotos[i] + desfase
        # Si se ve empezar cerca, se mira desde ahí; si la tecla ya venía encendida, un poco después.
        cerca_de = [f for f in range(max(esperado - 3, 0), min(esperado + 4, n_fotos)) if empieza[f, tecla]]
        inicio = min(cerca_de, key=lambda f: abs(f - esperado)) if cerca_de else esperado + 1
        largo = int(np.clip(round(nota["d"] * FPS), 2, 5))
        tramo = slice(max(inicio, 0), max(inicio + largo, 0))
        encendida = activa[tramo, tecla]
        if len(encendida) and encendida.mean() >= 0.5:
            vistos[i] = _media_tonos(tono[tramo, tecla][encendida])
    return vistos, teclas


def _dos_colores(tonos):
    """Los dos tonos principales y qué parte de las notas queda cerca de alguno, o None."""
    cuenta = np.histogram(tonos, bins=72, range=(0, 360))[0].astype(float)
    suave = cuenta + np.roll(cuenta, 1) + np.roll(cuenta, -1)
    centros = np.arange(72) * 5 + 2.5
    primero = centros[np.argmax(suave)]
    lejos = np.where(_distancia(centros, primero) >= SEPARACION, suave, 0)
    if not lejos.any():
        return None
    dos = [primero, centros[np.argmax(lejos)]]
    for _ in range(10):
        grupo = _distancia(tonos, dos[1]) < _distancia(tonos, dos[0])
        if grupo.all() or not grupo.any():
            return None
        dos = [_media_tonos(tonos[~grupo]), _media_tonos(tonos[grupo])]
    juntas = np.mean(np.minimum(_distancia(tonos, dos[0]), _distancia(tonos, dos[1])) <= CERCA)
    return dos, grupo, float(juntas)


def _colores_a_manos(vistos, notas, automatico):
    """De los tonos vistos a las manos. Devuelve (manos, informe); manos es None si no vale."""
    hay = ~np.isnan(vistos)
    informe = {"vistas": round(float(hay.mean()), 3)}
    if hay.mean() < MINIMO_TOCADAS or hay.sum() < 20:
        return None, {**informe, "motivo": "se ven encenderse pocas notas"}
    colores = _dos_colores(vistos[hay])
    if not colores:
        return None, {**informe, "motivo": "un solo color"}
    dos, grupo, juntas = colores
    informe.update(colores=[round(c) for c in dos], juntas=round(juntas, 3))
    if _distancia(dos[0], dos[1]) < SEPARACION:
        return None, {**informe, "motivo": "los colores se parecen demasiado"}
    if juntas < MINIMO_JUNTAS:
        return None, {**informe, "motivo": "hay más de dos colores"}
    if min(grupo.mean(), 1 - grupo.mean()) < 0.06:
        return None, {**informe, "motivo": "casi todo es de un color"}

    alturas = np.array([n["p"] for n in notas])[hay]
    medias = [alturas[~grupo].mean(), alturas[grupo].mean()]
    informe["separacion"] = round(float(abs(medias[0] - medias[1])), 1)
    if abs(medias[0] - medias[1]) < ALTURA:
        return None, {**informe, "motivo": "los dos colores no separan grave de agudo"}
    izquierda = grupo == bool(medias[1] < medias[0])
    indices = np.flatnonzero(hay)
    # Dos manos suenan a la vez. Si cada color va por su tramo de la canción, son otra cosa.
    momentos = np.array([notas[i]["t"] for i in indices])
    cuando = [np.sort(momentos[~grupo]), np.sort(momentos[grupo])]
    juntos = [np.searchsorted(cuando[not g], t + 4) > np.searchsorted(cuando[not g], t - 4)
              for t, g in zip(momentos, grupo)]
    informe["a la vez"] = round(float(np.mean(juntos)), 3)
    if informe["a la vez"] < A_LA_VEZ:
        return None, {**informe, "motivo": "los colores cambian por tramos, no por manos"}

    manos = [None] * len(notas)
    for i, es_izquierda in zip(indices, izquierda):
        manos[i] = "I" if es_izquierda else "D"
    informe["parecido"] = round(float(np.mean([manos[i] == automatico[i] for i in indices])), 3)
    if informe["parecido"] < PARECIDO:
        return None, {**informe, "motivo": "los colores no parecen ser las manos"}

    # Las que no se han visto: la mano que esté tocando más cerca en ese momento.
    instantes = np.array([notas[i]["t"] for i in indices])
    orden = np.argsort(instantes)
    instantes, indices = instantes[orden], indices[orden]
    for i, nota in enumerate(notas):
        if manos[i]:
            continue
        a, b = np.searchsorted(instantes, (nota["t"] - 1.5, nota["t"] + 1.5))
        distancia = {}
        for j in indices[a:b]:
            d = abs(notas[j]["p"] - nota["p"]) + abs(notas[j]["t"] - nota["t"])
            distancia[manos[j]] = min(d, distancia.get(manos[j], d))
        manos[i] = min(distancia, key=distancia.get) if distancia else automatico[i]
    return manos, informe


# ---------- Todo junto ----------

def mirar(ruta, duracion, ffmpeg, avisar=lambda parte: None):
    """Recorre el vídeo y apunta qué teclas se pintan en cada momento y de qué color.

    No necesita las notas, así que puede hacerse mientras se reconocen. Devuelve lo que
    espera `repartir`, o {"motivo": ...} si no hay teclado que mirar.
    """
    muestras = _muestras(ffmpeg, ruta, duracion)
    if muestras is None:
        return {"motivo": "no se puede leer la imagen"}

    # La imagen "en reposo": lo que se mueve (barras, manos) desaparece con la mediana.
    fondo = np.median(muestras, axis=0)
    teclado = _buscar_teclado(fondo)
    teclas = _teclas(teclado, fondo) if teclado else []
    if not teclas:
        return {"motivo": "no se encuentra el teclado"}
    miradas = _puntos(teclado, teclas)

    reposos = {}
    for nombre, (filas, columnas) in miradas.items():
        colores = np.median(muestras[:, filas, columnas], axis=2)  # (foto, tecla, 3)
        saturacion = _tono(colores)[1]
        # El color sin tocar: el de los fotogramas en los que la tecla está menos teñida.
        orden = np.argsort(saturacion, axis=0)[:max(1, len(colores) // 3)]
        reposos[nombre] = np.median(np.take_along_axis(colores, orden[..., None], axis=0), axis=0)

    # Las barras: en cada tecla, dos puntos junto a los bordes (las letras van en medio) y el centro.
    referencia = teclado["y1"] - REFERENCIA
    franja = min(TIRA, referencia)
    cosedor = _Cosedor() if franja >= 48 else None
    anchos = [teclado["negra"] if negra else teclado["ancho"] for _s, _x, negra in teclas]
    puntos = np.array([(x - 0.33 * ancho, x, x + 0.33 * ancho) for (_s, x, _negra), ancho in zip(teclas, anchos)])
    puntos = np.clip(np.round(puntos).astype(int), 0, ANCHO - 1)

    # Para el recorrido completo basta la franja del teclado y lo que tiene encima.
    arriba = min(f.min() for f, _c in miradas.values())
    abajo = max(f.max() for f, _c in miradas.values()) + 1
    if cosedor:
        arriba = min(arriba, referencia - franja)
    arriba -= arriba % 2
    alto = min((abajo - arriba + 1) // 2 * 2, ALTO - arriba)
    filtro = f"fps={FPS},scale={ANCHO}:{ALTO},crop={ANCHO}:{alto}:0:{arriba}"

    total = max(1, int(duracion * FPS))
    bloques = {nombre: [] for nombre in miradas}
    pendientes = {nombre: [] for nombre in miradas}

    def resumir():
        for nombre, fotos in pendientes.items():
            if fotos:
                bloques[nombre].append(np.median(np.stack(fotos), axis=2).astype(np.uint8))
                fotos.clear()

    hechas = 0
    for foto in _fotogramas(ffmpeg, ruta, filtro, ANCHO, alto):
        for nombre, (filas, columnas) in miradas.items():
            pendientes[nombre].append(foto[filas - arriba, columnas])
        if cosedor:
            cosedor.anadir(foto[referencia - franja - arriba:referencia - arriba, puntos],
                           None if hechas else foto[referencia - arriba:teclado["y1"] - 4 - arriba, puntos])
        hechas += 1
        if not hechas % 300:
            resumir()
            avisar(min(hechas / total, 1))
    resumir()
    if hechas < FPS:
        return {"motivo": "no se puede leer la imagen"}

    barras, rollo = [], cosedor.terminar() if cosedor else None
    if rollo is not None:
        v, adelanto = cosedor.velocidad, cosedor.adelanto
        barras = [(teclas[k][0], (a - adelanto) / v, (b - adelanto) / v, tono)  # en fotogramas
                  for k, a, b, tono in _barras(rollo, v)]

    return {"semitonos": [s for s, _x, _negra in teclas],
            "miradas": {nombre: _encendidas(np.concatenate(bloques[nombre]), reposos[nombre])
                        for nombre in miradas},
            "barras": barras}


def repartir(visto, notas, automatico):
    """Qué mano ("I" o "D") toca cada nota según lo que ha apuntado `mirar`.

    Devuelve (manos, informe). `manos` es None si el vídeo no lo enseña; `automatico`
    es el reparto sin mirar la imagen, que sirve para desconfiar de colores raros.
    """
    if "motivo" in visto:
        return None, visto
    mejor, informes = None, {}
    for nombre, (activa, tono) in visto["miradas"].items():
        vistos, _teclas_de_notas = _casar(activa, tono, visto["semitonos"], notas)
        if vistos is None:
            informes[nombre] = {"motivo": "el teclado no llega a las notas que suenan"}
            continue
        manos, informe = _colores_a_manos(vistos, notas, automatico)
        informes[nombre] = informe
        if manos:
            puntuacion = informe["vistas"] * informe["juntas"]
            if mejor is None or puntuacion > mejor[0]:
                mejor = (puntuacion, manos, {"mirando": nombre, **informe})
    if mejor:
        return mejor[1], mejor[2]
    return None, informes


# ---------- Las notas, tal como las enseña el vídeo ----------

def _casar_barras(barras, notas):
    """(octava, desfase en fotogramas) con los que más barras empiezan donde empieza una nota, o None."""
    semitonos = sorted({b[0] for b in barras})
    columna = {s: i for i, s in enumerate(semitonos)}
    limite = 120  # fotogramas: las barras cruzan la referencia antes de que la nota suene
    alturas = np.array([n["p"] for n in notas])
    fotos = np.round(np.array([n["t"] for n in notas]) * FPS).astype(int)
    primera = min(int(min(b[1] for b in barras)), int(fotos.min()) - limite) - 3
    ultima = max(int(max(b[1] for b in barras)), int(fotos.max()) + limite) + 3
    cerca = np.zeros((ultima - primera + 1, len(semitonos)), bool)
    for semitono, inicio, _fin, _tono in barras:
        i = int(round(inicio)) - primera
        cerca[max(i - 2, 0):i + 3, columna[semitono]] = True

    mejor = (0, None)
    for octava in range(-10, 21):
        teclas = np.array([columna.get(p - 12 * octava, -1) for p in alturas])
        vale = teclas >= 0
        if vale.mean() < 0.5:
            continue
        for desfase in sorted(range(-limite, limite + 1), key=abs):
            aciertos = int(cerca[fotos[vale] + desfase - primera, teclas[vale]].sum())
            if aciertos > mejor[0]:
                mejor = (aciertos, (octava, desfase))
    return mejor[1]


def _ajustar_sincronia(video, notas):
    """La imagen puede irse adelantando o atrasando: se corrige con el error típico de cada tramo."""
    por_tecla = {}
    for barra in video:
        por_tecla.setdefault(barra["p"], []).append(barra["t"])
    por_tecla = {p: np.array(t) for p, t in por_tecla.items()}
    errores = []
    for n in notas:
        if n["p"] in por_tecla:
            e = n["t"] - por_tecla[n["p"]]
            menor = e[np.argmin(np.abs(e))]
            if abs(menor) < 0.2:
                errores.append((n["t"], menor))
    if not errores:
        return
    cuando, cuanto = np.array(errores).T
    centros = np.arange(0, cuando.max() + 8, 8.0)
    tramos = [np.abs(cuando - c) < 6 for c in centros]
    valores = np.array([np.median(cuanto[t]) if t.sum() >= 5 else np.nan for t in tramos])
    hay = ~np.isnan(valores)
    if hay.any():
        for barra in video:
            barra["t"] += float(np.interp(barra["t"], centros[hay], valores[hay]))


def _separar(notas):
    """Deja un respiro entre dos pulsaciones de la misma tecla, para que no se tomen por una sola."""
    ultima, salida = {}, []
    for n in sorted(notas, key=lambda n: (n["t"], n["p"])):
        previa = ultima.get(n["p"])
        if previa:
            if n["t"] - previa["t"] < 0.08:
                continue
            previa["d"] = round(min(previa["d"], n["t"] - previa["t"] - 0.04), 3)
        ultima[n["p"]] = n
        salida.append(n)
    return salida


def seguir(visto, notas, automatico):
    """Las notas de la canción tal como las enseña el vídeo, con la mano en "mv".

    `notas` son las reconocidas en el audio y `automatico` una función que las reparte entre
    las manos. Devuelve (notas, informe); `notas` es None si las barras no se ven lo bastante
    claras como para fiarse, y entonces solo se le pide al vídeo la mano de cada nota.
    Del audio quedan el momento exacto, la fuerza y los tramos en los que el vídeo no enseña
    las notas (una pantalla final, por ejemplo).
    """
    barras = visto.get("barras")
    casado = _casar_barras(barras, notas) if barras and notas else None
    if not casado:
        return None, {"motivo": "no se ven caer barras"}
    octava, desfase = casado
    video = [{"p": s + 12 * octava, "t": (i - desfase) / FPS, "d": (j - i) / FPS, "tono": tono}
             for s, i, j, tono in barras]
    primera, ultima = min(n["t"] for n in notas) - 0.5, max(n["t"] for n in notas) + 1
    video = sorted((b for b in video if primera <= b["t"] <= ultima), key=lambda b: (b["t"], b["p"]))
    _ajustar_sincronia(video, notas)

    oidas = {}
    for n in notas:
        oidas.setdefault(n["p"], []).append(n["t"])

    def suena(altura, t, margen):
        return any(abs(otra - t) <= margen for otra in oidas.get(altura, ()))

    # Una barra muy corta que el audio no oye ni de lejos es una chispa, no una nota.
    video = [b for b in video if b["d"] >= 0.12
             or any(suena(b["p"] + s, b["t"], 0.1) for s in (0, *ARMONICOS, *(-a for a in ARMONICOS)))]

    # ¿Se ve cada nota del audio? Los armónicos no cuentan: casi siempre son inventados.
    por_tecla = {}
    for b in video:
        por_tecla.setdefault(b["p"], []).append(b)
    se_ve = np.array([any(b["t"] - 0.1 <= n["t"] <= b["t"] + b["d"] + 0.05 for b in por_tecla.get(n["p"], ()))
                      for n in notas])
    primaria = np.array([not any(suena(n["p"] - a, n["t"], 0.05) for a in ARMONICOS) for n in notas])
    momentos = np.array([n["t"] for n in notas])
    t_primarias, v_primarias = momentos[primaria], se_ve[primaria]

    def a_la_vista(t):
        """Falso donde el vídeo deja de enseñar las notas."""
        cerca = np.abs(t_primarias - t) <= 2.5
        return not cerca.any() or v_primarias[cerca].mean() >= 0.7

    con_video = np.array([a_la_vista(t) for t in momentos])
    video = [b for b in video if a_la_vista(b["t"])]

    libres = {}
    for i, n in enumerate(notas):
        libres.setdefault(n["p"], []).append(i)
    for b in video:
        candidatas = [i for i in libres.get(b["p"], ()) if abs(notas[i]["t"] - b["t"]) <= 0.1]
        b["audio"] = min(candidatas, key=lambda i: abs(notas[i]["t"] - b["t"])) if candidatas else None
        if candidatas:
            libres[b["p"]].remove(b["audio"])

    # Una barra sin su nota pero con un armónico a la vez: ahí se equivocó el audio.
    avaladas = [b["audio"] is not None or any(suena(b["p"] + a, b["t"], 0.1) for a in ARMONICOS) for b in video]
    informe = {
        "barras": len(video),
        "avaladas": round(float(np.mean(avaladas)), 3) if video else 0.0,
        "cubre": round(float(se_ve[primaria & con_video].mean()), 3) if (primaria & con_video).any() else 0.0,
        "sin video": round(float(1 - con_video.mean()), 3),
    }
    if informe["sin video"] > 0.3 or not any(informe["avaladas"] >= a and informe["cubre"] >= c for a, c in DE_FIAR):
        return None, {**informe, "motivo": "las barras no cuadran con el sonido"}

    fuerza = int(np.median([n["v"] for n in notas]))
    nuevas = []
    for b in video:
        oida = notas[b["audio"]] if b["audio"] is not None else None
        nuevas.append({"p": b["p"], "t": round(max(oida["t"] if oida else b["t"], 0), 3),
                       "d": round(max(b["d"], 0.05), 3), "v": max(oida["v"] if oida else fuerza, 20),
                       "tono": b["tono"]})
    usadas = {b["audio"] for b in video}
    nuevas += [{"p": n["p"], "t": n["t"], "d": n["d"], "v": n["v"], "tono": np.nan}
               for i, n in enumerate(notas) if not con_video[i] and i not in usadas]
    nuevas = _separar(nuevas)

    vistos = np.array([n.pop("tono") for n in nuevas], dtype=float)
    manos, colores = _colores_a_manos(vistos, nuevas, automatico(nuevas))
    informe.update(colores)
    if not manos:
        return None, informe
    for n, mano in zip(nuevas, manos):
        n["mv"] = mano
    return nuevas, informe
