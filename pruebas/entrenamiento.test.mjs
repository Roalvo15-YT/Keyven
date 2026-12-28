import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PASOS, cortarFragmentos, crearPlan, escribirProgreso, evaluar, leerProgreso, siguienteVelocidad,
  tituloSeccion, trasladarProgreso,
} from '../web/entrenamiento.js';

const nota = (p, t, d = 0.4, m = 'D') => ({ p, t, d, v: 80, m });

/** `frases` frases de ocho notas (una cada 0,5 s) separadas por un silencio. */
const cancion = (frases, m) => Array.from({ length: frases }, (_, f) => (
  Array.from({ length: 8 }, (_, i) => nota(60 + i, f * 6 + i * 0.5, 0.4, m))
)).flat();

const dentro = (notas, { desde, hasta }) => notas.filter((n) => n.t >= desde && n.t < hasta);

test('los fragmentos cortan por los silencios y no pierden ninguna nota', () => {
  const notas = cancion(6);
  const fragmentos = cortarFragmentos(notas);
  assert.ok(fragmentos.length >= 3);
  for (const f of fragmentos) assert.equal(f.desde % 6, 0, 'empieza al principio de una frase');
  assert.equal(fragmentos.reduce((a, f) => a + dentro(notas, f).length, 0), notas.length);
});

test('una canción densa y sin pausas se parte en trozos de unos segundos, no en migajas', () => {
  const notas = Array.from({ length: 400 }, (_, i) => nota(60 + (i % 12), i * 0.15, 0.15));
  const trozos = cortarFragmentos(notas).map((f) => dentro(notas, f));
  const tamanos = trozos.map((t) => t.length);
  const duraciones = trozos.map((t) => t.at(-1).t - t[0].t);
  assert.ok(tamanos.every((n) => n >= 6 && n <= 54), `tamaños: ${tamanos}`);
  assert.ok(duraciones.slice(0, -1).every((s) => s >= 5.9 && s <= 12), `duraciones: ${duraciones}`);
  assert.ok(duraciones.at(-1) >= 2.8, `cola diminuta: ${duraciones.at(-1)} s`); // hasta la última nota
});

test('las notas muy separadas no dan fragmentos vacíos ni un bucle sin fin', () => {
  const notas = Array.from({ length: 20 }, (_, i) => nota(60, i * 30, 1));
  const fragmentos = cortarFragmentos(notas);
  assert.ok(fragmentos.every((f) => dentro(notas, f).length > 0));
  assert.equal(fragmentos.reduce((a, f) => a + dentro(notas, f).length, 0), 20);
});

test('una canción corta es un solo fragmento y sin notas no hay ninguno', () => {
  assert.equal(cortarFragmentos(cancion(1)).length, 1);
  assert.deepEqual(cortarFragmentos([]), []);
});

test('el plan enseña cada mano, las junta, une fragmentos y acaba con la canción entera', () => {
  const notas = cancion(6).map((n, i) => ({ ...n, m: i % 2 ? 'D' : 'I' }));
  const fragmentos = cortarFragmentos(notas);
  const plan = crearPlan(fragmentos, notas);
  const claves = (s) => s.pasos.map((i) => plan.pasos[i].clave);

  assert.deepEqual(claves(plan.secciones[0]), ['escuchar', 'derecha', 'izquierda', 'juntas', 'lento', 'ritmo']);
  assert.equal(plan.secciones[2].tipo, 'union');
  assert.deepEqual(claves(plan.secciones[2]), ['juntas', 'lento', 'ritmo']);
  assert.equal(plan.secciones.at(-1).tipo, 'completa');
  assert.equal(plan.secciones.at(-1).primero, 0);
  assert.equal(plan.secciones.at(-1).ultimo, fragmentos.length - 1);
  assert.ok(plan.pasos.every((p) => PASOS[p.clave]));
  assert.equal(tituloSeccion(plan, plan.secciones[2]), 'Unir los fragmentos 1 y 2');
});

test('con una sola mano no se pide la otra', () => {
  const notas = cancion(6, 'I');
  const plan = crearPlan(cortarFragmentos(notas), notas);
  const claves = new Set(plan.pasos.map((p) => p.clave));
  assert.deepEqual([...claves].sort(), ['escuchar', 'izquierda', 'lento', 'ritmo']);
});

test('el fin de un fragmento no se alarga por una nota eterna', () => {
  const notas = [...cancion(1), nota(40, 3.5, 60)];
  const [seccion] = crearPlan(cortarFragmentos(notas, { maxSeg: 90 }), notas).secciones;
  assert.ok(seccion.fin <= 3.5 + 4);
});

test('aprobar pide un 90 % esperando y un 80 % a ritmo, y perdona un fallo suelto', () => {
  assert.equal(evaluar('esperar', { aciertos: 18, fallos: 2 }).aprobado, true);
  assert.equal(evaluar('esperar', { aciertos: 8, fallos: 2 }).aprobado, false);
  assert.equal(evaluar('tocar', { aciertos: 8, fallos: 2 }).aprobado, true);
  assert.equal(evaluar('esperar', { aciertos: 6, fallos: 1 }).aprobado, true);
  assert.equal(evaluar('tocar', { aciertos: 0, fallos: 1 }).aprobado, false);
  assert.equal(evaluar('tocar', { aciertos: 0, fallos: 0 }).aprobado, true, 'no había nada que tocar');
  assert.equal(evaluar('tocar', { aciertos: 7, fallos: 3 }).precision, 70);
});

test('la velocidad baja al atascarse y vuelve a subir hasta la de la meta', () => {
  assert.equal(siguienteVelocidad(100, 100, false, 1), 100);
  assert.equal(siguienteVelocidad(100, 100, false, 2), 90);
  assert.equal(siguienteVelocidad(40, 100, false, 9), 40);
  assert.equal(siguienteVelocidad(70, 100, true, 0), 90);
  assert.equal(siguienteVelocidad(50, 60, true, 0), 60);
});

test('el progreso va y vuelve, y se descarta si ya no encaja con la canción', () => {
  const hechos = [true, false, true];
  assert.equal(escribirProgreso(hechos), '101');
  assert.deepEqual(leerProgreso('101', 3), hechos);
  assert.deepEqual(leerProgreso('101', 4), [false, false, false, false]);
  assert.deepEqual(leerProgreso(undefined, 2), [false, false]);
});

test('cambiar notas de mano no borra los pasos que siguen existiendo', () => {
  const notas = cancion(6, 'D');
  const fragmentos = cortarFragmentos(notas);
  const antes = crearPlan(fragmentos, notas);
  // En el primer trozo una nota pasa a la izquierda: ahora hay que juntar las dos manos.
  const ahora = crearPlan(fragmentos, notas.map((n, i) => (i === 1 ? { ...n, m: 'I' } : n)));
  const hechos = antes.pasos.map((p) => (p.seccion === 0 || p.seccion === 1 ? '1' : '0')).join('');

  const nuevo = trasladarProgreso(antes, ahora, hechos);

  assert.equal(nuevo.length, ahora.pasos.length);
  const marcados = (seccion) => ahora.secciones[seccion].pasos
    .filter((i) => nuevo[i] === '1').map((i) => ahora.pasos[i].clave);
  assert.deepEqual(marcados(0), ['escuchar', 'derecha', 'lento', 'ritmo']);  // izquierda y juntas, por hacer
  assert.deepEqual(marcados(1), ['escuchar', 'derecha', 'lento', 'ritmo']);
  assert.equal(trasladarProgreso(antes, ahora, '101'), null);
});
