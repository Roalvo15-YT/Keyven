// Menú de inicio: portada, carrusel de canciones, demostración y modos de práctica.
// Todo el arte se dibuja aquí a partir de las notas; no hay imágenes externas.
import { ajustes, PORTADAS, TEMAS, zoom } from './config.js';
import { esNegra, nombreNota, primeraDesde } from './logica.js';
import { api, crear, icono } from './ui.js';

const $ = (id) => document.getElementById(id);
const SIN_MOVIMIENTO = matchMedia('(prefers-reduced-motion: reduce)').matches;
const GRAVE = 36;
const AGUDA = 84;
const MANO = (p) => (p < 60 ? ajustes.colorIzq : ajustes.colorDer);
const quieto = () => SIN_MOVIMIENTO || !ajustes.animaciones;

// Lo que se ve si la biblioteca aún está vacía: acordes partidos.
const EJEMPLO = [48, 55, 60, 64, 67, 72, 67, 64, 45, 52, 57, 60, 64, 69, 64, 60]
  .map((p, i) => ({ p, t: i * 0.42, d: 0.36 }));

/** Las teclas blancas van seguidas; las negras, a caballo entre dos. */
function teclado() {
  const mapa = new Map();
  let i = 0;
  for (let p = GRAVE; p <= AGUDA; p++) {
    if (esNegra(p)) mapa.set(p, { x: i - 0.3, w: 0.6, negra: true });
    else mapa.set(p, { x: i++, w: 1, negra: false });
  }
  return { mapa, blancas: i };
}
const TECLADO = teclado();

const plegar = (p) => {
  while (p < GRAVE) p += 12;
  while (p > AGUDA) p -= 12;
  return p;
};

/** Trozo de canción que se repite en las animaciones. */
function bucle(notas) {
  const fuente = notas.length ? notas : EJEMPLO;
  const inicio = fuente[0].t - 1;
  const trozo = fuente
    .filter((n) => n.t - inicio < 40)
    .map((n) => ({ p: plegar(n.p), t: n.t - inicio, d: n.d }));
  return { notas: trozo, duracion: Math.max(...trozo.map((n) => n.t + Math.min(n.d, 2))) + 1 };
}

/** Ajusta el lienzo a su tamaño en pantalla y devuelve el contexto, o null si no se ve. */
function preparar(lienzo) {
  const r = lienzo.getBoundingClientRect();
  if (!r.width || r.bottom < 0 || r.top > innerHeight) return null;
  const escala = (window.devicePixelRatio || 1) * zoom();
  // Se dibuja en medidas de la interfaz, así el contenido crece con ella.
  const w = r.width / zoom();
  const h = r.height / zoom();
  const ancho = Math.round(w * escala);
  const alto = Math.round(h * escala);
  if (lienzo.width !== ancho || lienzo.height !== alto) {
    lienzo.width = ancho;
    lienzo.height = alto;
  }
  const g = lienzo.getContext('2d');
  g.setTransform(escala, 0, 0, escala, 0, 0);
  return { g, w, h };
}

function poligono(g, puntos, color) {
  g.fillStyle = color;
  g.beginPath();
  puntos.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
}

/** Portada: un teclado en perspectiva por el que llegan las notas desde el horizonte. */
function dibujarPortada({ g, w, h }, musica, t) {
  const estrecha = w < 820;
  const fuga = w * (estrecha ? 0.5 : 0.69);
  const horizonte = h * 0.42;
  const cerca = h * 0.83; // donde las notas tocan las teclas
  const medio = Math.min(w * (estrecha ? 0.55 : 0.36), 620); // media anchura del teclado
  const y = (z) => horizonte + (cerca - horizonte) / z;
  const x = (u, z) => fuga + u / z;
  const ancho = (2 * medio) / TECLADO.blancas;
  const u = (k) => -medio + k * ancho;
  const paleta = PORTADAS[ajustes.portada];

  const cielo = g.createLinearGradient(0, 0, 0, horizonte);
  paleta.cielo.forEach((color, i) => cielo.addColorStop([0, 0.55, 1][i], color));
  g.fillStyle = cielo;
  g.fillRect(0, 0, w, horizonte);

  const radio = Math.min(h * 0.27, w * 0.2);
  const sol = g.createLinearGradient(0, horizonte - radio, 0, horizonte);
  paleta.sol.forEach((color, i) => sol.addColorStop(i, color));
  g.fillStyle = sol;
  g.beginPath();
  g.arc(fuga, horizonte, radio, Math.PI, 0);
  g.fill();

  const suelo = g.createLinearGradient(0, horizonte, 0, h);
  paleta.suelo.forEach((color, i) => suelo.addColorStop([0, 0.35, 1][i], color));
  g.fillStyle = suelo;
  g.fillRect(0, horizonte, w, h - horizonte);

  // Carriles: uno por cada Do.
  g.strokeStyle = paleta.carril;
  g.lineWidth = 1;
  for (let k = 0; k <= TECLADO.blancas; k += 7) {
    g.beginPath();
    g.moveTo(x(u(k), 1), y(1));
    g.lineTo(x(u(k), 40), y(40));
    g.stroke();
  }

  const PASO = 1.7; // profundidad que recorre una nota por segundo
  const LEJOS = 14;
  const encendidas = new Map();
  const visibles = [];
  for (const n of musica.notas) {
    const z0 = 1 + (n.t - t) * PASO;
    const z1 = 1 + (n.t + Math.min(n.d, 1.5) - t) * PASO;
    if (z1 <= 1 || z0 >= LEJOS) continue;
    if (z0 <= 1) encendidas.set(n.p, MANO(n.p));
    visibles.push({ n, z0: Math.max(z0, 1), z1: Math.min(z1, LEJOS) });
  }
  visibles.sort((a, b) => b.z0 - a.z0); // las lejanas, detrás
  for (const { n, z0, z1 } of visibles) {
    const k = TECLADO.mapa.get(n.p);
    const a = u(k.x) + ancho * 0.08;
    const b = u(k.x + k.w) - ancho * 0.08;
    g.globalAlpha = Math.max(0.15, 1 - z0 / LEJOS);
    g.shadowColor = MANO(n.p);
    g.shadowBlur = 18 / z0;
    poligono(g, [[x(a, z0), y(z0)], [x(b, z0), y(z0)], [x(b, z1), y(z1)], [x(a, z1), y(z1)]], MANO(n.p));
  }
  g.globalAlpha = 1;
  g.shadowBlur = 0;

  for (const negras of [false, true]) {
    for (const [p, k] of TECLADO.mapa) {
      if (k.negra !== negras) continue;
      const hueco = negras ? 0 : 0.7;
      const a = u(k.x) + hueco;
      const b = u(k.x + k.w) - hueco;
      const frente = negras ? 0.89 : 0.78;
      const color = encendidas.get(p) ?? (negras ? '#140c20' : '#f3e9ee');
      poligono(g, [[x(a, 1), y(1)], [x(b, 1), y(1)], [x(b, frente), y(frente)], [x(a, frente), y(frente)]], color);
    }
  }
}

/** La pantalla de práctica en pequeño. */
function dibujarDemo({ g, w, h }, musica, t) {
  const altoTeclas = h * 0.22;
  const linea = h - altoTeclas;
  const ancho = w / TECLADO.blancas;
  const porSegundo = linea / ajustes.segundosVista;
  const tema = TEMAS[ajustes.tema];
  const encendidas = new Map();

  g.fillStyle = ajustes.tema === 'claro' ? '#f4f5f8' : tema.base;
  g.fillRect(0, 0, w, h);
  g.fillStyle = tema.guia;
  for (let k = 0; k <= TECLADO.blancas; k += 7) g.fillRect(k * ancho, 0, 1, linea);

  for (let i = primeraDesde(musica.notas, t - 4); i < musica.notas.length; i++) {
    const n = musica.notas[i];
    if (n.t > t + ajustes.segundosVista) break;
    if (n.t + n.d < t) continue;
    if (n.t <= t) encendidas.set(n.p, MANO(n.p));
    const k = TECLADO.mapa.get(n.p);
    const abajo = linea - (n.t - t) * porSegundo;
    const alto = Math.max(n.d * porSegundo - 2, 6);
    const arriba = Math.max(abajo - alto, 0);
    const fin = Math.min(abajo, linea);
    if (fin <= arriba) continue;
    g.fillStyle = MANO(n.p);
    g.beginPath();
    g.roundRect(k.x * ancho + 1, arriba, k.w * ancho - 2, fin - arriba, ajustes.formaNotas === 'redondas' ? 3 : 0);
    g.fill();
    if (ajustes.nombresNotas && !k.negra && ancho > 14 && fin - arriba > 16) {
      g.fillStyle = '#08121c';
      g.font = '600 9px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.fillText(nombreNota(n.p, ajustes.cifrado, false), (k.x + 0.5) * ancho, fin - 4);
    }
  }

  g.fillStyle = tema.base;
  g.fillRect(0, linea, w, altoTeclas);
  for (const negras of [false, true]) {
    for (const [p, k] of TECLADO.mapa) {
      if (k.negra !== negras) continue;
      g.fillStyle = encendidas.get(p) ?? (negras ? tema.negra : tema.blanca);
      g.fillRect(k.x * ancho + 0.5, linea, k.w * ancho - 1, negras ? altoTeclas * 0.62 : altoTeclas);
    }
  }
}

/** Muestra fija de cómo quedará la práctica con los ajustes actuales. */
export function dibujarPrevia(lienzo) {
  const r = preparar(lienzo);
  if (r) dibujarDemo(r, bucle([]), 2.6);
}

/** Carátula de una canción: sus propias notas sobre un degradado. */
function dibujarCubierta(lienzo, id, notas) {
  const r = preparar(lienzo);
  if (!r) return false;
  const { g, w, h } = r;
  // Los tonos de la paleta elegida, para que todas peguen con la portada.
  const { tonos } = PORTADAS[ajustes.portada];
  const tono = tonos[[...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7) % tonos.length];
  const fondo = g.createLinearGradient(0, 0, w, h);
  fondo.addColorStop(0, `hsl(${tono} 52% 40%)`);
  fondo.addColorStop(1, `hsl(${(tono + 320) % 360} 55% 17%)`);
  g.fillStyle = fondo;
  g.fillRect(0, 0, w, h);
  if (!notas.length) return true;

  const desde = notas[Math.floor(notas.length * 0.3)].t;
  const trozo = notas.filter((n) => n.t >= desde && n.t < desde + 7);
  const graves = Math.min(...trozo.map((n) => n.p)) - 2;
  const agudas = Math.max(...trozo.map((n) => n.p)) + 2;
  const alto = (h - 24) / (agudas - graves);
  for (const n of trozo) {
    g.fillStyle = `hsl(${tono} 90% 88% / ${n.p < 60 ? 0.5 : 0.92})`;
    g.beginPath();
    g.roundRect(12 + ((n.t - desde) / 7) * (w - 24), 12 + (agudas - n.p) * alto,
      Math.max((Math.min(n.d, 2) / 7) * (w - 24) - 2, 4), Math.max(Math.min(alto, 9), 3), 3);
    g.fill();
  }
  return true;
}

/**
 * alAbrir(id), alAnadir(), alVerBiblioteca(), alPracticar(id, modo).
 * ultima(): id de la última canción practicada.
 */
export function crearInicio({ alAbrir, alAnadir, alVerBiblioteca, alPracticar, ultima }) {
  let destacada = null;
  let musica = bucle([]);
  let activo = false;
  let cuadroPedido = 0;
  let desde = performance.now();
  const notasDe = new Map();

  const notas = (id) => {
    if (!notasDe.has(id)) {
      notasDe.set(id, api(`/api/canciones/${id}`).then((c) => c.notas).catch(() => {
        notasDe.delete(id);
        return [];
      }));
    }
    return notasDe.get(id);
  };

  // Las carátulas se piden y dibujan cuando la tarjeta se acerca a la vista.
  const observador = new IntersectionObserver((entradas) => {
    for (const { target, isIntersecting } of entradas) {
      if (!isIntersecting) continue;
      observador.unobserve(target);
      notas(target.dataset.id).then((n) => dibujarCubierta(target, target.dataset.id, n));
    }
  }, { rootMargin: '200px' });

  function animar(ahora) {
    if (!activo) return;
    const t = quieto() ? 2.5 : ((ahora - desde) / 1000) % musica.duracion;
    const portada = preparar($('arte'));
    if (portada) dibujarPortada(portada, musica, t);
    const demo = preparar($('demo'));
    if (demo) dibujarDemo(demo, musica, t);
    cuadroPedido = requestAnimationFrame(animar);
  }

  function tarjeta(cancion) {
    const lienzo = crear('canvas', { 'data-id': cancion.id });
    const b = crear('button', { type: 'button', class: 'caratula', title: cancion.titulo },
      lienzo, crear('span', {}, cancion.titulo));
    b.addEventListener('click', () => alAbrir(cancion.id));
    observador.observe(lienzo);
    return b;
  }

  function puntos() {
    const carrusel = $('carrusel');
    const paginas = Math.ceil((carrusel.scrollWidth - 2) / Math.max(carrusel.clientWidth, 1));
    const actual = carrusel.scrollLeft + carrusel.clientWidth >= carrusel.scrollWidth - 2
      ? paginas - 1 : Math.round(carrusel.scrollLeft / carrusel.clientWidth);
    $('puntos').replaceChildren(...Array.from({ length: paginas > 1 ? paginas : 0 },
      (_, i) => crear('i', i === actual ? { class: 'activo' } : {})));
    $('anterior').hidden = carrusel.scrollLeft < 4;
    $('siguiente').hidden = carrusel.scrollLeft + carrusel.clientWidth >= carrusel.scrollWidth - 4;
  }

  async function cargar() {
    const { canciones } = await api('/api/biblioteca');
    const reciente = canciones.find((c) => c.id === ultima());
    destacada = reciente ?? canciones[0] ?? null;

    $('cifras').textContent = canciones.length
      ? `${canciones.length} ${canciones.length === 1 ? 'canción' : 'canciones'} en tu biblioteca`
      : 'Tu biblioteca está vacía';
    $('continuarTexto').textContent = !destacada ? 'Añadir tu primera canción'
      : reciente ? 'Continuar practicando' : 'Empezar a practicar';
    $('destacada').textContent = destacada ? destacada.titulo : '';
    $('demoTitulo').textContent = destacada ? destacada.titulo : 'Ejemplo';

    $('franja').hidden = !canciones.length;
    observador.disconnect();
    $('carrusel').replaceChildren(...canciones.slice(0, 24).map(tarjeta));
    puntos();

    musica = bucle(destacada ? await notas(destacada.id) : []);
    desde = performance.now();
  }

  const practicar = (modo) => (destacada ? alPracticar(destacada.id, modo) : alAnadir());

  $('continuar').addEventListener('click', () => practicar());
  $('demoAbrir').addEventListener('click', () => practicar());
  $('demoPracticar').addEventListener('click', () => practicar());
  $('inicioAnadir').addEventListener('click', alAnadir);
  $('pasoAnadir').addEventListener('click', alAnadir);
  $('verBiblioteca').addEventListener('click', alVerBiblioteca);
  $('todas').addEventListener('click', alVerBiblioteca);
  for (const b of document.querySelectorAll('[data-modo]')) {
    b.addEventListener('click', () => practicar(b.dataset.modo));
  }

  const mover = (sentido) => $('carrusel').scrollBy({
    left: sentido * $('carrusel').clientWidth * 0.9, behavior: quieto() ? 'auto' : 'smooth',
  });
  $('anterior').append(icono('arrow-left'));
  $('siguiente').append(icono('arrow-left', 'vuelta'));
  $('anterior').addEventListener('click', () => mover(-1));
  $('siguiente').addEventListener('click', () => mover(1));
  $('carrusel').addEventListener('scroll', puntos, { passive: true });
  window.addEventListener('resize', () => activo && puntos());

  return {
    mostrar() {
      activo = true;
      $('vistaInicio').scrollTop = 0;
      cargar().catch(() => { $('cifras').textContent = 'No se ha podido leer la biblioteca'; });
      cancelAnimationFrame(cuadroPedido);
      cuadroPedido = requestAnimationFrame(animar);
    },
    ocultar() {
      activo = false;
      cancelAnimationFrame(cuadroPedido);
    },
  };
}
