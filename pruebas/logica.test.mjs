import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  Pulsaciones, agrupar, ajustarRango, asignarManos, filtrarCanciones, limpiar, nombreNota, porCarpetas, primeraDesde,
  simplificar,
} from '../web/logica.js';

const nota = (p, t, d = 0.5, m) => ({ p, t, d, v: 80, ...(m && { m }) });

test('el gestor filtra por carpeta y texto, sin tildes, y ordena', () => {
  const canciones = [
    { id: 'a', titulo: 'Mägo de Oz', duracion: 200, fecha: 1, carpeta: 'x' },
    { id: 'b', titulo: 'Für Elise', duracion: 80, fecha: 3, carpeta: null },
    { id: 'c', titulo: 'Gymnopédie', duracion: 240, fecha: 2 },
  ];
  const ids = (opciones) => filtrarCanciones(canciones, opciones).map((c) => c.id);
  assert.deepEqual(ids(), ['b', 'c', 'a']);
  assert.deepEqual(ids({ orden: 'nombre' }), ['b', 'c', 'a']);
  assert.deepEqual(ids({ orden: 'duracion' }), ['b', 'a', 'c']);
  assert.deepEqual(ids({ carpeta: 'x' }), ['a']);
  assert.deepEqual(ids({ carpeta: 'sueltas' }), ['b', 'c']);
  assert.deepEqual(ids({ texto: ' mago ' }), ['a']);
  assert.deepEqual(ids({ texto: 'GYMNOPEDIE' }), ['c']);
  assert.deepEqual(canciones.map((c) => c.id), ['a', 'b', 'c'], 'no desordena la lista original');
});

test('nombres de las notas', () => {
  assert.equal(nombreNota(60), 'Do4');
  assert.equal(nombreNota(69, 'en'), 'A4');
  assert.equal(nombreNota(61, 'es', false), 'Do♯');
});

test('limpia chispazos y une notas partidas sin tocar las repeticiones reales', () => {
  const r = limpiar([
    { p: 62, t: 1, d: 0.09, v: 56 }, { p: 62, t: 1.09, d: 0.34, v: 20 },
    { p: 93, t: 1, d: 0.01, v: 50 }, { p: 51, t: 1, d: 2, v: 11 },
    { p: 64, t: 2, d: 0.4, v: 64 }, { p: 64, t: 2.41, d: 0.4, v: 62 },
  ]);
  assert.deepEqual(r.map((n) => [n.p, n.t, Number(n.d.toFixed(2))]), [[62, 1, 0.43], [64, 2, 0.4], [64, 2.41, 0.4]]);
});

test('agrupa en acordes lo que suena casi a la vez', () => {
  const g = agrupar([nota(64, 1.02), nota(60, 1), nota(67, 1.2)]);
  assert.deepEqual(g.map((x) => x.notas.map((n) => n.p)), [[60, 64], [67]]);
});

test('reparte bajo y melodía entre las dos manos', () => {
  const r = asignarManos([nota(36, 0), nota(43, 0), nota(72, 0), nota(76, 0), nota(74, 1), nota(48, 1.5)]);
  assert.deepEqual(r.map((n) => `${n.p}${n.m}`), ['36I', '43I', '72D', '76D', '74D', '48I']);
});

test('un acorde tras un bajo suelto es de la izquierda; sin bajo, de la derecha', () => {
  const acorde = (t) => [nota(59, t), nota(62, t), nota(66, t)];
  const conBajo = asignarManos([nota(43, 0), ...acorde(1.1)]);
  assert.deepEqual(conBajo.map((n) => n.m), ['I', 'I', 'I', 'I']);
  assert.deepEqual(asignarManos(acorde(0)).map((n) => n.m), ['D', 'D', 'D']);
});

// Cada manojo es un acorde: [instante, duración, teclas de la izquierda, teclas de la derecha].
const reparte = (manojos) => {
  const r = asignarManos(manojos.flatMap(([t, d, izq, der]) => [...izq, ...der].map((p) => nota(p, t, d))));
  const esperado = manojos.flatMap(([, , izq, der]) => [...izq.map((p) => `${p}I`), ...der.map((p) => `${p}D`)]);
  assert.deepEqual(r.map((n) => `${n.p}${n.m}`), esperado);
};

test('un fraseo por debajo del Do central sigue en la derecha si la izquierda está en el bajo', () => {
  const riff = [52, 55, 57, 55, 52, 59, 57, 52];
  reparte(riff.map((p, i) => [i * 0.22, 0.2, i % 2 ? [] : [28, 40], [p]]));
});

test('con las octavas mantenidas en la izquierda, los tresillos graves son de la derecha', () => {
  reparte([0, 1, 2, 3, 4, 5].map((i) => [i * 0.3, i ? 0.28 : 1.8, i ? [] : [37, 49], [[56, 61, 64][i % 3]]]));
});

test('un acorde se parte donde caben las manos, no por el hueco más grande', () => {
  // Quinta abajo y tríada arriba: el hueco mayor está entre las dos notas graves.
  reparte([[0, 0.5, [48, 55], [60, 64, 67]], [0.5, 0.5, [48, 55], [60, 64, 67]], [1, 0.5, [50, 57], [62, 65, 69]]]);
});

test('el bajo Alberti es de la izquierda aunque pase del Do central', () => {
  const alberti = [60, 67, 64, 67, 60, 67, 64, 67];
  const melodia = { 0: 84, 4: 88 }; // dos notas largas por encima
  reparte(alberti.flatMap((p, i) => [
    [i * 0.22, 0.2, [p], []],
    ...(melodia[i] ? [[i * 0.22, 0.85, [], [melodia[i]]]] : []),
  ]));
});

test('el bajo que sostiene el pedal no impide a la izquierda tocar el acorde', () => {
  // Como en la Gymnopédie: la melodía entra a la vez que el acorde.
  reparte([
    [0, 2.5, [43], []], [0.9, 1.7, [59, 62, 66], [78]], [1.8, 0.9, [], [81]],
    [2.7, 2.5, [38], [79]], [3.6, 1.7, [57, 61, 66], [78]], [4.5, 0.9, [], [73]],
  ]);
});

test('en un bajo seguido de dos notas, la de abajo es de la izquierda', () => {
  reparte([
    [0, 0.06, [44], []], [0, 0.7, [], [72]], [0.2, 0.05, [56], [60]], [0.4, 0.05, [39], []],
    [0.6, 0.05, [56], [60]], [0.8, 0.05, [44], []], [1.0, 0.05, [56], [60]],
  ]);
});

test('la versión sencilla deja una nota por mano y aclara las rápidas', () => {
  const r = simplificar([
    nota(36, 0, 0.5, 'I'), nota(48, 0, 0.5, 'I'), nota(64, 0, 0.5, 'D'), nota(72, 0, 0.5, 'D'),
    nota(74, 0.1, 0.5, 'D'), nota(76, 0.5, 0.5, 'D'),
  ]);
  assert.deepEqual(r.map((n) => n.p), [36, 72, 76]);
});

test('si la canción entera cabe moviéndola de octava, no cambia intervalos', () => {
  const r = ajustarRango([nota(24, 0), nota(31, 1)], 36, 96);
  assert.equal(r.desplazamiento, 12);
  assert.equal(r.plegadas, 0);
  assert.deepEqual(r.notas.map((n) => n.p), [36, 43]);
});

test('por unas pocas notas graves no se mueve la canción entera', () => {
  const notas = Array.from({ length: 40 }, (_, i) => nota(90, i));
  const r = ajustarRango([...notas, nota(26, 40)], 36, 96);
  assert.equal(r.desplazamiento, 0);
  assert.equal(r.plegadas, 1);
  assert.equal(r.notas.at(-1).p, 38);
});

test('lo que no cabe se pliega por octavas y no duplica teclas', () => {
  const r = ajustarRango([nota(60, 0), nota(72, 0), nota(65, 1), nota(100, 2)], 48, 72);
  assert.ok(r.notas.every((n) => n.p >= 48 && n.p <= 72));
  const uno = ajustarRango([nota(60, 0), nota(84, 0)], 48, 72);
  assert.equal(new Set(uno.notas.map((n) => n.p)).size, uno.notas.length);
});

test('un acorde cuenta solo con todas sus teclas y cada repetición exige pulsar otra vez', () => {
  const p = new Pulsaciones();
  p.bajar(60, 1000);
  assert.equal(p.consumir([60, 64], 1010), false);
  p.bajar(64, 1050);
  assert.equal(p.consumir([60, 64], 1060), true);
  assert.equal(p.consumir([60], 1070), false);
  p.soltar(60);
  p.bajar(60, 1100);
  assert.equal(p.consumir([60], 1110), true);
});

test('una pulsación antigua ya soltada no vale', () => {
  const p = new Pulsaciones();
  p.bajar(60, 0);
  p.soltar(60);
  assert.equal(p.consumir([60], 2000), false);
});

test('búsqueda por tiempo', () => {
  const l = [{ t: 0 }, { t: 1 }, { t: 1 }, { t: 3 }];
  assert.equal(primeraDesde(l, 1), 1);
  assert.equal(primeraDesde(l, 2), 3);
  assert.equal(primeraDesde(l, 4), 4);
});

test('el desplegable agrupa por carpetas y deja las sueltas al final', () => {
  const canciones = [
    { id: 'a', titulo: 'Zeta', fecha: 1, carpeta: null },
    { id: 'b', titulo: 'Alfa', fecha: 2, carpeta: 'x' },
    { id: 'c', titulo: 'Beta', fecha: 3, carpeta: null },
  ];
  const resumen = (grupos) => grupos.map((g) => [g.nombre, g.canciones.map((c) => c.id).join('')]);
  const carpetas = [{ id: 'x', nombre: 'Clásica' }, { id: 'y', nombre: 'Vacía' }];
  assert.deepEqual(resumen(porCarpetas(carpetas, canciones, 'recientes')), [['Clásica', 'b'], ['Sin carpeta', 'ca']]);
  const sinCarpeta = canciones.map((c) => ({ ...c, carpeta: null }));
  assert.deepEqual(resumen(porCarpetas([], sinCarpeta, 'nombre')), [[null, 'bca']]);
  assert.deepEqual(porCarpetas([], [], 'nombre'), []);
});

test('la mano que se ve en el vídeo manda sobre el reparto calculado', () => {
  const notas = [nota(40, 0), { ...nota(72, 0), mv: 'I' }];
  assert.deepEqual(asignarManos(notas).map((n) => n.m), ['I', 'I']);
});

test('la mano elegida en el editor manda sobre la del vídeo y la calculada', () => {
  const notas = [{ ...nota(40, 0), me: 'D' }, { ...nota(72, 0), mv: 'D', me: 'I' }];
  assert.deepEqual(asignarManos(notas).map((n) => n.m), ['D', 'I']);
});
