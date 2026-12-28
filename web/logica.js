// Lógica musical sin nada de pantalla, para poder probarla con Node.
// Una nota es {p: número MIDI, t: inicio en s, d: duración en s, v: fuerza, m: 'I' | 'D'}.

const NOMBRES = {
  es: ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'],
  en: ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'],
};

export const esNegra = (p) => [1, 3, 6, 8, 10].includes(p % 12);

// El Do central (60) es Do4.
export const nombreNota = (p, cifrado = 'es', conOctava = true) =>
  NOMBRES[cifrado][p % 12] + (conOctava ? Math.floor(p / 12) - 1 : '');

/** Junta las notas que empiezan casi a la vez (un acorde). */
export function agrupar(notas, tolerancia = 0.05) {
  const grupos = [];
  let grupo = null;
  for (const n of [...notas].sort((a, b) => a.t - b.t || a.p - b.p)) {
    if (!grupo || n.t - grupo.t > tolerancia) {
      grupo = { t: n.t, notas: [] };
      grupos.push(grupo);
    }
    grupo.notas.push(n);
  }
  return grupos;
}

/**
 * Quita los chispazos que la transcripción a veces inventa (muy cortos o casi
 * inaudibles) y une las notas que parte en dos: la segunda mitad llega pegada a
 * la primera y con mucha menos fuerza.
 */
export function limpiar(notas) {
  const salida = [];
  const ultima = new Map(); // última nota de cada tecla
  for (const n of [...notas].sort((a, b) => a.t - b.t)) {
    if (n.d < 0.03 || n.v < 15) continue;
    const previa = ultima.get(n.p);
    if (previa && n.t - (previa.t + previa.d) < 0.03 && n.v < previa.v * 0.5) {
      previa.d = n.t + n.d - previa.t;
      continue;
    }
    const copia = { ...n };
    ultima.set(n.p, copia);
    salida.push(copia);
  }
  return salida;
}

// ---------- Reparto entre las dos manos (las mismas reglas que partitura.py) ----------

const exceso = (x, limite) => Math.max(0, x - limite);

const CAMINOS = 32; // repartos a medias que se conservan mientras se avanza
const REPOSO = { I: 48, D: 72 }; // dónde descansa cada mano
const ALCANCE = 10; // semitonos que una mano abarca sin moverse de sitio

/**
 * Lo que le cuesta a una mano tocar esas notas (ordenadas de grave a aguda) y
 * cómo queda después. `mano.sonando` son las teclas que todavía tiene pulsadas.
 */
function mover(mano, notas, t, lado) {
  // Un bajo que queda fuera del alcance de lo nuevo sigue sonando por el pedal, no por el dedo.
  const conPedal = (n) => notas.length && n.p <= 47 && t - n.t >= 0.3 && notas[0].p - n.p > 14;
  const quietas = mano.sonando.filter((n) => n.fin > t + 0.12 && !conPedal(n));
  if (!notas.length) return { coste: 0, mano: { ...mano, sonando: quietas } };
  const grave = notas[0].p;
  const aguda = notas[notas.length - 1].p;
  const centro = (grave + aguda) / 2;
  const pasado = t - mano.t;

  // Desplazarse cuesta, y mucho más si hay poco tiempo para llegar.
  // La mano solo se mueve lo que le falte para alcanzar lo nuevo.
  const sitio = aguda - grave > ALCANCE ? centro
    : Math.min(Math.max(mano.p, aguda - ALCANCE / 2), grave + ALCANCE / 2);
  const salto = exceso(Math.abs(sitio - mano.p), 1);
  let coste = salto * (0.12 + 0.55 * Math.exp(-pasado / 0.6));
  if (pasado < 0.25) coste += exceso(salto, 9) * 0.9;

  // Abrir la mano más de una octava es incómodo; más de una décima, imposible.
  const apertura = aguda - grave;
  coste += exceso(apertura, 12) * 2.5 + (apertura > 16 ? 40 : 0) + exceso(notas.length, 5) * 40;
  coste += exceso(notas.length, 3) * 2; // mejor repartir un acorde grande

  // Estirarse para no soltar lo que ya está sonando.
  // El final de una nota larga suele ser pedal: el dedo se da por suelto antes.
  const sujetas = quietas.filter((n) => n.t + (n.fin - n.t) * 0.7 > t + 0.12);
  if (sujetas.length) {
    coste += 2; // mejor que se mueva la mano que está libre
    const todas = [...sujetas.map((n) => n.p), grave, aguda];
    coste += Math.min(10, exceso(Math.max(...todas) - Math.min(...todas), 14)) * 0.9;
    coste += exceso(sujetas.length + notas.length, 5) * 3;
  }

  // Cada mano tiene su lado del teclado.
  for (const n of notas) coste += 0.3 * (lado === 'D' ? exceso(50, n.p) : exceso(n.p, 62));

  return {
    coste,
    mano: {
      p: sitio + 0.15 * (centro - sitio),
      t,
      u: centro, // lo último que tocó
      sonando: [...quietas, ...notas.map((n) => ({ p: n.p, t: n.t, fin: n.t + n.d }))],
    },
  };
}

/**
 * El audio no dice qué mano toca cada nota: se estima. En cada acorde se prueban
 * todos los cortes (lo grave a la izquierda, lo agudo a la derecha) y se sigue
 * por los que menos esfuerzo piden, así una decisión puede depender de lo que
 * viene después: saltos, aperturas, teclas mantenidas y manos cruzadas.
 */
export function asignarManos(notas) {
  const quieta = (p) => ({ p, t: -10, u: -100, sonando: [] });
  let caminos = [{ coste: 0, I: quieta(REPOSO.I), D: quieta(REPOSO.D), bajo: -10, corte: 0, previo: null }];
  const grupos = agrupar(notas);
  for (const grupo of grupos) {
    const ns = [...grupo.notas].sort((a, b) => a.p - b.p);
    const siguientes = new Map(); // el mejor camino de cada postura de las manos
    for (const camino of caminos) {
      for (let corte = 0; corte <= ns.length; corte++) {
        const deIzq = ns.slice(0, corte);
        const deDer = ns.slice(corte);
        const I = mover(camino.I, deIzq, grupo.t, 'I');
        const D = mover(camino.D, deDer, grupo.t, 'D');
        let coste = camino.coste + I.coste + D.coste;

        // Las manos no se cruzan.
        const arribaIzq = Math.max(...I.mano.sonando.map((n) => n.p));
        const abajoDer = Math.min(...D.mano.sonando.map((n) => n.p));
        if (arribaIzq >= abajoDer) coste += 2 + 0.5 * (arribaIzq - abajoDer);

        // Un acorde apretado es de una sola mano.
        if (deIzq.length && deDer.length) coste += exceso(5, deDer[0].p - deIzq[deIzq.length - 1].p) * 0.4;

        // Una nota suelta pegada a la anterior suele seguir en la misma mano.
        if (ns.length === 1) {
          const otra = corte === 1 ? camino.D : camino.I;
          if (grupo.t - otra.t <= 0.5 && Math.abs(ns[0].p - otra.u) <= 5) coste += 1;
        }

        // Lo muy grave es de la izquierda.
        if (deDer.length && deDer[0].p <= 43) coste += 6;

        // Un acorde medio-grave justo después de un bajo (vals, balada) lo acompaña la izquierda.
        // De dos notas tras un bajo, al menos la de abajo es suya.
        const medios = ns.filter((n) => n.p <= 67).length;
        if (ns[0].p > 47 && grupo.t - camino.bajo <= 1.6) {
          if (medios >= 3 && corte < medios) coste += 9;
          if (medios === 2 && corte === 0) coste += 6;
        }

        const bajo = deIzq.length && deIzq[0].p <= 47 ? grupo.t : camino.bajo;
        const clave = `${Math.round(I.mano.p)},${Math.round(D.mano.p)},${corte}`;
        const otro = siguientes.get(clave);
        if (!otro || coste < otro.coste) {
          siguientes.set(clave, { coste, I: I.mano, D: D.mano, bajo, corte, previo: camino });
        }
      }
    }
    caminos = [...siguientes.values()].sort((a, b) => a.coste - b.coste).slice(0, CAMINOS);
  }

  // Se deshace el mejor camino de atrás hacia delante para saber cada corte.
  const salida = [];
  let camino = caminos[0];
  for (let i = grupos.length - 1; i >= 0; i--, camino = camino.previo) {
    const { notas: acorde } = grupos[i];
    const izquierda = new Set([...acorde].sort((a, b) => a.p - b.p).slice(0, camino.corte));
    // "me" es la mano elegida en el editor y "mv" la que se ve en el vídeo; mandan por ese orden.
    for (let j = acorde.length - 1; j >= 0; j--) {
      salida.push({ ...acorde[j], m: acorde[j].me ?? acorde[j].mv ?? (izquierda.has(acorde[j]) ? 'I' : 'D') });
    }
  }
  return salida.reverse();
}

/**
 * Versión para empezar: una nota por mano (la más aguda de la derecha y la más
 * grave de la izquierda) y sin notas seguidas a menos de `separacion` segundos.
 */
export function simplificar(notas, separacion = 0.2) {
  const salida = [];
  const ultima = { I: -Infinity, D: -Infinity };
  for (const grupo of agrupar(notas, 0.08)) {
    for (const mano of ['I', 'D']) {
      const deMano = grupo.notas.filter((n) => n.m === mano);
      if (!deMano.length || grupo.t - ultima[mano] < separacion) continue;
      const elegida = deMano.reduce((a, b) => ((mano === 'D' ? b.p > a.p : b.p < a.p) ? b : a));
      salida.push(elegida);
      ultima[mano] = grupo.t;
    }
  }
  return salida;
}

/**
 * Hace que todo quepa en un teclado de `min` a `max`. Si sobran pocas notas se
 * cambian de octava solo esas; la canción entera se mueve únicamente cuando así
 * cabe bastante más (más de un 5 % de las notas).
 */
export function ajustarRango(notas, min, max) {
  const cabe = (p) => p >= min && p <= max;
  const dentro = (s) => notas.filter((n) => cabe(n.p + s)).length;
  const candidato = [-12, 12, -24, 24, -36, 36].reduce((a, b) => (dentro(b) > dentro(a) ? b : a), 0);
  const desplazamiento = dentro(candidato) - dentro(0) > notas.length * 0.05 ? candidato : 0;

  let plegadas = 0;
  const salida = [];
  const porTecla = new Map(); // última nota puesta en cada tecla
  for (const n of [...notas].sort((a, b) => a.t - b.t)) {
    let p = n.p + desplazamiento;
    if (!cabe(p)) plegadas++;
    while (p < min) p += 12;
    while (p > max) p -= 12;
    const previa = porTecla.get(p);
    if (previa && n.t - previa.t <= 0.05) continue; // dos notas caen en la misma tecla
    // Una tecla no puede volver a bajar sin haberse soltado antes.
    if (previa && previa.t + previa.d > n.t) previa.d = n.t - previa.t - 0.02;
    const nueva = { ...n, p };
    porTecla.set(p, nueva);
    salida.push(nueva);
  }
  return { notas: salida, desplazamiento, plegadas };
}

const sinTildes = (texto) => texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/**
 * Las canciones que se ven en el gestor. `carpeta` es 'todas', 'sueltas' o el id
 * de una carpeta; la búsqueda no distingue mayúsculas ni tildes.
 */
export function filtrarCanciones(canciones, { carpeta = 'todas', texto = '', orden = 'recientes' } = {}) {
  const buscado = sinTildes(texto.trim());
  const comparar = {
    recientes: (a, b) => (b.fecha ?? 0) - (a.fecha ?? 0),
    nombre: (a, b) => a.titulo.localeCompare(b.titulo, 'es', { sensitivity: 'base', numeric: true }),
    duracion: (a, b) => a.duracion - b.duracion,
  }[orden];
  return canciones
    .filter((c) => carpeta === 'todas' || (carpeta === 'sueltas' ? !c.carpeta : c.carpeta === carpeta))
    .filter((c) => sinTildes(c.titulo).includes(buscado))
    .sort(comparar);
}

/**
 * Las canciones para un desplegable: un grupo por carpeta y al final las sueltas.
 * Sin carpetas hay un solo grupo, sin nombre.
 */
export function porCarpetas(carpetas, canciones, orden) {
  const grupo = (nombre, carpeta) => ({ nombre, canciones: filtrarCanciones(canciones, { carpeta, orden }) });
  return [...carpetas.map((c) => grupo(c.nombre, c.id)), grupo(carpetas.length ? 'Sin carpeta' : null, 'sueltas')]
    .filter((g) => g.canciones.length);
}

/** Recuerda qué teclas se han pulsado, para decidir si un acorde está tocado. */
export class Pulsaciones {
  constructor() {
    this.mapa = new Map();
  }

  bajar(p, ahora) {
    this.mapa.set(p, { cuando: ahora, abajo: true, usada: false });
  }

  soltar(p) {
    const e = this.mapa.get(p);
    if (e) e.abajo = false;
  }

  estaAbajo(p) {
    return this.mapa.get(p)?.abajo ?? false;
  }

  /** Vale una pulsación sin usar: reciente, o mantenida desde hace poco. */
  vale(p, ahora) {
    const e = this.mapa.get(p);
    return !!e && !e.usada && ahora - e.cuando <= (e.abajo ? 2000 : 600);
  }

  /** Si están todas, las gasta (cada repetición exige volver a pulsar). */
  consumir(teclas, ahora) {
    if (!teclas.every((p) => this.vale(p, ahora))) return false;
    for (const p of teclas) this.mapa.get(p).usada = true;
    return true;
  }

  olvidar() {
    for (const e of this.mapa.values()) e.usada = true;
  }
}

/** Índice de la primera cosa (ordenada por .t) que empieza en `t` o después. */
export function primeraDesde(lista, t) {
  let a = 0;
  let b = lista.length;
  while (a < b) {
    const c = (a + b) >> 1;
    if (lista[c].t < t) a = c + 1;
    else b = c;
  }
  return a;
}
