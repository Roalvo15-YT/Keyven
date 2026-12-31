// La partitura que se sigue en la práctica: un renglón que avanza solo y enciende lo que toca.
// El dibujo lo hace el programa (con las notas tal como se van a tocar); aquí solo se mueve.

const MARCA = 0.22; // dónde queda lo que suena, como parte del ancho a la derecha de la clave
const ESCALA_MAX = 0.7; // más grande no hace falta para leerla

const redondo = (s) => Math.round(s * 10000) / 10000;
const claveDe = (n) => `${redondo(n.t)}|${n.p}|${n.m}`;

/** De puntos {t, x} sueltos a una lista por instantes en la que nunca se retrocede. */
export function anclar(puntos) {
  const lista = [];
  for (const { t, x } of [...puntos].sort((a, b) => a.t - b.t)) {
    const ultima = lista[lista.length - 1];
    if (ultima && t - ultima.t <= 0.05) ultima.x = Math.min(ultima.x, x); // un acorde
    else lista.push({ t, x });
  }
  let tope = -Infinity;
  for (const ancla of lista) ancla.x = tope = Math.max(tope, ancla.x);
  return lista;
}

/** Por dónde va la canción en el renglón en el instante t. */
export function posicionEn(anclas, t) {
  if (!anclas.length) return 0;
  const primera = anclas[0];
  const ultima = anclas[anclas.length - 1];
  if (t >= ultima.t) return ultima.x;
  if (t < primera.t) {
    // Antes de empezar se acerca a la primera nota a la velocidad media.
    const media = (ultima.x - primera.x) / (ultima.t - primera.t || 1);
    return Math.max(0, primera.x - (primera.t - t) * media);
  }
  let a = 0;
  let b = anclas.length - 1;
  while (b - a > 1) {
    const medio = (a + b) >> 1;
    if (anclas[medio].t <= t) a = medio;
    else b = medio;
  }
  const parte = (t - anclas[a].t) / (anclas[b].t - anclas[a].t || 1);
  return anclas[a].x + parte * (anclas[b].x - anclas[a].x);
}

/** Una copia del dibujo con solo el principio: llaves, pentagramas, claves y armadura. */
function cabecera(svg) {
  const copia = svg.cloneNode(true);
  const [primero, ...resto] = copia.querySelectorAll('g.measure');
  resto.forEach((compas) => compas.remove());
  for (const hijo of [...primero.children]) if (!hijo.matches('g.staff')) hijo.remove();
  for (const pauta of primero.children) {
    for (const hijo of [...pauta.children]) if (!hijo.matches('path, g.clef, g.keySig')) hijo.remove();
  }
  return copia;
}

/** Un óvalo suave detrás de la cabeza de la nota; solo se ve cuando está encendida. */
function ponerHalo(figura) {
  if (figura.querySelector(':scope > .halo')) return;
  const { x, y, width, height } = (figura.querySelector('.notehead') ?? figura).getBBox();
  const halo = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
  const medidas = { class: 'halo', cx: x + width / 2, cy: y + height / 2, rx: width, ry: height * 1.25 };
  for (const [clave, valor] of Object.entries(medidas)) halo.setAttribute(clave, valor);
  figura.prepend(halo);
}

/**
 * caja: el hueco de la práctica, con .tira, .cabeza, .cursor y .estado.
 * pedir(id, notas): pide al programa {svg, ids} para esas notas [tecla, inicio, duración, mano].
 */
export function crearSeguimiento(caja, { pedir }) {
  const [tira, cabeza, cursor, estado] = ['.tira', '.cabeza', '.cursor', '.estado'].map((c) => caja.querySelector(c));
  let clave = ''; // qué hay pedido
  let ultimo = null; // {id, notas} de ese pedido
  let pendiente = null; // lo que falta por pedir: se pide al enseñarlo
  let turno = 0; // para descartar respuestas que llegan tarde
  let mano = 'ambas';
  let hoja = null; // el dibujo puesto
  let medida = '';
  let encendidas = new Set();

  function vaciar() {
    hoja = null;
    medida = '';
    encendidas = new Set();
    tira.replaceChildren();
    cabeza.replaceChildren();
    cabeza.style.width = '0';
    cursor.hidden = true;
    estado.textContent = '';
  }

  function montar({ svg: texto, ids }, notas) {
    const raiz = new DOMParser().parseFromString(texto, 'image/svg+xml').documentElement;
    if (raiz.localName !== 'svg') throw new Error('No he podido leer la partitura.');
    raiz.querySelectorAll('script, foreignObject').forEach((e) => e.remove());
    const svg = document.importNode(raiz, true);
    const [, , ancho, alto] = svg.getAttribute('viewBox').split(' ').map(Number);
    tira.replaceChildren(svg);
    hoja = { svg, ancho, alto, ids, notas, anclas: null };
  }

  async function traer() {
    const { id, notas } = pendiente;
    pendiente = null;
    const mio = ++turno;
    vaciar();
    estado.textContent = 'Dibujando la partitura…';
    try {
      const datos = await pedir(id, notas);
      if (mio !== turno) return;
      estado.textContent = '';
      montar(datos, notas);
    } catch (e) {
      if (mio !== turno) return;
      clave = '';
      // Con el programa de antes en marcha, la dirección nueva todavía no existe.
      estado.textContent = e.message === 'No encontrado'
        ? 'Sal de Keyven y vuelve a abrirlo para ver la partitura.'
        : e.message;
    }
  }

  function atenuar() {
    for (const [nota, figuras] of hoja.dibujos) {
      const ajena = mano !== 'ambas' && !nota.endsWith(mano);
      figuras.forEach((f) => f.classList.toggle('ajena', ajena));
    }
  }

  /** Busca en el dibujo cada nota y dónde está. Solo se puede con él a la vista. */
  function medir() {
    const marco = hoja.svg.getBoundingClientRect();
    const escala = marco.width / hoja.ancho;
    if (!escala) return false;
    const borde = (e) => {
      const r = e.getBoundingClientRect();
      return { izq: (r.left - marco.left) / escala, der: (r.right - marco.left) / escala };
    };

    const porNombre = new Map(); // nombre -> su figura y las que van ligadas a ella
    for (const figura of hoja.svg.querySelectorAll('g.note')) {
      const nombre = figura.id.split('-')[0];
      if (!porNombre.has(nombre)) porNombre.set(nombre, []);
      porNombre.get(nombre).push(figura);
    }
    hoja.dibujos = new Map();
    const puntos = [];
    hoja.ids.forEach((nombre, i) => {
      const figuras = porNombre.get(nombre);
      if (!figuras) return;
      const [p, t, , m] = hoja.notas[i];
      hoja.dibujos.set(claveDe({ p, t, m }), figuras);
      const { izq, der } = borde(figuras[0].querySelector('.notehead') ?? figuras[0]);
      puntos.push({ t, x: (izq + der) / 2 });
    });
    hoja.anclas = anclar(puntos);

    const signos = hoja.svg.querySelector('g.measure').querySelectorAll('g.clef, g.keySig');
    hoja.cabecera = Math.max(0, ...[...signos].map((s) => borde(s).der)) + 8 / escala;
    cabeza.replaceChildren(cabecera(hoja.svg));
    atenuar();
    return true;
  }

  function encender(tocan, lejos) {
    const nuevas = new Set();
    for (const n of tocan) {
      for (const figura of hoja.dibujos.get(claveDe(n)) ?? []) {
        ponerHalo(figura);
        figura.classList.add('toca');
        figura.classList.toggle('mano-izq', n.m === 'I');
        figura.classList.toggle('proxima', lejos);
        nuevas.add(figura);
      }
    }
    for (const figura of encendidas) {
      if (!nuevas.has(figura)) figura.classList.remove('toca', 'mano-izq', 'proxima');
    }
    encendidas = nuevas;
  }

  return {
    /** Las notas de la canción entera tal como se van a tocar, y con qué mano se practica. */
    poner(id, notas, suMano) {
      mano = suMano;
      if (!id || !notas.length) {
        clave = '';
        ultimo = pendiente = null;
        turno++;
        vaciar();
        return;
      }
      const enviadas = notas.map((n) => [n.p, redondo(n.t), redondo(n.d), n.m]);
      const nueva = `${id}|${JSON.stringify(enviadas)}`;
      if (nueva !== clave) {
        clave = nueva;
        ultimo = pendiente = { id, notas: enviadas };
      } else if (hoja?.anclas) atenuar();
    },

    /** La próxima vez se vuelve a pedir: han podido cambiar el compás o el tempo. */
    olvidar() {
      pendiente = ultimo;
    },

    mostrar(si) {
      caja.hidden = !si;
    },

    /** Cada cuadro: hasta dónde llega el hueco, por dónde va la canción y qué se enciende. */
    dibujar(t, alto, tocan, lejos) {
      if (pendiente) traer();
      caja.style.height = `${alto}px`;
      if (!hoja) return;
      const ancho = caja.clientWidth;
      const escala = Math.min(ESCALA_MAX, (alto * 0.96) / hoja.alto);
      if (escala <= 0) return;

      const nueva = `${ancho}|${alto}`;
      if (nueva !== medida) {
        medida = nueva;
        const arriba = `${Math.max(0, (alto - hoja.alto * escala) / 2)}px`;
        for (const svg of [hoja.svg, cabeza.firstElementChild]) {
          svg?.setAttribute('width', hoja.ancho * escala);
          svg?.setAttribute('height', hoja.alto * escala);
        }
        tira.style.top = cabeza.style.top = cursor.style.top = arriba;
        cursor.style.height = `${hoja.alto * escala}px`;
      }
      if (!hoja.anclas) {
        if (!medir()) return;
        medida = ''; // la cabecera acaba de crearse: hay que darle tamaño
        return;
      }

      const borde = hoja.cabecera * escala;
      const marca = borde + (ancho - borde) * MARCA;
      const x = posicionEn(hoja.anclas, t) * escala;
      const corrido = Math.max(0, x - marca);
      cabeza.style.width = `${borde}px`;
      tira.style.transform = `translate3d(${-corrido}px, 0, 0)`;
      cursor.style.transform = `translate3d(${Math.max(x - corrido, borde)}px, 0, 0)`;
      cursor.hidden = false;
      encender(tocan, lejos);
    },
  };
}
