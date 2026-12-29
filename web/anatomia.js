// Cómo se abre una mano de verdad sobre el teclado. Sin nada de pantalla, para poder probarlo.
//
// Todo va en anchos de tecla blanca (23,5 mm): `a` hacia el meñique y `b` hacia el fondo del
// teclado, con el origen en el nudillo del corazón de una mano derecha. Los huesos no se
// estiran: para llegar lejos los dedos solo giran sobre sus nudillos, casi todo lo ponen el
// pulgar y el meñique, y los otros tres les acompañan en abanico. Las separaciones máximas
// son las medidas en manos adultas (pulgar-índice unos 55 grados, índice-corazón 18,
// corazón-anular 15, anular-meñique 30), que dan para una novena.

const RAD = Math.PI / 180;
const seno = (grados) => Math.sin(grados * RAD);
const acotar = (v, min, max) => Math.min(Math.max(v, min), max);
const entre = (a, b, k) => a + (b - a) * k;

// Del índice al meñique.
const NUDILLOS = [[-0.95, -0.12], [-0.05, 0], [0.82, -0.1], [1.6, -0.42]];
const LARGOS = [3.5, 3.85, 3.65, 2.95]; // del nudillo a la yema, con el dedo estirado
const GIRO_REPOSO = [-4, 0, 4, 10]; // grados desde el frente, positivos hacia el meñique
const GIRO_MIN = [-24, -14, -10, -6];
const GIRO_MAX = [14, 14, 22, 46];
const ENTRE_VECINOS = [18, 15, 32]; // lo más que se separa cada dedo del anterior
const CURVADO = 0.84; // parte del largo que se ve con el dedo arqueado; al abrirlo se estira
const ENSANCHE = 0.12; // lo que se abre la palma al estirar la mano

// El pulgar: tres huesos desde la raíz, junto a la muñeca, con sus giros en cada postura.
const PULGAR_RAIZ = [-0.75, -2.7];
const PULGAR_HUESOS = [1.95, 1.4, 1.1];
const PULGAR = { metido: [-4, 34, 60], reposo: [-32, -14, 0], abierto: [-58, -52, -46] };

// Lo que cede cada dedo (del pulgar al meñique) antes de que tenga que moverse la mano.
const HOLGURA = [1.6, 0.7, 0.55, 0.65, 1.1];

/** Las articulaciones del pulgar con apertura `q`: de -1 (bajo la palma) a 1 (abierto del todo). */
function pulgar(q, acorta = 0) {
  const otra = q < 0 ? PULGAR.metido : PULGAR.abierto;
  let [a, b] = PULGAR_RAIZ;
  return [[a, b], ...PULGAR_HUESOS.map((largo, i) => {
    const giro = entre(PULGAR.reposo[i], otra[i], Math.abs(q)) * RAD;
    const l = i === 2 ? largo - acorta : largo;
    a += l * Math.sin(giro);
    b += l * Math.cos(giro);
    return [a, b];
  })];
}

const yemaPulgar = (q) => pulgar(q).at(-1)[0];

/** La apertura que deja la yema del pulgar en `a`, o lo más cerca que pueda. */
function aperturaPulgar(a) {
  let [min, max] = [-1, 1];
  for (let i = 0; i < 24; i++) {
    const q = (min + max) / 2;
    if (yemaPulgar(q) > a) min = q;
    else max = q;
  }
  return (min + max) / 2;
}

/**
 * La mano que pone cada dedo sobre su tecla. `dedos`, del pulgar al meñique: {a, fija,
 * altura}, donde `a` es dónde tendría que quedar la yema, `fija` (de 0 a 1) si ese dedo
 * tiene tecla (los demás van relajados) y `altura` de 1 (levantado) a -1 (hundido).
 *
 * Devuelve {centro, ancho, dedos}: el origen de la mano en la misma medida que `a`, cuánto
 * se ha ensanchado la palma (1 en reposo) y las articulaciones [a, b] de cada dedo, de la
 * raíz a la yema, relativas al origen.
 */
export function esqueleto(dedos) {
  const fija = dedos.map((d) => d.fija);
  const destino = dedos.map((d) => d.a);

  // Cuánto hay que abrirse: la mayor distancia entre dos dedos con tecla.
  let tramo = 0;
  for (let i = 0; i < 5; i++) {
    for (let j = i + 1; j < 5; j++) {
      tramo = Math.max(tramo, Math.abs(destino[j] - destino[i]) * Math.min(fija[i], fija[j]));
    }
  }
  const ancho = 1 + ENSANCHE * acotar((tramo - 4) / 3.5, 0, 1);
  const nudillos = NUDILLOS.map(([a, b]) => [a * ancho, b]);

  const punta = (i, giro, largo) => nudillos[i][0] + LARGOS[i] * largo * seno(giro);
  const reposo = [yemaPulgar(0), ...nudillos.map((_, i) => punta(i, GIRO_REPOSO[i], CURVADO))];
  const limites = [
    [yemaPulgar(1), yemaPulgar(-1)],
    ...nudillos.map((_, i) => [punta(i, GIRO_MIN[i], 0.94), punta(i, GIRO_MAX[i], 0.94)]),
  ];

  // Dónde se pone la mano: donde los dedos que tocan van más cómodos, sin pasarse de lo que alcanzan.
  let suma = 0;
  let peso = 0;
  let desde = -Infinity;
  let hasta = Infinity;
  destino.forEach((a, i) => {
    const p = (fija[i] + 0.001) / HOLGURA[i] ** 2;
    suma += p * (a - reposo[i]);
    peso += p;
    const margen = (1 - fija[i]) * 20;
    desde = Math.max(desde, a - limites[i][1] - margen);
    hasta = Math.min(hasta, a - limites[i][0] + margen);
  });
  // Si ni abierta del todo llega, lo que falta se reparte entre los dos extremos.
  const centro = desde <= hasta ? acotar(suma / peso, desde, hasta) : (desde + hasta) / 2;

  // Los dedos con tecla giran hasta ella.
  const q = aperturaPulgar(destino[0] - centro);
  const conTecla = nudillos.map(([a], i) => Math.asin(acotar(
    (destino[i + 1] - centro - a) / (LARGOS[i] * 0.9), seno(GIRO_MIN[i]), seno(GIRO_MAX[i]),
  )) / RAD);

  // Los libres acompañan a los que tocan: cuanto más cerca, más.
  const abierto = [-Math.max(q, 0) * 14, ...conTecla.map((giro, i) => giro - GIRO_REPOSO[i])];
  const arrastre = (dedo) => {
    let total = 0;
    let partes = 0.001;
    abierto.forEach((giro, j) => {
      if (j === dedo) return;
      const p = fija[j] / (dedo - j) ** 2;
      total += p * giro;
      partes += p;
    });
    return (total / partes) * 0.7;
  };
  const giros = conTecla.map((giro, i) => entre(GIRO_REPOSO[i] + arrastre(i + 1), giro, fija[i + 1]));
  for (let i = 1; i < 4; i++) {
    const comodo = acotar(giros[i], giros[i - 1] - 2, giros[i - 1] + ENTRE_VECINOS[i - 1]);
    giros[i] = entre(comodo, giros[i], fija[i + 1]);
  }

  const acorta = dedos.map((d) => (d.altura > 0 ? 0.35 : 0.1) * d.altura);
  const libre = (ancho - 1) / ENSANCHE * 0.5; // con la mano abierta, el pulgar libre se separa algo
  const [raiz, nudo, falange, yema] = pulgar(entre(libre, q, fija[0]), acorta[0]);
  const medio = [entre(nudo[0], falange[0], 0.55), entre(nudo[1], falange[1], 0.55)];

  return {
    centro,
    ancho,
    dedos: [
      [raiz, nudo, medio, falange, yema],
      ...nudillos.map(([a, b], i) => {
        const estirado = acotar(Math.abs(giros[i] - GIRO_REPOSO[i]) / 30, 0, 1);
        const largo = LARGOS[i] * entre(CURVADO, 0.94, estirado) - acorta[i + 1];
        // Un poco arqueado hacia fuera, como encorvado sobre la tecla.
        return [[0, 0], [0.42, 0.06], [0.76, 0.035], [1, 0]].map(([parte, arco]) => [
          a + largo * parte * seno(giros[i]) + arco * (i - 1.5),
          b + largo * parte * Math.cos(giros[i] * RAD),
        ]);
      }),
    ],
  };
}
