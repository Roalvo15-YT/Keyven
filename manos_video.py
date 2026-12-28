"""Qué mano toca cada nota, leído de los colores del vídeo.

Muchos tutoriales pintan de un color las notas de la mano izquierda y de otro las de la
derecha. Aquí se busca el teclado en la imagen, se mira qué color toma cada tecla (o la
barra que cae sobre ella) cuando suena una nota y, si salen dos colores bien distintos,
cada uno es una mano. Si el vídeo no lo enseña, no se inventa nada.
"""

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

    # Para el recorrido completo basta la franja del teclado y lo que tiene justo encima.
    arriba = min(f.min() for f, _c in miradas.values())
    abajo = max(f.max() for f, _c in miradas.values()) + 1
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
        hechas += 1
        if not hechas % 300:
            resumir()
            avisar(min(hechas / total, 1))
    resumir()
    if hechas < FPS:
        return {"motivo": "no se puede leer la imagen"}

    return {"semitonos": [s for s, _x, _negra in teclas],
            "miradas": {nombre: _encendidas(np.concatenate(bloques[nombre]), reposos[nombre])
                        for nombre in miradas}}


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
