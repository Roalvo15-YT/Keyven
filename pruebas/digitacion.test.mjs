import assert from 'node:assert/strict';
import { test } from 'node:test';
import { digitar, posicion, poseEn, prepararGuia } from '../web/digitacion.js';

/** Notas sueltas una detrás de otra, o acordes si se pasa una lista. */
const tocar = (teclas, m = 'D', cada = 0.3) => teclas.flatMap((ps, i) => [ps].flat()
  .map((p) => ({ p, t: i * cada, d: cada * 0.9, v: 80, m })));
const dedos = (notas) => digitar(notas).map((n) => n.dedo);

const ESCALA = [60, 62, 64, 65, 67, 69, 71, 72];

test('cinco teclas seguidas se tocan con un dedo cada una', () => {
  assert.deepEqual(dedos(tocar([60, 62, 64, 65, 67])), [1, 2, 3, 4, 5]);
  assert.deepEqual(dedos(tocar([60, 62, 64, 65, 67], 'I')), [5, 4, 3, 2, 1]);
});

test('en una escala el pulgar pasa por debajo, como se enseña en el piano', () => {
  assert.deepEqual(dedos(tocar(ESCALA)), [1, 2, 3, 1, 2, 3, 4, 5]);
  assert.deepEqual(dedos(tocar([...ESCALA].reverse())), [5, 4, 3, 2, 1, 3, 2, 1]);
  assert.deepEqual(dedos(tocar(ESCALA, 'I')), [5, 4, 3, 2, 1, 3, 2, 1]);
});

test('los acordes abren la mano como toca, en cada lado', () => {
  assert.deepEqual(dedos(tocar([[60, 64, 67]])), [1, 3, 5]);
  assert.deepEqual(dedos(tocar([[48, 52, 55]], 'I')), [5, 3, 1]);
  assert.deepEqual(dedos(tocar([[60, 72]])), [1, 5]);
});

test('todas las notas salen con dedo aunque no quepan en una mano', () => {
  const salida = dedos(tocar([[60, 62, 64, 65, 67, 69, 71]]));
  assert.equal(salida.length, 7);
  assert.ok(salida.every((d) => d >= 1 && d <= 5));
  assert.deepEqual(salida, [...salida].sort());
});

test('la mano está sobre su tecla al sonar y va hacia la siguiente antes de tiempo', () => {
  const notas = digitar(tocar([60, 79], 'D', 2));
  const guia = prepararGuia(notas);
  assert.equal(guia.I.length, 0);
  assert.equal(poseEn(guia.I, 0), null);

  const [primera, segunda] = notas;
  const alSonar = poseEn(guia.D, 0.5)[primera.dedo - 1];
  assert.equal(alSonar.x, posicion(60));
  assert.equal(alSonar.nota, primera);

  const quieta = poseEn(guia.D, 1.9)[segunda.dedo - 1];
  assert.equal(quieta.nota, null);
  assert.ok(quieta.pronto, 'avisa del dedo que va a tocar');
  assert.ok(quieta.x > posicion(60) && quieta.x < posicion(79), 'ya va de camino');
  assert.equal(poseEn(guia.D, 2)[segunda.dedo - 1].x, posicion(79));
});

test('en un silencio la mano va enseguida a su sitio y espera allí', () => {
  const notas = digitar(tocar([60, 79], 'D', 3));
  notas[0].d = 0.2;
  const guia = prepararGuia(notas);
  const dedo = notas[1].dedo - 1;
  assert.equal(poseEn(guia.D, 1.5)[dedo].x, posicion(79));
  assert.equal(poseEn(guia.D, 1.5)[dedo].nota, null);
});

test('el dedo se levanta, golpea la tecla y vuelve; la mano se alza al desplazarse', () => {
  const notas = digitar(tocar([60, 79], 'D', 2));
  notas[0].d = 0.5;
  notas[1].d = 0.5;
  const guia = prepararGuia(notas);
  const altura = (t, n) => poseEn(guia.D, t)[n.dedo - 1].altura;
  const [primera, segunda] = notas;

  assert.equal(altura(0, primera), 1);
  assert.equal(altura(0.2, primera), -1);
  assert.ok(altura(0.55, primera) > -1 && altura(0.55, primera) < 0, 'está subiendo');
  assert.ok(altura(1.95, segunda) > 0, 'se prepara para tocar');
  assert.equal(poseEn(guia.D, 0.2).salto, 0);
  assert.ok(poseEn(guia.D, 0.7).salto > 0.5);
});

test('los dedos no se cruzan en ninguna postura', () => {
  const guia = prepararGuia(digitar([...tocar([[48, 55], 50, [52, 59]], 'I'), ...tocar([[72, 76, 79], 74, 71])]));
  for (let t = -1; t < 1.5; t += 0.05) {
    const derecha = poseEn(guia.D, t).map((d) => d.x);
    const izquierda = poseEn(guia.I, t).map((d) => d.x);
    for (let i = 1; i < 5; i++) {
      assert.ok(derecha[i] >= derecha[i - 1], `derecha en ${t.toFixed(2)}`);
      assert.ok(izquierda[i] <= izquierda[i - 1], `izquierda en ${t.toFixed(2)}`);
    }
  }
});

test('las negras quedan entre sus dos blancas', () => {
  assert.equal(posicion(61), (posicion(60) + posicion(62)) / 2);
  assert.equal(posicion(71) + 1, posicion(72));
});
