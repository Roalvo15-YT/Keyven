"""Dibuja la fuente Keyven: un trazo fino, cabezas de nota al pie de las astas y
barras de corcheas uniendo la h, la m y la n.

    python fuente/crear_fuente.py          (necesita fonttools, brotli y pillow)

Escribe fuente/Keyven.ttf (se puede instalar en Windows), web/keyven.woff2 (la que
usa la página) y fuente/muestra.png.
"""
import math
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

CARPETA = Path(__file__).resolve().parent

# Medidas en unidades de la fuente (1000 por cuadratín).
TRAZO = 62
M = TRAZO / 2
BARRA = 108                 # grosor de la barra que une las corcheas
X, H, A, D = 500, 700, 750, -210    # altura de x, mayúsculas, ascendentes y descendentes
APROCHE = 42                # espacio a cada lado de la letra
VUELO = 32                  # lo que una cabeza puede asomar hacia la letra de antes
INCLINACION = 22            # grados de las cabezas de nota
CABEZA = (94, 67)


# ---------- Geometría ----------
# Los contornos exteriores van en sentido horario y los huecos al revés; las piezas
# pueden solaparse, se rellenan juntas.

def elipse(cx, cy, a, b, giro=0, desde=0, hasta=360, paso=5):
    g = math.radians(giro)
    n = max(2, math.ceil(abs(hasta - desde) / paso))
    puntos = []
    for i in range(n + 1):
        t = math.radians(desde + (hasta - desde) * i / n)
        x, y = a * math.cos(t), b * math.sin(t)
        puntos.append((cx + x * math.cos(g) - y * math.sin(g), cy + x * math.sin(g) + y * math.cos(g)))
    return puntos


def curva(p0, p1, p2, p3, n=24):
    """Un tramo de Bézier cúbica convertido en puntos."""
    puntos = []
    for i in range(n + 1):
        t = i / n
        u = 1 - t
        puntos.append(tuple(u ** 3 * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t ** 3 * p3[k]
                            for k in (0, 1)))
    return puntos


def unir(*tramos):
    puntos = list(tramos[0])
    for tramo in tramos[1:]:
        puntos += tramo[1:] if math.dist(puntos[-1], tramo[0]) < 1 else tramo
    return puntos


def _normal(antes, despues):
    dx, dy = despues[0] - antes[0], despues[1] - antes[1]
    largo = math.hypot(dx, dy) or 1
    return -dy / largo, dx / largo


def _desplazar(puntos, normales, distancia):
    return [(p[0] + n[0] * distancia, p[1] + n[1] * distancia) for p, n in zip(puntos, normales)]


# ---------- Piezas ----------
# Cada pieza es (tipo, contornos). Las cabezas ('c') cuentan menos para el espaciado.

def trazo(puntos, grosor=TRAZO):
    """Una línea con grosor y puntas redondas."""
    m = grosor / 2
    normales = [_normal(puntos[max(i - 1, 0)], puntos[min(i + 1, len(puntos) - 1)]) for i in range(len(puntos))]

    def punta(centro, normal):
        angulo = math.degrees(math.atan2(normal[1], normal[0]))
        return elipse(*centro, m, m, desde=angulo, hasta=angulo - 180, paso=12)[1:-1]

    izquierda = _desplazar(puntos, normales, m)
    derecha = _desplazar(puntos, normales, -m)
    contorno = (izquierda + punta(puntos[-1], normales[-1]) + derecha[::-1]
                + punta(puntos[0], (-normales[0][0], -normales[0][1])))
    return ("t", [contorno])


def linea(x1, y1, x2, y2, grosor=TRAZO):
    return trazo([(x1, y1), (x2, y2)], grosor)


def anillo(cx, cy, a, b, grosor=TRAZO):
    puntos = elipse(cx, cy, a, b)[:-1]
    n = len(puntos)
    normales = [_normal(puntos[i - 1], puntos[(i + 1) % n]) for i in range(n)]
    return ("t", [_desplazar(puntos, normales, -grosor / 2)[::-1], _desplazar(puntos, normales, grosor / 2)])


def redonda(cx, cy, a, b, hueco_a, hueco_b, giro=-50):
    """La o es una nota redonda: óvalo derecho con el hueco inclinado."""
    return ("t", [elipse(cx, cy, a, b)[:-1][::-1], elipse(cx, cy, hueco_a, hueco_b, giro)[:-1]])


def punto(cx, cy, a=60, b=46):
    return ("t", [elipse(cx, cy, a, b, INCLINACION)[:-1][::-1]])


def bola(cx, cy):
    return punto(cx, cy, 47, 47)


def ovalo_cabeza(cx, cy, a=CABEZA[0], b=CABEZA[1]):
    return ("c", [elipse(cx, cy, a, b, INCLINACION)[:-1][::-1]])


def _medidas_cabeza():
    g = math.radians(INCLINACION)
    a, b = CABEZA
    return math.hypot(a * math.cos(g), b * math.sin(g)), math.hypot(a * math.sin(g), b * math.cos(g))


def cabeza(x, base=0):
    """Cabeza de negra pegada a la izquierda del asta que está en x."""
    medio_ancho, medio_alto = _medidas_cabeza()
    return ovalo_cabeza(x + M - medio_ancho, base + medio_alto - 10)


def nota(x, arriba, base=0):
    """Un asta con su cabeza: la figura que se repite en toda la fuente."""
    return [linea(x, base + 74, x, arriba - M), cabeza(x, base)]


def palo(x, abajo, arriba):
    return linea(x, abajo + M, x, arriba - M)


def placa(vertices, radio=16):
    """Polígono macizo (en sentido horario) con las esquinas redondeadas."""
    puntos = []
    n = len(vertices)
    for i, v in enumerate(vertices):
        antes, despues = vertices[i - 1], vertices[(i + 1) % n]

        def hacia(otro):
            d = math.dist(v, otro)
            r = min(radio, d / 2)
            return v[0] + (otro[0] - v[0]) * r / d, v[1] + (otro[1] - v[1]) * r / d

        a, b = hacia(antes), hacia(despues)
        puntos += curva(a, v, v, b, n=6)
    return ("t", [puntos])


def barra(x1, x2, arriba):
    izquierda, derecha, abajo = x1 - M, x2 + M, arriba - BARRA
    return placa([(izquierda, arriba), (derecha, arriba), (derecha, abajo), (izquierda, abajo)])


def acento(x, y):
    return linea(x - 28, y, x + 55, y + 108, 58)


def dieresis(x, y):
    return [punto(x - 90, y + 55, 52, 42), punto(x + 90, y + 55, 52, 42)]


def virgulilla(x, y):
    return trazo(curva((x - 105, y + 20), (x - 50, y + 125), (x + 50, y - 15), (x + 105, y + 90)), 56)


def girada(piezas, cx, cy):
    """Las mismas piezas dadas la vuelta (para ¿ y ¡)."""
    return [(tipo, [[(2 * cx - x, 2 * cy - y) for x, y in c] for c in contornos]) for tipo, contornos in piezas]


# ---------- Letras ----------

def minusculas():
    g = {}
    bowl = lambda cx=226: anillo(cx, 250, 195, 227)
    g["a"] = [bowl(), palo(421, 0, X)]
    g["b"] = [palo(31, 0, A),     # la b es un bemol
              trazo(unir(curva((31, 270), (151, 400), (361, 370), (349, 235)),
                         curva((349, 235), (339, 135), (191, 100), (31, M))))]
    g["c"] = [trazo(elipse(236, 250, 205, 227, desde=48, hasta=312)), bola(373, 419)]
    g["d"] = [bowl(), palo(421, 0, A)]
    g["e"] = [trazo(elipse(236, 250, 205, 227, desde=3, hasta=322)), linea(31, 262, 441, 262)]
    g["f"] = nota(150, A) + [     # el remate de la f es el corchete de una corchea
        trazo(curva((150, A - M), (162, A - 100), (298, A - 105), (296, A - 195)), 64),
        linea(55, X - M, 290, X - M)]
    g["g"] = [bowl(), trazo(unir([(421, X - M), (421, -55)], elipse(261, -55, 160, 124, desde=0, hasta=-145))),
              bola(130, -126)]
    g["h"] = nota(31, A) + nota(321, X) + [barra(31, 321, X)]
    g["i"] = nota(150, X) + [punto(150, X + 150, 66, 50)]
    g["j"] = [trazo(unir([(220, X - M), (220, -55)], elipse(80, -55, 140, 124, desde=0, hasta=-148))),
              bola(-39, -121), punto(220, X + 150, 66, 50)]
    g["k"] = nota(31, A) + [linea(41, 190, 291, X - M), linea(128, 277, 311, M)]
    g["l"] = nota(31, A)
    g["m"] = nota(31, X) + nota(306, X) + nota(581, X) + [barra(31, 581, X)]
    g["n"] = nota(31, X) + nota(331, X) + [barra(31, 331, X)]
    g["o"] = [redonda(236, 250, 236, 258, 198, 157)]
    g["p"] = nota(31, X, base=D) + [anillo(226, 250, 195, 227)]
    g["q"] = [bowl()] + nota(421, X, base=D)
    g["r"] = nota(31, X) + [trazo(curva((31, 325), (61, 455), (161, 505), (246, 454))), bola(252, 440)]
    g["s"] = [trazo(unir(curva((344, 412), (308, 465), (254, 477), (196, 477)),
                         curva((196, 477), (101, 477), (41, 428), (41, 362)),
                         curva((41, 362), (41, 290), (116, 272), (196, 255)),
                         curva((196, 255), (286, 236), (358, 213), (358, 139)),
                         curva((358, 139), (358, 66), (288, 23), (196, 23)),
                         curva((196, 23), (126, 23), (66, 48), (31, 98))))]
    g["t"] = [trazo(unir([(110, 640), (110, 135)], elipse(215, 135, 105, 112, desde=180, hasta=305))),
              linea(31, X - M, 250, X - M)]
    g["u"] = [trazo(unir([(31, X - M), (31, 180)], elipse(196, 180, 165, 157, desde=180, hasta=360))),
              palo(361, 0, X)]
    g["v"] = [linea(31, X - M, 221, M), linea(221, M, 411, X - M)]
    g["w"] = [linea(31, 469, 171, 31), linea(171, 31, 311, 420), linea(311, 420, 451, 31), linea(451, 31, 591, 469)]
    g["x"] = [linea(31, 469, 371, 31), linea(31, 31, 371, 469)]
    g["y"] = [linea(31, 469, 214, 58), linea(381, 469, 135, -140), ovalo_cabeza(96, -141)]
    g["z"] = [linea(40, 469, 370, 469), linea(370, 469, 40, 31), linea(40, 31, 380, 31)]
    return g


def mayusculas():
    g = {}
    arriba, abajo = H - M, M
    g["A"] = [linea(31, abajo, 290, arriba), linea(290, arriba, 549, abajo), linea(113, 230, 467, 230)]
    g["B"] = nota(31, H) + [
        trazo(unir([(31, arriba), (201, arriba)], curva((201, arriba), (296, arriba), (346, 605), (346, 525)),
                   curva((346, 525), (346, 440), (291, 378), (196, 378)), [(196, 378), (31, 378)])),
        trazo(unir([(31, 378), (221, 378)], curva((221, 378), (326, 378), (386, 300), (386, 205)),
                   curva((386, 205), (386, 105), (321, abajo), (211, abajo)), [(211, abajo), (31, abajo)]))]
    g["C"] = [trazo(elipse(311, 350, 280, 327, desde=46, hasta=314)), bola(505, 585)]
    g["D"] = nota(31, H) + [trazo(unir([(31, arriba), (180, arriba)], elipse(180, 350, 300, 319, desde=90, hasta=-90),
                                       [(180, abajo), (31, abajo)]))]
    g["E"] = nota(31, H) + [linea(31, arriba, 361, arriba), linea(31, 370, 301, 370), linea(31, abajo, 371, abajo)]
    g["F"] = nota(31, H) + [linea(31, arriba, 361, arriba), linea(31, 370, 301, 370)]
    g["G"] = [trazo(elipse(311, 350, 280, 327, desde=46, hasta=360)), bola(505, 585), linea(591, 350, 370, 350)]
    g["H"] = nota(31, H) + nota(451, H) + [linea(31, 370, 451, 370)]
    g["I"] = nota(31, H)
    g["J"] = [trazo(unir([(330, arriba), (330, 185)], elipse(180, 185, 150, 162, desde=0, hasta=-165))), bola(36, 146)]
    g["K"] = nota(31, H) + [linea(31, 300, 361, arriba), linea(148, 431, 381, abajo)]
    g["L"] = nota(31, H) + [linea(31, abajo, 351, abajo)]
    g["M"] = nota(31, H) + nota(551, H) + [linea(31, arriba, 291, 260), linea(291, 260, 551, arriba)]
    g["N"] = nota(31, H) + nota(451, H) + [linea(31, arriba, 451, abajo)]
    g["O"] = [redonda(340, 350, 340, 358, 300, 250)]

    def panza(x=31):
        return trazo(unir([(x, arriba), (211, arriba)], curva((211, arriba), (316, arriba), (376, 600), (376, 505)),
                          curva((376, 505), (376, 410), (316, 345), (211, 345)), [(211, 345), (x, 345)]))

    g["P"] = nota(31, H) + [panza()]
    g["Q"] = [redonda(340, 350, 340, 358, 300, 250), linea(430, 175, 615, -45), ovalo_cabeza(640, -66, 80, 58)]
    g["R"] = nota(31, H) + [panza(), linea(205, 345, 390, abajo)]
    g["S"] = [trazo(unir(curva((426, 590), (381, 655), (316, 677), (241, 677)),
                         curva((241, 677), (121, 677), (46, 610), (46, 520)),
                         curva((46, 520), (46, 420), (141, 390), (241, 365)),
                         curva((241, 365), (356, 337), (446, 300), (446, 195)),
                         curva((446, 195), (446, 95), (356, 23), (241, 23)),
                         curva((241, 23), (151, 23), (76, 60), (31, 125))))]
    g["T"] = [linea(31, arriba, 491, arriba)] + nota(261, H)
    g["U"] = [trazo(unir([(31, arriba), (31, 260)], elipse(281, 260, 250, 237, desde=180, hasta=360),
                         [(531, 260), (531, arriba)]))]
    g["V"] = [linea(31, arriba, 281, abajo), linea(281, abajo, 531, arriba)]
    g["W"] = [linea(31, arriba, 211, abajo), linea(211, abajo, 391, 560), linea(391, 560, 571, abajo),
              linea(571, abajo, 751, arriba)]
    g["X"] = [linea(31, arriba, 481, abajo), linea(31, abajo, 481, arriba)]
    g["Y"] = [linea(31, arriba, 261, 350), linea(491, arriba, 261, 350)] + nota(261, 381)
    g["Z"] = [linea(40, arriba, 470, arriba), linea(470, arriba, 40, abajo), linea(40, abajo, 490, abajo)]
    return g


def cifras_y_signos():
    g = {}
    g["0"] = [anillo(216, 350, 185, 327)]
    g["1"] = nota(200, H) + [linea(200, H - M, 62, 548)]
    g["2"] = [trazo(unir(curva((45, 540), (55, 625), (130, 677), (225, 677)),
                         curva((225, 677), (325, 677), (400, 610), (400, 515)),
                         curva((400, 515), (400, 420), (320, 350), (220, 260)), [(220, 260), (45, 31)])),
              linea(45, 31, 420, 31)]
    g["3"] = [trazo(unir(curva((55, 610), (95, 655), (150, 677), (215, 677)),
                         curva((215, 677), (315, 677), (385, 615), (385, 525)),
                         curva((385, 525), (385, 435), (305, 375), (170, 375)))),
              trazo(unir(curva((170, 375), (320, 375), (405, 305), (405, 200)),
                         curva((405, 200), (405, 95), (320, 23), (210, 23)),
                         curva((210, 23), (140, 23), (80, 48), (40, 100))))]
    g["4"] = [linea(340, 669, 31, 220), linea(31, 220, 450, 220)] + nota(340, H)
    g["5"] = [linea(90, 669, 380, 669), linea(90, 669, 65, 390),
              trazo(unir(curva((65, 390), (110, 425), (160, 440), (215, 440)),
                         curva((215, 440), (335, 440), (410, 355), (410, 235)),
                         curva((410, 235), (410, 110), (325, 23), (210, 23)),
                         curva((210, 23), (140, 23), (80, 48), (40, 100))))]
    g["6"] = [anillo(231, 228, 200, 205), trazo(unir(curva((31, 228), (31, 520), (150, 677), (270, 677)),
                                                     curva((270, 677), (320, 677), (355, 665), (385, 645))))]
    g["7"] = [linea(31, 669, 400, 669), linea(400, 669, 170, 70), ovalo_cabeza(132, 62)]
    g["8"] = [anillo(231, 520, 170, 157), anillo(231, 200, 200, 177)]
    g["9"] = girada(g["6"], 231, 350)

    g["."] = [punto(60, 44)]
    coma = [punto(70, 44), trazo(curva((108, 50), (118, -20), (85, -75), (35, -105)), 42)]
    g[","] = coma
    g[":"] = [punto(60, 44), punto(60, 400)]
    g[";"] = coma + [punto(70, 400)]
    g["-"] = [linea(31, 280, 231, 280)]
    g["–"] = [linea(31, 280, 381, 280)]
    g["—"] = [linea(31, 280, 681, 280)]
    g["!"] = [linea(60, 669, 60, 230), punto(60, 44)]
    g["?"] = [trazo(unir(curva((45, 560), (65, 635), (130, 677), (210, 677)),
                         curva((210, 677), (305, 677), (375, 620), (375, 535)),
                         curva((375, 535), (375, 440), (205, 390), (205, 230)))), punto(205, 44)]
    g["¡"] = girada(g["!"], 60, 250)
    g["¿"] = girada(g["?"], 210, 250)
    g["'"] = [linea(45, 669, 45, 545)]
    g["’"] = g["'"]
    g['"'] = [linea(45, 669, 45, 545), linea(165, 669, 165, 545)]
    g["("] = [trazo(elipse(250, 300, 190, 420, desde=124, hasta=236))]
    g[")"] = [trazo(elipse(-90, 300, 190, 420, desde=-56, hasta=56))]
    g["/"] = [linea(31, -40, 321, 700)]
    g["+"] = [linea(31, 300, 351, 300), linea(191, 140, 191, 460)]
    g["="] = [linea(31, 380, 351, 380), linea(31, 220, 351, 220)]
    g["·"] = [punto(60, 290)]
    g["…"] = [punto(60, 44), punto(270, 44), punto(480, 44)]

    # Signos de música.
    g["♩"] = nota(31, H)
    g["♪"] = nota(31, H) + [trazo(curva((31, H - M), (46, H - 170), (246, H - 190), (206, H - 390)), 66)]
    g["♫"] = nota(31, H) + nota(351, H) + [barra(31, 351, H)]
    g["♭"] = minusculas()["b"]
    sostenido = [linea(130, -30, 130, 640), linea(300, 40, 300, 710),
                 placa([(40, 450), (390, 540), (390, 432), (40, 342)]),
                 placa([(40, 220), (390, 310), (390, 202), (40, 112)])]
    g["♯"] = sostenido
    g["#"] = sostenido
    return g


def acentuadas(g):
    bajas, altas = X + 90, H + 85
    sin_punto = nota(150, X)
    for letra, base, x in (("á", "a", 236), ("é", "e", 240), ("ó", "o", 240), ("ú", "u", 196)):
        g[letra] = g[base] + [acento(x, bajas)]
    for letra, base, x in (("Á", "A", 290), ("É", "E", 196), ("Í", "I", 31), ("Ó", "O", 340), ("Ú", "U", 281)):
        g[letra] = g[base] + [acento(x, altas)]
    g["í"] = sin_punto + [acento(150, bajas)]
    g["ü"] = g["u"] + dieresis(196, bajas)
    g["Ü"] = g["U"] + dieresis(281, altas)
    g["ñ"] = g["n"] + [virgulilla(181, bajas)]
    g["Ñ"] = g["N"] + [virgulilla(241, altas)]


# ---------- Montaje ----------

def componer(piezas):
    """Coloca la letra con sus márgenes. Devuelve (glifo, ancho)."""
    cuerpo = [p[0] for tipo, contornos in piezas if tipo == "t" for c in contornos for p in c]
    cabezas = [p[0] for tipo, contornos in piezas if tipo == "c" for c in contornos for p in c]
    izquierda = min(cuerpo + ([min(cabezas) + VUELO] if cabezas else []))
    mover = APROCHE - izquierda
    pluma = TTGlyphPen(None)
    for _, contornos in piezas:
        for contorno in contornos:
            puntos = []
            for x, y in contorno:
                p = (round(x + mover), round(y))
                if not puntos or p != puntos[-1]:
                    puntos.append(p)
            if puntos[0] == puntos[-1]:
                puntos.pop()
            pluma.moveTo(puntos[0])
            for p in puntos[1:]:
                pluma.lineTo(p)
            pluma.closePath()
    glifo = pluma.glyph()
    glifo.flags[0] |= 0x40   # avisa de que hay contornos solapados
    return glifo, round(max(cuerpo + cabezas) - izquierda + 2 * APROCHE)


def crear(destino):
    letras = {**minusculas(), **mayusculas(), **cifras_y_signos()}
    acentuadas(letras)

    glifos, anchos, mapa = {}, {}, {}
    glifos[".notdef"], anchos[".notdef"] = componer([anillo(200, 350, 150, 320)])
    for espacio, ancho in ((" ", 230), ("\u00a0", 230)):
        nombre = f"uni{ord(espacio):04X}"
        glifos[nombre], anchos[nombre], mapa[ord(espacio)] = TTGlyphPen(None).glyph(), ancho, nombre
    for letra, piezas in letras.items():
        nombre = f"uni{ord(letra):04X}"
        glifos[nombre], anchos[nombre] = componer(piezas)
        mapa[ord(letra)] = nombre

    fuente = FontBuilder(1000, isTTF=True)
    fuente.setupGlyphOrder(list(glifos))
    fuente.setupCharacterMap(mapa)
    fuente.setupGlyf(glifos)
    tabla = fuente.font["glyf"]
    fuente.setupHorizontalMetrics({n: (anchos[n], getattr(tabla[n], "xMin", 0)) for n in glifos})
    fuente.setupHorizontalHeader(ascent=880, descent=-280)
    fuente.setupNameTable({"familyName": "Keyven", "styleName": "Regular", "version": "Version 1.0"})
    fuente.setupOS2(sTypoAscender=880, sTypoDescender=-280, sTypoLineGap=0,
                    usWinAscent=1000, usWinDescent=300, sxHeight=X, sCapHeight=H)
    fuente.setupPost()
    fuente.addOpenTypeFeatures(ajustes_de_pares(mapa))
    fuente.save(destino)
    return sorted(letras)


def ajustes_de_pares(mapa):
    """Acerca las parejas de letras que dejan un hueco grande entre ellas."""
    pares = {("K", "e"): -45, ("K", "o"): -45, ("y", "v"): -25, ("y", "e"): -15, ("v", "e"): -25,
             ("T", "a"): -80, ("T", "e"): -80, ("T", "o"): -80, ("A", "V"): -70, ("V", "A"): -70,
             ("A", "v"): -40, ("r", "a"): -20}
    reglas = "".join(f"pos {mapa[ord(a)]} {mapa[ord(b)]} {v};\n" for (a, b), v in pares.items())
    return f"feature kern {{\n{reglas}}} kern;\n"


def muestra(ttf, destino):
    """Una hoja con todas las letras, para verlas de un vistazo."""
    from PIL import Image, ImageDraw, ImageFont

    imagen = Image.new("RGB", (1560, 1090), "#101116")
    dibujo = ImageDraw.Draw(imagen)
    renglones = [(250, "Keyven"), (78, "abcdefghijklmnñopqrstuvwxyz"), (78, "ABCDEFGHIJKLMNÑOPQRS"),
                 (78, "TUVWXYZ  0123456789"), (78, "áéíóúü ÁÉÍÓÚ ¿Qué? ¡Sí! (#) ♩ ♪ ♫ ♭ ♯"),
                 (62, "Aprende a tocar cualquier canción, tecla a tecla.")]
    y = 40
    for talla, texto in renglones:
        dibujo.text((70, y), texto, font=ImageFont.truetype(str(ttf), talla), fill="#f2f3f7")
        y += round(talla * 1.45)
    imagen.save(destino)


def main():
    ttf = CARPETA / "Keyven.ttf"
    letras = crear(ttf)
    web = TTFont(ttf)
    web.flavor = "woff2"
    web.save(CARPETA.parent / "web" / "keyven.woff2")
    muestra(ttf, CARPETA / "muestra.png")
    print(f"{len(letras)} signos. {ttf.name}: {ttf.stat().st_size // 1024} KB; "
          f"keyven.woff2: {(CARPETA.parent / 'web' / 'keyven.woff2').stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
