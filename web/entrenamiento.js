// Modo entrenamiento: cómo se parte una canción para aprenderla y cuándo se da
// por sabido cada paso. Sin nada de pantalla, para poder probarlo con Node.
import { agrupar } from './logica.js';

/** Los pasos posibles, en el orden en que se hacen. */
export const PASOS = {
  escuchar: {
    nombre: 'Escuchar', modo: 'escuchar', mano: 'ambas', velocidad: 100,
    ayuda: 'Escucha y fíjate en qué teclas se encienden.',
  },
  derecha: {
    nombre: 'Derecha', modo: 'esperar', mano: 'D', velocidad: 100,
    ayuda: 'Solo la mano derecha. La canción te espera en cada nota.',
  },
  izquierda: {
    nombre: 'Izquierda', modo: 'esperar', mano: 'I', velocidad: 100,
    ayuda: 'Solo la mano izquierda. La canción te espera en cada nota.',
  },
  juntas: {
    nombre: 'Las dos', modo: 'esperar', mano: 'ambas', velocidad: 100,
    ayuda: 'Las dos manos a la vez, sin prisa.',
  },
  lento: {
    nombre: 'Despacio', modo: 'tocar', mano: 'ambas', velocidad: 60,
    ayuda: 'Ahora la canción no espera. Tócalo despacio.',
  },
  ritmo: {
    nombre: 'A su ritmo', modo: 'tocar', mano: 'ambas', velocidad: 100,
    ayuda: 'Tócalo a la velocidad de la canción.',
  },
};

/**
 * Parte la canción en trozos que se puedan memorizar, cortando por donde la
 * música respira (la pausa más larga) dentro de los límites de tamaño.
 * Devuelve [{desde, hasta}]: cada trozo son las notas con desde <= t < hasta.
 *
 * Lo normal es que mande el tiempo (una frase); el número de acordes solo acorta
 * los pasajes muy densos.
 */
export function cortarFragmentos(notas, { minGrupos = 6, maxGrupos = 48, minSeg = 6, maxSeg = 12 } = {}) {
  // En las canciones transcritas las notas de un acorde no empiezan clavadas.
  const grupos = agrupar(notas, 0.1);
  if (!grupos.length) return [];
  const sonaba = []; // hasta cuándo suena lo anterior a cada acorde
  let fin = -Infinity;
  for (const g of grupos) {
    sonaba.push(fin);
    for (const n of g.notas) fin = Math.max(fin, n.t + n.d);
  }

  const cortes = [0];
  let i = 0;
  // Mientras lo que queda no quepa en un solo trozo.
  while (grupos.length - i > maxGrupos || fin - grupos[i].t > maxSeg) {
    let mejor = null;
    let puntos = -Infinity;
    // Nunca se deja al final una cola diminuta: ni pocos acordes ni pocos segundos.
    for (let j = i + 1; j <= grupos.length - minGrupos; j++) {
      const cuantos = j - i;
      const dura = grupos[j].t - grupos[i].t;
      if (cuantos > maxGrupos || (dura > maxSeg && mejor !== null) || fin - grupos[j].t < minSeg / 2) break;
      if (dura < minSeg && cuantos < maxGrupos) continue;
      if (cuantos < minGrupos && dura < maxSeg) continue;
      const pausa = grupos[j].t - grupos[j - 1].t;
      const silencio = Math.max(0, grupos[j].t - sonaba[j]);
      const valor = pausa + 2 * silencio + 0.2 * (cuantos / maxGrupos); // a igualdad, el más largo
      if (valor > puntos) [mejor, puntos] = [j, valor];
      if (dura > maxSeg) break;
    }
    if (mejor === null) break;
    cortes.push(mejor);
    i = mejor;
  }
  return cortes.map((c, k) => ({
    desde: grupos[c].t,
    hasta: k + 1 < cortes.length ? grupos[cortes[k + 1]].t : Infinity,
  }));
}

/**
 * La lección entera: cada fragmento (escuchar, cada mano, las dos, despacio y a
 * su ritmo), la unión con el anterior y, al final, la canción completa.
 */
export function crearPlan(fragmentos, notas) {
  const secciones = [];
  const pasos = [];
  const anadir = (tipo, primero, ultimo, claves) => {
    const { desde } = fragmentos[primero];
    const { hasta } = fragmentos[ultimo];
    const suyas = notas.filter((n) => n.t >= desde && n.t < hasta);
    if (!suyas.length) return;
    const ultimaNota = suyas.reduce((a, n) => Math.max(a, n.t), desde);
    const seccion = {
      tipo, primero, ultimo, desde, hasta,
      // Una nota muy larga al final no alarga el paso más de unos segundos.
      fin: Math.min(suyas.reduce((a, n) => Math.max(a, n.t + n.d), desde), ultimaNota + 4),
      pasos: [],
    };
    const manos = ['D', 'I'].filter((m) => suyas.some((n) => n.m === m));
    // Con una sola mano no hay nada que juntar.
    const porManos = manos.length === 2
      ? ['derecha', 'izquierda', 'juntas']
      : [manos[0] === 'I' ? 'izquierda' : 'derecha'];
    for (const clave of claves(porManos)) {
      seccion.pasos.push(pasos.length);
      pasos.push({ clave, seccion: secciones.length });
    }
    secciones.push(seccion);
  };

  const seguido = (porManos) => [porManos.at(-1), 'lento', 'ritmo'];
  for (let i = 0; i < fragmentos.length; i++) {
    anadir('fragmento', i, i, (porManos) => ['escuchar', ...porManos, 'lento', 'ritmo']);
    // Cada fragmento nuevo se enlaza con el anterior (con dos, eso ya es la canción entera).
    if (i > 0 && fragmentos.length > 2) anadir('union', i - 1, i, seguido);
  }
  if (fragmentos.length > 1) anadir('completa', 0, fragmentos.length - 1, seguido);
  return { secciones, pasos, fragmentos: fragmentos.length };
}

export function tituloSeccion(plan, { tipo, primero, ultimo }) {
  if (tipo === 'completa') return 'La canción entera';
  if (tipo === 'union') return `Unir los fragmentos ${primero + 1} y ${ultimo + 1}`;
  return `Fragmento ${primero + 1} de ${plan.fragmentos}`;
}

/** ¿Se da por sabido? Esperando se pide más que a ritmo; un fallo suelto se perdona. */
export function evaluar(modo, { aciertos, fallos }) {
  const total = aciertos + fallos;
  const precision = total ? Math.round((100 * aciertos) / total) : 0;
  const minimo = modo === 'tocar' ? 80 : 90;
  // Sin nada que tocar (al adaptar al teclado no quedó ninguna nota) no hay qué exigir.
  const aprobado = !total || (aciertos > 0 && (precision >= minimo || (fallos <= 1 && aciertos >= 3)));
  return { precision, minimo, aprobado };
}

/** La velocidad (%) del próximo intento: sube si sale y baja si se atasca. */
export function siguienteVelocidad(actual, meta, aprobado, suspensos) {
  if (aprobado) return Math.min(meta, actual + 20);
  return suspensos >= 2 ? Math.max(40, actual - 10) : actual;
}

/**
 * El avance tras cambiar de mano algunas notas: cada paso superado lo sigue estando en su
 * mismo trozo. Los pasos que antes no existían quedan por hacer. Devuelve null si la
 * cadena no era de ese plan.
 */
export function trasladarProgreso(antes, ahora, cadena) {
  if (cadena?.length !== antes.pasos.length) return null;
  const marca = (plan, { seccion, clave }) => {
    const { tipo, primero, ultimo } = plan.secciones[seccion];
    return `${tipo} ${primero} ${ultimo} ${clave}`;
  };
  const hechos = new Set(antes.pasos.filter((_, i) => cadena[i] === '1').map((paso) => marca(antes, paso)));
  return ahora.pasos.map((paso) => (hechos.has(marca(ahora, paso)) ? '1' : '0')).join('');
}

/** El progreso se guarda como una cadena de unos y ceros, uno por paso. */
export function leerProgreso(cadena, cuantos) {
  return cadena?.length === cuantos ? [...cadena].map((c) => c === '1') : Array(cuantos).fill(false);
}

export const escribirProgreso = (hechos) => hechos.map((h) => (h ? '1' : '0')).join('');
