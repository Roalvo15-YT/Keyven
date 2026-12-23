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

const media = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const acotar = (x, min, max) => Math.min(max, Math.max(min, x));

/**
 * El audio no dice qué mano toca cada nota: se estima. Si el acorde tiene un
 * hueco grande se parte por ahí; si no, va entero a la mano que esté más cerca.
 * Excepción: un acorde medio-grave justo después de un bajo suelto (vals,
 * balada) es acompañamiento de la izquierda.
 */
export function asignarManos(notas) {
  let izq = 48;
  let der = 72;
  let ultimoBajo = -Infinity;
  const salida = [];
  for (const grupo of agrupar(notas)) {
    const ps = grupo.notas.map((n) => n.p).sort((a, b) => a - b);
    let hueco = 0;
    let corte = 0;
    for (let i = 1; i < ps.length; i++) {
      if (ps[i] - ps[i - 1] > hueco) {
        hueco = ps[i] - ps[i - 1];
        corte = ps[i];
      }
    }
    const ancho = ps[ps.length - 1] - ps[0];
    if (!(hueco >= 9 || (ancho > 12 && hueco >= 5))) {
      const centro = media(ps);
      const trasBajo = ps.length >= 3 && ps[ps.length - 1] <= 66 && grupo.t - ultimoBajo <= 1.6;
      corte = trasBajo || Math.abs(centro - izq) < Math.abs(centro - der) ? Infinity : -Infinity;
    }
    const deIzq = [];
    const deDer = [];
    for (const n of grupo.notas) {
      const m = n.p < corte ? 'I' : 'D';
      (m === 'I' ? deIzq : deDer).push(n.p);
      salida.push({ ...n, m });
    }
    if (deIzq.some((p) => p <= 47)) ultimoBajo = grupo.t;
    if (deIzq.length) izq = acotar(0.7 * izq + 0.3 * media(deIzq), 33, 59);
    if (deDer.length) der = acotar(0.7 * der + 0.3 * media(deDer), 62, 88);
  }
  return salida;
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
