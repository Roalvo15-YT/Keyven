// Qué dedo toca cada nota y cómo está cada mano en cada momento, para las manos guía.
// Sin nada de pantalla, para poder probarlo con Node.
//
// Las posiciones se miden en anchos de tecla blanca (Do = 0, Re = 1… y las negras a medio
// camino), y los dedos van del 1 (pulgar) al 5 (meñique).
import { agrupar, esNegra, primeraDesde } from './logica.js';

const EN_OCTAVA = [0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6];
export const posicion = (p) => 7 * Math.floor(p / 12) + EN_OCTAVA[p % 12];

// La mano izquierda es el espejo de la derecha: vista al revés, se calcula igual.
const sentido = (mano) => (mano === 'I' ? -1 : 1);

const DEDOS = [1, 2, 3, 4, 5];
/** Todas las maneras de elegir `k` dedos, en orden. */
const combinaciones = (k, desde = 1) => (k === 0 ? [[]]
  : DEDOS.filter((d) => d >= desde && d <= 6 - k)
    .flatMap((d) => combinaciones(k - 1, d + 1).map((resto) => [d, ...resto])));
const OPCIONES = [0, 1, 2, 3, 4, 5].map((k) => combinaciones(k));

const PREFERENCIA = [0, 0.1, 0, 0, 0.15, 0.2]; // en caso de duda, los dedos centrales
const ABERTURA_PULGAR = [0, 0, 5, 6, 6.5, 7]; // teclas entre el pulgar y cada dedo sin forzar

/** Las teclas de un acorde de una mano, de la que toca el dedo más bajo a la del más alto. */
function paso(grupo, mano) {
  const teclas = [...new Set(grupo.notas.map((n) => n.p))]
    .map((p) => ({ p, u: sentido(mano) * posicion(p), negra: esNegra(p) }))
    .sort((a, b) => a.u - b.u);
  const opciones = teclas.length <= 5
    ? OPCIONES[teclas.length]
    // Más de cinco no caben en una mano: se comparten dedos.
    : [teclas.map((_, i) => 1 + Math.round((i * 4) / (teclas.length - 1)))];
  return { t: grupo.t, notas: grupo.notas, teclas, opciones };
}

/** Lo incómodo de poner esos dedos en ese acorde. */
function posturaForzada({ teclas }, dedos) {
  let coste = 0;
  for (let i = 0; i < teclas.length; i++) {
    coste += PREFERENCIA[dedos[i]];
    if (teclas[i].negra && (dedos[i] === 1 || dedos[i] === 5)) coste += 0.6;
    if (!i) continue;
    const [a, b] = [dedos[i - 1], dedos[i]];
    const separadas = teclas[i].u - teclas[i - 1].u;
    const natural = b - a;
    const tope = a === 1 ? ABERTURA_PULGAR[b] : natural * 1.5 + 0.5;
    coste += 4 * Math.max(0, separadas - tope)
      + 0.4 * Math.max(0, separadas - natural) + 0.8 * Math.max(0, natural - separadas);
  }
  return coste;
}

/** Dónde queda el pulgar de una mano relajada que toca así. */
const sitio = ({ teclas }, dedos) => teclas.reduce((suma, k, i) => suma + k.u - (dedos[i] - 1), 0) / teclas.length;

/** Lo que cuesta pasar de un acorde al siguiente. */
function cambio(antes, dedosAntes, ahora, dedos) {
  const dt = Math.max(ahora.t - antes.t, 0.1);
  const prisa = 0.4 + 0.2 / dt;
  let salto = Math.abs(sitio(ahora, dedos) - sitio(antes, dedosAntes));
  let coste = 0;
  if (antes.teclas.length === 1 && ahora.teclas.length === 1) {
    const avance = ahora.teclas[0].u - antes.teclas[0].u;
    const [de, a] = [dedosAntes[0], dedos[0]];
    // El pulgar pasa por debajo (o un dedo por encima de él) para seguir una escala.
    const porDebajo = Math.abs(avance) <= 2
      && ((avance > 0 && a === 1 && de >= 2 && de <= 4) || (avance < 0 && de === 1 && a >= 2 && a <= 4));
    if (porDebajo) salto *= 0.35;
    else if (avance * (a - de) < 0 && Math.abs(avance) <= 4) coste += a === 1 || de === 1 ? 3 : 6; // cruzar dedos
    else if (avance && a === de) coste += dt < 1 ? 1.5 : 0.4; // el mismo dedo a otra tecla
    else if (!avance && a !== de) coste += 1; // cambiar de dedo sin moverse
  } else {
    for (let i = 0; i < dedos.length; i++) {
      const j = dedosAntes.indexOf(dedos[i]);
      if (j >= 0 && ahora.teclas[i].p !== antes.teclas[j].p) coste += 0.3;
    }
  }
  return coste + salto * prisa;
}

/** El mejor dedo para cada acorde de una mano, mirando la canción entera. */
function mejoresDedos(pasos) {
  let costes = pasos.length ? pasos[0].opciones.map((o) => posturaForzada(pasos[0], o)) : [];
  const previos = [];
  for (let i = 1; i < pasos.length; i++) {
    const elegidos = [];
    costes = pasos[i].opciones.map((dedos, o) => {
      let mejor = Infinity;
      pasos[i - 1].opciones.forEach((antes, j) => {
        const total = costes[j] + cambio(pasos[i - 1], antes, pasos[i], dedos);
        if (total < mejor) {
          mejor = total;
          elegidos[o] = j;
        }
      });
      return mejor + posturaForzada(pasos[i], dedos);
    });
    previos.push(elegidos);
  }
  const salida = new Array(pasos.length);
  let o = costes.indexOf(Math.min(...costes));
  for (let i = pasos.length - 1; i >= 0; i--) {
    salida[i] = pasos[i].opciones[o];
    if (i) o = previos[i - 1][o];
  }
  return salida;
}

/** Apunta en cada nota, según su mano `m`, el `dedo` con el que tocarla. */
export function digitar(notas) {
  for (const mano of ['I', 'D']) {
    const pasos = agrupar(notas.filter((n) => n.m === mano)).map((g) => paso(g, mano));
    mejoresDedos(pasos).forEach((dedos, i) => {
      const porTecla = new Map(pasos[i].teclas.map((k, j) => [k.p, dedos[j]]));
      for (const n of pasos[i].notas) n.dedo = porTecla.get(n.p);
    });
  }
  return notas;
}

/** Dónde va cada uno de los cinco dedos en un acorde, también los que no tocan. */
function postura(notas, mano) {
  const s = sentido(mano);
  const usados = new Map();
  for (const n of notas) usados.set(n.dedo, { u: s * posicion(n.p), negra: esNegra(n.p) ? 1 : 0 });
  const conocidos = [...usados.keys()].sort((a, b) => a - b);
  return DEDOS.map((f) => {
    let { u, negra } = usados.get(f) ?? {};
    if (u === undefined) {
      const a = conocidos.findLast((d) => d < f);
      const b = conocidos.find((d) => d > f);
      if (a === undefined) u = usados.get(b).u - (b - f);
      else if (b === undefined) u = usados.get(a).u + (f - a);
      else u = usados.get(a).u + ((usados.get(b).u - usados.get(a).u) * (f - a)) / (b - a);
      negra = 0;
    }
    return { x: s * u, negra, fija: usados.has(f) ? 1 : 0 };
  });
}

/** Las posturas de cada mano a lo largo de la canción. Las notas necesitan `m` y `dedo`. */
export function prepararGuia(notas) {
  const guia = {};
  for (const mano of ['I', 'D']) {
    guia[mano] = agrupar(notas.filter((n) => n.m === mano && n.dedo))
      .map((g) => ({ t: g.t, notas: g.notas, dedos: postura(g.notas, mano) }));
  }
  return guia;
}

export const ANTELACION = 0.35; // segundos que tarda la mano en ir a la postura siguiente
const AVISO = 0.6; // con cuánto tiempo se señala el dedo que va a tocar
const GOLPE = 0.06; // lo que tarda un dedo en bajar la tecla
const SUBIDA = 0.14; // lo que tarda en prepararse antes de tocar y en volver al soltar
const suave = (s) => s * s * (3 - 2 * s);
const entre = (a, b, s) => a + (b - a) * s;
const ALCANCE = 8; // teclas blancas entre dos dedos de una mano: una novena

/**
 * Si la mano puede seguir sujetando la nota `n` mientras toca las de `paso`. Si queda fuera
 * de su alcance, los dedos tendrían que cruzarse o ese mismo dedo hace falta en otra tecla,
 * la suelta y la aguanta el pedal.
 */
function sujetable(n, paso, mano) {
  return paso.notas.every((m) => {
    const distancia = sentido(mano) * (posicion(m.p) - posicion(n.p));
    if (Math.abs(distancia) > ALCANCE || (distancia && m.dedo === n.dedo)) return false;
    return n.dedo === 1 || m.dedo === 1 || distancia * (m.dedo - n.dedo) >= 0;
  });
}

/**
 * Cómo está la mano en el segundo `t`: para cada dedo, {x, negra, fija, nota, pronto, altura}.
 * `x` va en anchos de tecla blanca; `fija` (de 0 a 1) dice si ese dedo tiene tecla o solo
 * acompaña; `nota` es la que tiene que mantener pulsada ahora, `pronto` marca los que van a
 * tocar enseguida y `altura` va de 1 (levantado) a -1 (hundido en la tecla). `salto` (de 0 a
 * 1) es lo que la mano se alza mientras se desplaza.
 * Devuelve null si la mano no toca nada.
 */
export function poseEn(pasos, t) {
  if (!pasos?.length) return null;
  const i = primeraDesde(pasos, t + 0.001) - 1;
  const actual = pasos[Math.max(i, 0)];
  const siguiente = pasos[i + 1];
  let s = 0;
  if (i >= 0 && siguiente) {
    // Sale hacia la postura siguiente en cuanto suelta lo que tiene, y si no suelta, con el tiempo justo.
    const suelta = Math.max(...actual.notas.map((n) => n.t + n.d));
    const desde = Math.max(actual.t + Math.min(0.1, (siguiente.t - actual.t) / 3),
      Math.min(suelta, siguiente.t - ANTELACION));
    s = suave(Math.min(1, Math.max(0, (t - desde) / Math.min(ANTELACION, siguiente.t - desde))));
  }
  const dedos = actual.dedos.map((d, f) => ({
    x: s ? entre(d.x, siguiente.dedos[f].x, s) : d.x,
    negra: s ? entre(d.negra, siguiente.dedos[f].negra, s) : d.negra,
    fija: s ? entre(d.fija, siguiente.dedos[f].fija, s) : d.fija,
    nota: null,
    pronto: false,
    altura: 0,
  }));
  dedos.salto = 0;
  if (s > 0 && s < 1) {
    const recorrido = Math.max(...actual.dedos.map((d, f) => Math.abs(siguiente.dedos[f].x - d.x)));
    dedos.salto = Math.sin(Math.PI * s) * Math.min(1, recorrido / 5);
  }
  const hasta = pasos.slice(Math.max(0, i - 4), i + 1).flatMap((p) => p.notas);
  // El dedo que acaba de soltar aún está volviendo arriba.
  for (const n of hasta) {
    const hace = t - (n.t + n.d);
    if (hace >= 0 && hace < SUBIDA) dedos[n.dedo - 1].altura = hace / SUBIDA - 1;
  }
  if (siguiente && siguiente.t - t <= AVISO) {
    for (const n of siguiente.notas) {
      const dedo = dedos[n.dedo - 1];
      dedo.pronto = true;
      if (siguiente.t - t < SUBIDA) dedo.altura = 1 - (siguiente.t - t) / SUBIDA;
    }
  }
  // Un dedo que mantiene una nota se queda en su tecla aunque la mano ya se esté yendo, mientras
  // la mano dé de sí. Cuando la deja, sale de ella hacia su sitio sin saltos.
  const mano = actual.notas[0].m;
  for (const n of hasta) {
    const hace = t - (n.t + n.d);
    if (hace >= SUBIDA) continue;
    if (!actual.notas.includes(n) && !sujetable(n, actual, mano)) continue; // ya la aguanta el pedal
    const seVa = s > 0 && !sujetable(n, siguiente, mano) ? s : 0;
    const lejos = Math.max(seVa, hace / SUBIDA, 0); // 0 sobre la tecla, 1 en su sitio en la mano
    const dedo = dedos[n.dedo - 1];
    Object.assign(dedo, {
      x: entre(posicion(n.p), dedo.x, lejos),
      negra: entre(esNegra(n.p) ? 1 : 0, dedo.negra, lejos),
      fija: entre(1, dedo.fija, lejos),
    });
    if (hace < 0 && !seVa) Object.assign(dedo, { nota: n, altura: 1 - 2 * Math.min(1, Math.max(0, t - n.t) / GOLPE) });
  }
  return dedos;
}
