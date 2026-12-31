"""Partitura a partir de las notas transcritas: pulso, compases, manos y MusicXML.

Una nota es {"p": número MIDI, "t": inicio en s, "d": duración en s, "v": fuerza}.
El audio no dice ni el compás ni las figuras: se estiman, y por eso se pueden
corregir desde la pantalla (compás, tempo al doble o a la mitad).
"""

import math
from bisect import bisect_right
from xml.sax.saxutils import escape

PASO = 0.01  # resolución al buscar el pulso, en segundos
POR_PULSO = 4  # divisiones de una negra: se escribe hasta la semicorchea

COMPASES = (2, 3, 4)
FACTORES = {"normal": 1, "doble": 2, "mitad": 0.5}
NIVELES = ("completa", "sencilla")


# ---------- Limpieza y manos (las mismas reglas que la práctica: web/logica.js) ----------

def agrupar(notas, tolerancia=0.05):
    """Junta las notas que empiezan casi a la vez (un acorde)."""
    grupos = []
    for n in sorted(notas, key=lambda n: (n["t"], n["p"])):
        if not grupos or n["t"] - grupos[-1]["t"] > tolerancia:
            grupos.append({"t": n["t"], "notas": []})
        grupos[-1]["notas"].append(n)
    return grupos


def limpiar(notas):
    salida, ultima = [], {}
    for n in sorted(notas, key=lambda n: n["t"]):
        if n["d"] < 0.03 or n["v"] < 15:
            continue
        previa = ultima.get(n["p"])
        if previa and n["t"] - (previa["t"] + previa["d"]) < 0.03 and n["v"] < previa["v"] * 0.5:
            previa["d"] = n["t"] + n["d"] - previa["t"]
            continue
        copia = dict(n)
        ultima[n["p"]] = copia
        salida.append(copia)
    return salida


CAMINOS = 32  # repartos a medias que se conservan mientras se avanza
REPOSO = {"I": 48, "D": 72}  # dónde descansa cada mano
ALCANCE = 10  # semitonos que una mano abarca sin moverse de sitio


def _media(valores):
    return sum(valores) / len(valores)


def _exceso(x, limite):
    return max(0, x - limite)


def _mover(mano, notas, t, lado):
    """Lo que le cuesta a una mano tocar esas notas y cómo queda después.

    `mano` es (posición, (instante, lo último que tocó), teclas aún pulsadas).
    """
    posicion, antes, sonando = mano
    # Un bajo que queda fuera del alcance de lo nuevo sigue sonando por el pedal, no por el dedo.
    quietas = [(p, ini, fin) for p, ini, fin in sonando if fin > t + 0.12
               and not (notas and p <= 47 and t - ini >= 0.3 and notas[0]["p"] - p > 14)]
    if not notas:
        return 0, (posicion, antes, quietas)
    grave, aguda = notas[0]["p"], notas[-1]["p"]
    centro = (grave + aguda) / 2
    pasado = t - antes[0]

    # Desplazarse cuesta, y mucho más si hay poco tiempo para llegar.
    # La mano solo se mueve lo que le falte para alcanzar lo nuevo.
    sitio = centro if aguda - grave > ALCANCE else min(max(posicion, aguda - ALCANCE / 2), grave + ALCANCE / 2)
    salto = _exceso(abs(sitio - posicion), 1)
    coste = salto * (0.12 + 0.55 * math.exp(-pasado / 0.6))
    if pasado < 0.25:
        coste += _exceso(salto, 9) * 0.9

    # Abrir la mano más de una octava es incómodo; más de una décima, imposible.
    apertura = aguda - grave
    coste += _exceso(apertura, 12) * 2.5 + (40 if apertura > 16 else 0) + _exceso(len(notas), 5) * 40
    coste += _exceso(len(notas), 3) * 2  # mejor repartir un acorde grande

    # Estirarse para no soltar lo que ya está sonando.
    # El final de una nota larga suele ser pedal: el dedo se da por suelto antes.
    sujetas = [p for p, ini, fin in quietas if ini + (fin - ini) * 0.7 > t + 0.12]
    if sujetas:
        coste += 2  # mejor que se mueva la mano que está libre
        todas = sujetas + [grave, aguda]
        coste += min(10, _exceso(max(todas) - min(todas), 14)) * 0.9
        coste += _exceso(len(sujetas) + len(notas), 5) * 3

    # Cada mano tiene su lado del teclado.
    for n in notas:
        coste += 0.3 * (_exceso(50, n["p"]) if lado == "D" else _exceso(n["p"], 62))

    despues = quietas + [(n["p"], n["t"], n["t"] + n["d"]) for n in notas]
    return coste, (sitio + 0.15 * (centro - sitio), (t, centro), despues)


def asignar_manos(notas):
    """Devuelve las notas con "m": "I" o "D".

    Las que traen "me" (la mano elegida en el editor) o "mv" (la que se ve en el
    vídeo) se quedan con esa, por ese orden. Para el resto, en cada acorde se prueban todos los cortes (lo grave a la izquierda, lo agudo
    a la derecha) y se sigue por los que menos esfuerzo piden, así una decisión
    puede depender de lo que viene después.
    """
    # Un camino es (coste, izquierda, derecha, último bajo, corte, camino anterior).
    caminos = [(0, (REPOSO["I"], (-10, -100), []), (REPOSO["D"], (-10, -100), []), -10, 0, None)]
    grupos = agrupar(notas)
    for grupo in grupos:
        t = grupo["t"]
        ns = sorted(grupo["notas"], key=lambda n: n["p"])
        siguientes = {}  # el mejor camino de cada postura de las manos
        for camino in caminos:
            total, mano_izq, mano_der, ultimo_bajo, _corte, _previo = camino
            for corte in range(len(ns) + 1):
                de_izq, de_der = ns[:corte], ns[corte:]
                coste_izq, izq = _mover(mano_izq, de_izq, t, "I")
                coste_der, der = _mover(mano_der, de_der, t, "D")
                coste = total + coste_izq + coste_der

                # Las manos no se cruzan.
                arriba_izq = max((n[0] for n in izq[2]), default=-math.inf)
                abajo_der = min((n[0] for n in der[2]), default=math.inf)
                if arriba_izq >= abajo_der:
                    coste += 2 + 0.5 * (arriba_izq - abajo_der)

                # Un acorde apretado es de una sola mano.
                if de_izq and de_der:
                    coste += _exceso(5, de_der[0]["p"] - de_izq[-1]["p"]) * 0.4

                # Una nota suelta pegada a la anterior suele seguir en la misma mano.
                if len(ns) == 1:
                    cuando, ultima = (mano_der if corte == 1 else mano_izq)[1]
                    if t - cuando <= 0.5 and abs(ns[0]["p"] - ultima) <= 5:
                        coste += 1

                # Lo muy grave es de la izquierda.
                if de_der and de_der[0]["p"] <= 43:
                    coste += 6

                # Un acorde medio-grave justo después de un bajo lo acompaña la izquierda.
                # De dos notas tras un bajo, al menos la de abajo es suya.
                medios = sum(n["p"] <= 67 for n in ns)
                if ns[0]["p"] > 47 and t - ultimo_bajo <= 1.6:
                    if medios >= 3 and corte < medios:
                        coste += 9
                    if medios == 2 and corte == 0:
                        coste += 6

                bajo = t if de_izq and de_izq[0]["p"] <= 47 else ultimo_bajo
                clave = (math.floor(izq[0] + 0.5), math.floor(der[0] + 0.5), corte)
                otro = siguientes.get(clave)
                if otro is None or coste < otro[0]:
                    siguientes[clave] = (coste, izq, der, bajo, corte, camino)
        caminos = sorted(siguientes.values(), key=lambda c: c[0])[:CAMINOS]

    # Se deshace el mejor camino de atrás hacia delante para saber cada corte.
    repartidos = []
    camino = caminos[0]
    for grupo in reversed(grupos):
        izquierda = {id(n) for n in sorted(grupo["notas"], key=lambda n: n["p"])[:camino[4]]}
        repartidos.append([{**n, "m": n.get("me") or n.get("mv") or ("I" if id(n) in izquierda else "D")}
                           for n in grupo["notas"]])
        camino = camino[5]
    return [n for acorde in reversed(repartidos) for n in acorde]


def simplificar(notas, separacion=0.2):
    """Una nota por mano: la más aguda de la derecha y la más grave de la izquierda."""
    salida, ultima = [], {"I": -math.inf, "D": -math.inf}
    for grupo in agrupar(notas, 0.08):
        for mano in ("I", "D"):
            de_mano = [n for n in grupo["notas"] if n["m"] == mano]
            if not de_mano or grupo["t"] - ultima[mano] < separacion:
                continue
            salida.append((max if mano == "D" else min)(de_mano, key=lambda n: n["p"]))
            ultima[mano] = grupo["t"]
    return salida


# ---------- Pulso ----------

def _golpes(notas):
    """(instante, peso) de cada ataque; los acordes y los bajos pesan más."""
    golpes = []
    for grupo in agrupar(notas, 0.035):
        peso = min(sum(min(n["v"], 100) / 100 for n in grupo["notas"]), 3.0)
        if min(n["p"] for n in grupo["notas"]) < 55:
            peso *= 1.5
        golpes.append((grupo["t"], peso))
    return golpes


def estimar_periodo(golpes):
    """Segundos que dura una negra: la separación que más se repite entre ataques."""
    if len(golpes) < 4:
        return 0.6
    veces = [0.0] * (int(3.2 / PASO) + 8)
    for i, (t, peso) in enumerate(golpes):
        for j in range(i + 1, len(golpes)):
            separacion = (golpes[j][0] - t) / PASO
            if separacion > 3.0 / PASO:
                break
            k = int(separacion)
            veces[k] += peso * golpes[j][1] * (1 - (separacion - k))
            veces[k + 1] += peso * golpes[j][1] * (separacion - k)

    nucleo = [math.exp(-0.5 * (k / 2) ** 2) for k in range(-4, 5)]
    suave = [sum(veces[i + k] * nucleo[k + 4] for k in range(-4, 5) if 0 <= i + k < len(veces))
             for i in range(len(veces))]

    def puntos(lag):
        # Se prefieren los tempos corrientes (en torno a 100) para no doblarlos.
        preferencia = math.exp(-0.5 * (math.log2(60 / (lag * PASO) / 100) / 0.8) ** 2)
        return (suave[lag] + 0.5 * suave[2 * lag]) * preferencia

    mejor = max(range(int(0.3 / PASO), int(1.5 / PASO) + 1), key=puntos)
    a, b, c = suave[mejor - 1], suave[mejor], suave[mejor + 1]
    ajuste = 0.5 * (a - c) / (a - 2 * b + c) if a - 2 * b + c else 0
    return (mejor + max(-0.5, min(0.5, ajuste))) * PASO


def seguir_pulso(golpes, periodo):
    """Instante de cada negra. Sigue los cambios suaves de velocidad del intérprete."""
    total_pasos = int((golpes[-1][0] + 2 * periodo) / PASO) + 1
    fuerza = [0.0] * total_pasos
    for t, peso in golpes:
        centro = t / PASO
        for k in range(max(0, int(centro) - 6), min(total_pasos, int(centro) + 7)):
            fuerza[k] += peso * math.exp(-0.5 * ((k - centro) / 2) ** 2)
    media = sum(fuerza) / total_pasos
    desviacion = math.sqrt(sum((x - media) ** 2 for x in fuerza) / total_pasos) or 1
    fuerza = [x / desviacion for x in fuerza]

    # Programación dinámica: la cadena de instantes con más ataques y paso más regular.
    p = periodo / PASO
    corto, largo = max(1, round(p / 2)), round(2 * p)
    castigo = [0.0] + [-100 * math.log(d / p) ** 2 for d in range(1, largo + 1)]
    total = [0.0] * total_pasos
    previo = [-1] * total_pasos
    for i in range(total_pasos):
        mejor, cual = 0.0, -1
        for d in range(corto, min(largo, i) + 1):
            valor = total[i - d] + castigo[d]
            if valor > mejor:
                mejor, cual = valor, i - d
        total[i] = fuerza[i] + mejor
        previo[i] = cual

    i = max(range(max(0, total_pasos - int(p) - 1), total_pasos), key=total.__getitem__)
    pulsos = []
    while i >= 0:
        pulsos.append(i * PASO)
        i = previo[i]
    pulsos.reverse()

    # Cada pulso se ajusta al ataque que tenga al lado.
    instantes = [t for t, _ in golpes]
    for k, pulso in enumerate(pulsos):
        j = bisect_right(instantes, pulso)
        cerca = [t for t in instantes[max(0, j - 1):j + 1] if abs(t - pulso) <= 0.05]
        if cerca:
            pulsos[k] = min(cerca, key=lambda t: abs(t - pulso))
    while pulsos[0] > instantes[0] + 0.02:
        anterior = pulsos[0] - periodo
        # Si casi coincide con la primera nota, es la primera nota: si no, saldría adelantada.
        if abs(anterior - instantes[0]) < 0.35 * periodo:
            anterior = instantes[0]
        pulsos.insert(0, anterior)
    return pulsos


def _cambiar_tempo(pulsos, factor):
    if factor == 2:
        dobles = []
        for a, b in zip(pulsos, pulsos[1:]):
            dobles += [a, (a + b) / 2]
        return dobles + [pulsos[-1]]
    return pulsos[::2] if factor == 0.5 else pulsos


def _posicion(t, pulsos):
    """Instante -> número de semicorcheas desde el primer pulso."""
    k = max(0, min(bisect_right(pulsos, t) - 1, len(pulsos) - 2))
    return round((k + (t - pulsos[k]) / (pulsos[k + 1] - pulsos[k])) * POR_PULSO)


# ---------- Tonalidad ----------

_PERFIL_MAYOR = (6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88)
_PERFIL_MENOR = (6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17)
_QUINTAS = (0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5)
_MAYORES = ("Do", "Re♭", "Re", "Mi♭", "Mi", "Fa", "Fa♯", "Sol", "La♭", "La", "Si♭", "Si")
_MENORES = ("Do", "Do♯", "Re", "Mi♭", "Mi", "Fa", "Fa♯", "Sol", "Sol♯", "La", "Si♭", "Si")


def tonalidad(notas):
    """(sostenidos o bemoles de la armadura, nombre)."""
    peso = [0.0] * 12
    for n in notas:
        peso[n["p"] % 12] += min(n["d"], 1.0)

    def parecido(perfil, tonica):
        girado = [peso[(tonica + i) % 12] for i in range(12)]
        mx, my = _media(girado), _media(perfil)
        arriba = sum((x - mx) * (y - my) for x, y in zip(girado, perfil))
        abajo = math.sqrt(sum((x - mx) ** 2 for x in girado) * sum((y - my) ** 2 for y in perfil))
        return arriba / abajo if abajo else 0

    _, tonica, menor = max(
        (parecido(perfil, t), t, perfil is _PERFIL_MENOR)
        for t in range(12) for perfil in (_PERFIL_MAYOR, _PERFIL_MENOR))
    if menor:
        return _QUINTAS[(tonica + 3) % 12], f"{_MENORES[tonica]} menor"
    return _QUINTAS[tonica], f"{_MAYORES[tonica]} mayor"


# ---------- Figuras ----------

_FIGURAS = {16: ("whole", False), 12: ("half", True), 8: ("half", False), 6: ("quarter", True),
            4: ("quarter", False), 3: ("eighth", True), 2: ("eighth", False), 1: ("16th", False)}


def _cabe(valor, pos, compas, silencio):
    """Si una figura de ese valor se lee bien empezando en `pos` dentro del compás."""
    fase = pos % POR_PULSO
    if silencio:
        return valor in (16, 8, 4, 2, 1) and pos % valor == 0
    if fase:  # dentro de un pulso no se cruza al siguiente, salvo la síncopa corriente
        return valor <= POR_PULSO - fase or (valor == 4 and fase == 2 and pos + 4 < compas)
    if valor == 16:
        return pos == 0
    if valor == 12:
        return pos == 0 or (compas == 16 and pos == 4)
    if valor == 8:
        return pos % 8 == 0 or compas == 12
    return True


def trocear(pos, largo, compas, silencio=False):
    """Parte una duración (dentro de un compás) en figuras: [(posición, valor)]."""
    trozos = []
    while largo > 0:
        valor = next(v for v in _FIGURAS if v <= largo and _cabe(v, pos, compas, silencio))
        trozos.append((pos, valor))
        pos += valor
        largo -= valor
    return trozos


def _voz(eventos, fin, compas):
    """Una voz seguida de principio a fin: [(inicio, duración, teclas o None)].

    `eventos` es {inicio: (teclas, final)}. Las notas se alargan hasta la siguiente
    cuando el hueco es pequeño: así se lee una negra y no una semicorchea y silencios.
    """
    voz, cursor = [], 0
    inicios = sorted(eventos)
    for i, inicio in enumerate(inicios):
        teclas, final = eventos[inicio]
        siguiente = inicios[i + 1] if i + 1 < len(inicios) else fin
        espacio, dura = siguiente - inicio, final - inicio
        if dura >= espacio or (espacio <= compas and (espacio <= POR_PULSO or dura * 2 >= espacio)):
            dura = espacio
        else:
            dura = min(espacio, max(2, math.ceil(dura / 2) * 2))
        if inicio > cursor:
            voz.append((cursor, inicio - cursor, None))
        voz.append((inicio, dura, teclas))
        cursor = inicio + dura
    if cursor < fin:
        voz.append((cursor, fin - cursor, None))
    return voz


def _en_compases(voz, compas, total):
    """Reparte la voz por compases: cada uno es [(pos, valor, teclas, ligada_antes, ligada_después)]."""
    compases = [[] for _ in range(total)]
    for inicio, dura, teclas in voz:
        primero = True
        while dura > 0:
            numero, pos = divmod(inicio, compas)
            parte = min(dura, compas - pos)
            if teclas is None and parte == compas:
                figuras = [(0, compas)]  # silencio de compás entero
            else:
                figuras = trocear(pos, parte, compas, silencio=teclas is None)
            for i, (p, valor) in enumerate(figuras):
                antes = teclas is not None and not (primero and i == 0)
                despues = teclas is not None and not (dura == parte and i == len(figuras) - 1)
                compases[numero].append((p, valor, teclas, antes, despues))
            inicio += parte
            dura -= parte
            primero = False
    return compases


def _barras(figuras):
    """Uniones de corcheas y semicorcheas de un mismo pulso: {índice: [(nivel, tipo)]}."""
    grupos, actual = [], []
    for i, (pos, valor, teclas, *_) in enumerate(figuras):
        corta = teclas is not None and valor < POR_PULSO
        if corta and actual and pos // POR_PULSO == figuras[actual[-1]][0] // POR_PULSO:
            actual.append(i)
        else:
            grupos.append(actual)
            actual = [i] if corta else []
    grupos.append(actual)

    barras = {}
    for grupo in grupos:
        if len(grupo) < 2:
            continue
        for k, i in enumerate(grupo):
            barras[i] = [(1, "begin" if k == 0 else "end" if k == len(grupo) - 1 else "continue")]
            if figuras[i][1] != 1:
                continue
            antes = k > 0 and figuras[grupo[k - 1]][1] == 1
            despues = k < len(grupo) - 1 and figuras[grupo[k + 1]][1] == 1
            tipo = ("continue" if antes and despues else "begin" if despues else "end" if antes
                    else "backward hook" if k else "forward hook")
            barras[i].append((2, tipo))
    return barras


# ---------- MusicXML ----------

_NATURALES = {0: "C", 2: "D", 4: "E", 5: "F", 7: "G", 9: "A", 11: "B"}
_ALTERACION = {-1: "flat", 0: "natural", 1: "sharp"}


def _armadura(quintas):
    pasos = "FCGDAEB" if quintas > 0 else "BEADGCF"
    return {paso: (1 if quintas > 0 else -1) for paso in pasos[:abs(quintas)]}


def _escribir_nota(tecla, quintas):
    """(paso, alteración, octava): sostenidos o bemoles según la armadura."""
    clase = tecla % 12
    if clase in _NATURALES:
        return _NATURALES[clase], 0, tecla // 12 - 1
    alteracion = 1 if quintas >= 0 else -1
    return _NATURALES[clase - alteracion], alteracion, tecla // 12 - 1


def _xml_compas(figuras, pentagrama, compas, quintas, nombrar=None):
    voz = 1 if pentagrama == 1 else 5
    armadura = _armadura(quintas)
    vigentes = {}  # (paso, octava) -> alteración que manda en este compás
    barras = _barras(figuras)
    xml = []
    for i, (pos, valor, teclas, ligada_antes, ligada_despues) in enumerate(figuras):
        figura = _FIGURAS.get(valor)
        if teclas is None:
            entero = valor == compas
            resto = "" if entero else f"<type>{figura[0]}</type>" + ("<dot/>" if figura[1] else "")
            atributo = ' measure="yes"' if entero else ""
            xml.append(f"<note><rest{atributo}/><duration>{valor}</duration><voice>{voz}</voice>"
                       f"{resto}<staff>{pentagrama}</staff></note>")
            continue
        for j, tecla in enumerate(sorted(teclas)):
            paso, alteracion, octava = _escribir_nota(tecla, quintas)
            esperada = vigentes.get((paso, octava), armadura.get(paso, 0))
            signo = ""
            if alteracion != esperada and not ligada_antes:
                signo = f"<accidental>{_ALTERACION[alteracion]}</accidental>"
            vigentes[(paso, octava)] = alteracion
            ligaduras = ([("stop")] if ligada_antes else []) + (["start"] if ligada_despues else [])
            identidad = f' id="{nombrar(pos, tecla, ligada_antes)}"' if nombrar else ""
            partes = [f"<note{identidad}>", "<chord/>" if j else "",
                      f"<pitch><step>{paso}</step>",
                      f"<alter>{alteracion}</alter>" if alteracion else "",
                      f"<octave>{octava}</octave></pitch><duration>{valor}</duration>",
                      "".join(f'<tie type="{t}"/>' for t in ligaduras),
                      f"<voice>{voz}</voice><type>{figura[0]}</type>",
                      "<dot/>" if figura[1] else "", signo, f"<staff>{pentagrama}</staff>"]
            if not j:
                partes += [f'<beam number="{n}">{t}</beam>' for n, t in barras.get(i, [])]
            if ligaduras:
                partes.append("<notations>" + "".join(f'<tied type="{t}"/>' for t in ligaduras) + "</notations>")
            xml.append("".join(partes) + "</note>")
    return "".join(xml)


def _acentos(colocadas):
    """Fuerza de cada pulso: {pulso: peso}. Pesan los bajos, los acordes y las notas largas.

    `colocadas` son (inicio, fin, tecla, mano) medidas en semicorcheas.
    """
    ataques = {}
    for inicio, fin, tecla, _mano in colocadas:
        if inicio % POR_PULSO == 0:
            grave, cuantas, largo = ataques.get(inicio // POR_PULSO, (128, 0, 0))
            ataques[inicio // POR_PULSO] = (min(grave, tecla), cuantas + 1, max(largo, fin - inicio))
    return {pulso: (max(0, 55 - grave) / 12 + 0.3 * min(cuantas, 3))
            * math.sqrt(min(largo, 4 * POR_PULSO) / POR_PULSO)
            for pulso, (grave, cuantas, largo) in ataques.items()}


def detectar_compas(acentos):
    """4/4 salvo que el acento se repita claramente cada 3 pulsos."""
    serie = [acentos.get(k, 0.0) for k in range(min(acentos), max(acentos) + 1)] if acentos else []
    if len(serie) < 12:
        return 4
    media = _media(serie)
    serie = [a - media for a in serie]
    energia = sum(a * a for a in serie)
    if not energia:
        return 4

    def repite(cada):
        parejas = len(serie) - cada
        return sum(a * b for a, b in zip(serie, serie[cada:])) / energia * len(serie) / parejas

    # Un 3/4 de verdad también se repite cada 6; en la duda, 4/4.
    claro = repite(3) > repite(4) + 0.15 and repite(3) > repite(2) and repite(6) > 0.2
    return 3 if claro else 4


def _nombres(mano, largo):
    """Cómo se llama en el dibujo cada nota de un pentagrama.

    La primera figura es «n<posición><mano><tecla>»; las que van ligadas a ella
    añaden «-<posición>», así se encienden todas juntas.
    """
    abiertas = {}

    def en_compas(numero):
        def nombrar(pos, tecla, ligada_antes):
            aqui = numero * largo + pos
            if ligada_antes:
                return f"{abiertas[tecla]}-{aqui}"
            abiertas[tecla] = f"n{aqui}{mano}{tecla}"
            return abiertas[tecla]
        return nombrar

    return en_compas


def crear(notas, titulo, compas=None, tempo="normal", nivel="completa", escritas=None):
    """Devuelve (MusicXML, datos) con dos pentagramas: mano derecha e izquierda.

    Sin `compas` se elige solo entre 3/4 y 4/4. El pulso, los compases y la tonalidad
    salen siempre de la canción entera: la versión sencilla tiene los mismos.

    Con `escritas` (las notas que se van a practicar, con su mano ya puesta) se escriben
    esas, en los mismos compases, y `datos["ids"]` dice cómo se llama cada una en el dibujo.
    """
    notas = asignar_manos(limpiar(notas))
    if not notas:
        raise ValueError("No hay notas con las que escribir la partitura.")
    golpes = _golpes(notas)
    pulsos = seguir_pulso(golpes, estimar_periodo(golpes))
    final = max(n["t"] + n["d"] for n in notas)
    while len(pulsos) < 3 or pulsos[-1] <= final:
        pulsos.append(pulsos[-1] + (pulsos[-1] - pulsos[-2] if len(pulsos) > 1 else 0.6))
    pulsos = _cambiar_tempo(pulsos, FACTORES[tempo])

    def colocar(cuales):
        """(inicio, fin, tecla, mano) de cada nota, medidas en semicorcheas."""
        for n in cuales:
            inicio = _posicion(n["t"], pulsos)
            yield inicio, max(inicio + 1, _posicion(n["t"] + n["d"], pulsos)), n["p"], n["m"]

    colocadas = list(colocar(notas))
    acentos = _acentos(colocadas)
    compas = compas or detectar_compas(acentos)
    largo = compas * POR_PULSO

    # El primer tiempo del compás es el pulso en el que más caen los acentos.
    puntos = [0.0] * compas
    for pulso, peso in acentos.items():
        puntos[pulso % compas] += peso
    origen = puntos.index(max(puntos)) * POR_PULSO
    primero = min(c[0] for c in colocadas)
    origen += (primero - origen) // largo * largo  # sin compases vacíos al principio
    total = math.ceil((max(c[1] for c in colocadas) - origen) / largo)
    if escritas is not None:
        colocadas = list(colocar(escritas))
        primera = min((c[0] for c in colocadas), default=origen)
        origen += min(0, (primera - origen) // largo * largo)
        total = max(total, math.ceil((max((c[1] for c in colocadas), default=origen) - origen) / largo))
    elif nivel == "sencilla":
        colocadas = colocar(simplificar(notas))
    colocadas = [(a - origen, b - origen, p, m) for a, b, p, m in colocadas]

    voces = []
    for mano in ("D", "I"):
        eventos = {}
        for inicio, fin, tecla, suya in colocadas:
            if suya == mano:
                teclas, hasta = eventos.get(inicio, (set(), 0))
                eventos[inicio] = (teclas | {tecla}, max(hasta, fin))
        voces.append(_en_compases(_voz(eventos, total * largo, largo), largo, total))

    quintas, nombre = tonalidad(notas)
    ritmo = sorted(b - a for a, b in zip(pulsos, pulsos[1:]))
    bpm = round(60 / ritmo[len(ritmo) // 2])

    cabecera = (f"<attributes><divisions>{POR_PULSO}</divisions><key><fifths>{quintas}</fifths></key>"
                f"<time><beats>{compas}</beats><beat-type>4</beat-type></time><staves>2</staves>"
                '<clef number="1"><sign>G</sign><line>2</line></clef>'
                '<clef number="2"><sign>F</sign><line>4</line></clef></attributes>'
                '<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>'
                f"<per-minute>{bpm}</per-minute></metronome></direction-type><staff>1</staff></direction>")
    derecha, izquierda = ((lambda _i: None, lambda _i: None) if escritas is None
                          else (_nombres("D", largo), _nombres("I", largo)))
    compases = []
    for i in range(total):
        compases.append(
            f'<measure number="{i + 1}">' + (cabecera if i == 0 else "")
            + _xml_compas(voces[0][i], 1, largo, quintas, derecha(i))
            + f"<backup><duration>{largo}</duration></backup>"
            + _xml_compas(voces[1][i], 2, largo, quintas, izquierda(i))
            + "</measure>")

    # Los caracteres de control no valen en XML.
    titulo = "".join(c for c in titulo if c >= " ")
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="4.0">'
           f"<work><work-title>{escape(titulo)}</work-title></work>"
           '<part-list><score-part id="P1"><part-name></part-name></score-part></part-list>'
           f'<part id="P1">{"".join(compases)}</part></score-partwise>')
    datos = {"bpm": bpm, "compas": compas, "tonalidad": nombre, "compases": total}
    if escritas is not None:
        datos["ids"] = [f"n{a - origen}{m}{p}" for a, _b, p, m in colocar(escritas)]
    return xml, datos
