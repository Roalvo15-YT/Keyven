// Las manos guía: la silueta translúcida de dos manos sobre el teclado, que enseña dónde va
// cada dedo. Solo la forma, de un único trazo: el dedo que toca se distingue porque su punta
// se llena de color. Cómo se colocan los huesos lo decide anatomia.js; aquí solo se dibuja.
import { esqueleto } from './anatomia.js';

const GORDURA = [1, 1.02, 0.98, 0.86]; // del índice al meñique
const PASOS = 4; // trozos en los que se suaviza cada falange
const MEMBRANA = 2; // hasta dónde sube la piel entre un dedo y otro, contado desde el nudillo
const BORDE = 0.9;
const RELLENO = 0.42;

const entre = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
const acotar = (v, min, max) => Math.min(Math.max(v, min), max);
const punto = (x, y) => ({ x, y });
const distancia = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

function hacia(a, b) {
  const largo = distancia(a, b) || 1;
  return { x: (b.x - a.x) / largo, y: (b.y - a.y) / largo };
}

/** Un dedo: su eje suavizado, de la raíz a la punta, con el medio grosor `h` en cada punto. */
function dedoDe(puntos, gruesos) {
  const ejes = [];
  for (let i = 0; i < puntos.length - 1; i++) {
    const [a, b, c, d] = [puntos[Math.max(i - 1, 0)], puntos[i], puntos[i + 1], puntos[Math.min(i + 2, puntos.length - 1)]];
    for (let k = 0; k < PASOS; k++) {
      const t = k / PASOS;
      const curva = (e) => 0.5 * (2 * b[e] + (c[e] - a[e]) * t
        + (2 * a[e] - 5 * b[e] + 4 * c[e] - d[e]) * t * t + (3 * b[e] - a[e] - 3 * c[e] + d[e]) * t ** 3);
      ejes.push({ x: curva('x'), y: curva('y'), h: gruesos[i] + (gruesos[i + 1] - gruesos[i]) * t });
    }
  }
  ejes.push({ ...puntos.at(-1), h: gruesos.at(-1) });
  const d = hacia(ejes.at(-2), ejes.at(-1));
  return { ejes, giro: Math.atan2(d.y, d.x) };
}

/** Un canto del dedo, de la raíz a la punta: `lado` 1 o -1. */
function canto({ ejes }, lado) {
  return ejes.map((p, i) => {
    const d = hacia(ejes[Math.max(i - 1, 0)], ejes[Math.min(i + 1, ejes.length - 1)]);
    return punto(p.x - d.y * p.h * lado, p.y + d.x * p.h * lado);
  });
}

/** La yema redonda, desde el canto del lado del pulgar al del meñique. */
function yema(camino, { ejes, giro }, s) {
  const p = ejes.at(-1);
  camino.arc(p.x, p.y, p.h, giro - (s * Math.PI) / 2, giro + (s * Math.PI) / 2, s < 0);
}

const lineas = (camino, puntos) => puntos.forEach((p) => camino.lineTo(p.x, p.y));

/** Sigue una curva suave que se deja guiar por los puntos y acaba en el último. */
function curva(camino, puntos) {
  for (let i = 0; i < puntos.length - 2; i++) {
    const m = entre(puntos[i], puntos[i + 1], 0.5);
    camino.quadraticCurveTo(puntos[i].x, puntos[i].y, m.x, m.y);
  }
  const [control, fin] = puntos.slice(-2);
  camino.quadraticCurveTo(control.x, control.y, fin.x, fin.y);
}

/** Dónde se cruzan dos líneas quebradas; si lo hacen varias veces, lo más cerca del final de `b`. */
function cruce(a, b) {
  for (let j = b.length - 2; j >= 0; j--) {
    for (let i = 0; i < a.length - 1; i++) {
      const r = punto(a[i + 1].x - a[i].x, a[i + 1].y - a[i].y);
      const q = punto(b[j + 1].x - b[j].x, b[j + 1].y - b[j].y);
      const det = r.x * q.y - r.y * q.x;
      if (!det) continue;
      const dx = b[j].x - a[i].x;
      const dy = b[j].y - a[i].y;
      const t = (dx * q.y - dy * q.x) / det;
      const v = (dx * r.y - dy * r.x) / det;
      if (t >= 0 && t <= 1 && v >= 0 && v <= 1) return { i, j, p: entre(a[i], a[i + 1], t) };
    }
  }
  return null;
}

/** Avanza `largo` desde `p` por los puntos: devuelve donde llega y los que quedan por delante. */
function avanzar(p, puntos, largo) {
  let desde = p;
  for (let k = 0; k < puntos.length; k++) {
    const trozo = distancia(desde, puntos[k]);
    if (trozo >= largo) return { q: entre(desde, puntos[k], largo / (trozo || 1)), resto: puntos.slice(k) };
    largo -= trozo;
    desde = puntos[k];
  }
  return { q: desde, resto: [] };
}

/**
 * Pasa de un dedo al siguiente: baja por `a` (de su punta a su raíz) y sube por `b` (de la
 * raíz a la punta) redondeando el hueco, se toquen o no.
 */
function hueco(camino, a, b, s, redondo, hondo) {
  const x = cruce(a, b);
  if (x) {
    const atras = avanzar(x.p, a.slice(0, x.i + 1).reverse(), redondo);
    const delante = avanzar(x.p, b.slice(x.j + 1), redondo);
    lineas(camino, atras.resto.reverse());
    camino.lineTo(atras.q.x, atras.q.y);
    camino.quadraticCurveTo(x.p.x, x.p.y, delante.q.x, delante.q.y);
    lineas(camino, delante.resto);
  } else if (s * (b[0].x - a.at(-1).x) > 0) {
    lineas(camino, a);
    camino.quadraticCurveTo((a.at(-1).x + b[0].x) / 2, Math.max(a.at(-1).y, b[0].y) + hondo, b[0].x, b[0].y);
    lineas(camino, b);
  } else {
    lineas(camino, [b.at(-1)]); // tan juntos que no queda hueco
  }
}

/**
 * La forma de una mano vista desde arriba, de un solo trazo: antebrazo, muñeca, la
 * almohadilla del pulgar, los cinco dedos, el canto y vuelta.
 */
function forma(dedos, mano, { x, w, ancho, alto, suelo, teclado }) {
  const s = mano === 'I' ? -1 : 1; // del pulgar hacia el meñique
  // Se mira desde el sitio del pianista, así que lo que va hacia el fondo se ve acortado.
  const k = acotar((0.4 * teclado + (alto - suelo - teclado)) / (w * 7), 0.5, 1);
  const huesos = esqueleto(dedos.map((d) => ({ a: (s * x(d.x)) / w, fija: d.fija, altura: d.altura })));

  // La mano reposa sobre el fondo de las blancas, y recula o se mete lo justo para que cada
  // dedo que toca caiga dentro de su tecla: el pulgar no se sale y los de las negras llegan.
  const reposo = suelo + teclado * 0.62 + 3.23 * w * k;
  let base = reposo;
  huesos.dedos.forEach((p, i) => {
    const tope = suelo + teclado * (0.92 - 0.36 * dedos[i].negra) + p.at(-1)[1] * w * k;
    base = Math.min(base, reposo + (Math.min(reposo, tope) - reposo) * dedos[i].fija);
  });
  const sube = (dedos.salto || 0) * teclado * 0.1; // la mano se alza al desplazarse
  const y0 = base - sube;
  const u = w * k * 1.6;
  const deriva = acotar((ancho * (s > 0 ? 0.64 : 0.36) - s * (huesos.centro + 0.3) * w) * 0.18, -2 * w, 2 * w);
  // Un punto de la mano: `a` hacia el meñique y `b` hacia el fondo, en teclas. El brazo se
  // inclina hacia el hombro que le toca.
  const p = (a, b, inclina = 0) => punto(s * (huesos.centro + a) * w + deriva * inclina, y0 - b * w * k);

  const [puntosPulgar, ...puntosLargos] = huesos.dedos.map((puntos, i) => puntos.map(([a, b], j) => {
    const q = p(a, b);
    // El dedo que mantiene una tecla no se despega de ella cuando la mano se alza.
    if (dedos[i].nota) q.y += sube * (j / (puntos.length - 1));
    return q;
  }));
  const puntas = [puntosPulgar, ...puntosLargos].map((puntos) => puntos.at(-1));
  const largos = puntosLargos.map((puntos, i) => dedoDe(puntos,
    [0.42, 0.37, 0.33, 0.285].map((v) => v * w * GORDURA[i])));
  // El pulgar es más grueso: nace dentro de la muñeca y se abre apartándose de la mano.
  const pulgar = dedoDe(puntosPulgar, [0.7, 0.62, 0.48, 0.45, 0.34].map((v) => v * w));
  // Si pasa por debajo de la mano, no asoma en el contorno.
  const asoma = s * (puntas[0].x - puntosLargos[0][0].x) < -w * 0.4;

  const codo = [p(-1.35, -7, 1), p(1.85, -7, 1)];
  for (const c of codo) c.y = Math.max(c.y, alto + 2 * w);

  const contorno = new Path2D();
  contorno.moveTo(codo[0].x, codo[0].y);
  const muñeca = [p(-1.05, -4.5, 0.6), p(-1, -3.9)];
  const talon = p(-1.15, -3.55); // donde empieza a abrirse la almohadilla del pulgar
  const indice = canto(largos[0], -s); // el canto del índice que mira al pulgar
  if (asoma) {
    const desde = PASOS + 4; // el pulgar se despega de la palma pasado su nudillo
    const fuera = canto(pulgar, -s).slice(desde);
    // La almohadilla sube en diagonal de la muñeca al nudillo del pulgar.
    const barriga = entre(talon, fuera[0], 0.55);
    barriga.x -= s * w * 0.22;
    curva(contorno, [...muñeca, talon, barriga, fuera[0]]);
    lineas(contorno, fuera);
    yema(contorno, pulgar, s);
    // El hueco hasta el índice: se baja por el pulgar mientras vaya por su lado, y de un dedo
    // al otro se va en una U que sigue la dirección de los dos, honda solo si están separados.
    const dentro = canto(pulgar, s);
    let desdePulgar = dentro.length - 1;
    while (desdePulgar > PASOS) {
      const q = dentro[desdePulgar - 1];
      if (s * (q.x - indice[0].x) > -w * 0.55 || q.y > indice[0].y - u * 0.4) break;
      contorno.lineTo(q.x, q.y);
      desdePulgar--;
    }
    const abajo = dentro[desdePulgar];
    const arriba = indice[MEMBRANA + 1];
    const tiro = distancia(abajo, arriba) * 0.6;
    const dePulgar = hacia(pulgar.ejes[desdePulgar - 1], pulgar.ejes[desdePulgar]);
    const deIndice = hacia(largos[0].ejes[MEMBRANA], largos[0].ejes[MEMBRANA + 2]);
    contorno.bezierCurveTo(abajo.x - dePulgar.x * tiro, abajo.y - dePulgar.y * tiro,
      arriba.x - deIndice.x * tiro, arriba.y - deIndice.y * tiro, arriba.x, arriba.y);
    lineas(contorno, indice.slice(MEMBRANA + 2));
  } else {
    curva(contorno, [...muñeca, talon, p(-1.55, -3), indice[0]]);
    lineas(contorno, indice);
  }

  largos.forEach((d, i) => {
    yema(contorno, d, s);
    const bajada = canto(d, s).reverse();
    if (i < 3) {
      hueco(contorno, bajada.slice(0, -MEMBRANA), canto(largos[i + 1], -s).slice(MEMBRANA), s, u * 0.45, u * 0.3);
    } else lineas(contorno, bajada);
  });
  const meñique = canto(largos[3], s)[0];
  curva(contorno, [punto(meñique.x, meñique.y + u * 0.4), p(1.6 * huesos.ancho + 0.3, -2.2), // el canto de la mano
    p(1.55, -3.6), p(1.6, -4.5, 0.6), codo[1]]);
  contorno.closePath();

  return { s, puntas, contorno, asoma, codo, dedos: [pulgar, ...largos] };
}

/** El contorno de un dedo suelto, desde el punto `desde` de su eje, redondeado en los extremos. */
function trazarDedo(g, dedo, desde, s) {
  const [fuera, dentro] = [-s, s].map((lado) => canto(dedo, lado).slice(desde));
  const { ejes } = dedo;
  g.beginPath();
  g.moveTo(fuera[0].x, fuera[0].y);
  lineas(g, fuera);
  yema(g, dedo, s);
  lineas(g, dentro.reverse());
  const d = hacia(ejes[desde], ejes[desde + 1]);
  const atras = Math.atan2(d.y, d.x);
  g.arc(ejes[desde].x, ejes[desde].y, ejes[desde].h, atras + (s * Math.PI) / 2, atras - (s * Math.PI) / 2, s < 0);
  g.closePath();
}

export function crearFantasma() {
  // Cada mano se pinta entera aparte y luego se transparenta.
  const capa = document.createElement('canvas');
  const c = capa.getContext('2d');

  function mano(g, f, color, { w, alto, ancho }) {
    const escala = g.getTransform().a;
    const xs = [...f.puntas, ...f.codo].map((p) => p.x);
    const x = Math.max(0, Math.floor(Math.min(...xs) - 3 * w));
    const y = Math.max(0, Math.floor(Math.min(...f.puntas.map((p) => p.y)) - 1.5 * w));
    const hasta = Math.min(ancho, Math.ceil(Math.max(...xs) + 3 * w));
    if (hasta <= x || alto <= y) return;
    // En píxeles enteros del lienzo: si no, con la pantalla al 125 % quedan rayas de la otra mano.
    const [px, py] = [x, y].map((v) => Math.floor(v * escala));
    const pan = Math.ceil(hasta * escala) - px;
    const pal = Math.ceil(alto * escala) - py;
    const pegar = (transparencia) => {
      g.globalAlpha = transparencia;
      g.drawImage(capa, px, py, pan, pal, px / escala, py / escala, pan / escala, pal / escala);
      g.globalAlpha = 1;
    };
    const limpiar = () => {
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(px, py, pan, pal);
      c.restore();
    };
    c.fillStyle = c.strokeStyle = color;
    c.lineJoin = 'round';
    c.lineWidth = 3;

    // El borde: la silueta ensanchada a la que se le quita la de dentro.
    limpiar();
    c.fill(f.contorno);
    c.stroke(f.contorno);
    c.globalCompositeOperation = 'destination-out';
    c.fill(f.contorno);
    c.globalCompositeOperation = 'source-over';
    pegar(BORDE);

    limpiar();
    c.fill(f.contorno);
    pegar(RELLENO);
  }

  /** Llena de color la punta de los dedos que tocan o van a tocar, sin salirse de su forma. */
  function destacar(g, f, dedos, color, { pulsada, esperando, latido }) {
    g.save();
    g.clip(f.contorno);
    dedos.forEach((d, i) => {
      if (!d.nota && !d.pronto) return;
      const dedo = f.dedos[i];
      const bien = d.nota && pulsada(d.nota.p);
      const tono = bien ? '#4cc38a' : color;
      // El pulgar se llena solo por donde asoma; metido bajo la mano, apenas la yema.
      const desde = i ? 0 : PASOS * (f.asoma ? 2 : 3);
      const punta = dedo.ejes.at(-1);
      const raiz = dedo.ejes[desde];
      const fundido = (tinta) => {
        const pintura = g.createLinearGradient(punta.x, punta.y, raiz.x, raiz.y);
        pintura.addColorStop(0, tinta);
        pintura.addColorStop(0.3, tinta);
        pintura.addColorStop(tinta === '#ffffff' ? 0.65 : 0.95, `${tinta}00`);
        return pintura;
      };
      // Mientras la canción espera, el dedo que falta late.
      g.globalAlpha = !d.nota ? 0.45 : !bien && esperando ? latido : 1;
      g.fillStyle = fundido(tono);
      trazarDedo(g, dedo, desde, f.s);
      g.fill();
      if (d.nota) {
        g.strokeStyle = fundido('#ffffff');
        g.lineWidth = 3; // la mitad de fuera la recorta la silueta
        g.stroke();
      }
      g.globalAlpha = 1;
    });
    g.restore();
  }

  return {
    /**
     * `manos`: [{mano, dedos, color}] con los dedos de `poseEn`. `donde`: {x(posición), w
     * (tecla blanca), ancho, alto, suelo, teclado}. `estado`: {pulsada(tecla), esperando, latido}.
     */
    dibujar(g, manos, donde, estado) {
      if (!manos.length) return;
      if (capa.width !== g.canvas.width || capa.height !== g.canvas.height) {
        capa.width = g.canvas.width;
        capa.height = g.canvas.height;
      }
      const escala = g.getTransform().a;
      c.setTransform(escala, 0, 0, escala, 0, 0);
      const formas = manos.map((m) => ({ ...m, forma: forma(m.dedos, m.mano, donde) }));
      for (const m of formas) mano(g, m.forma, m.color, donde);
      for (const m of formas) destacar(g, m.forma, m.dedos, m.color, estado);
    },
  };
}
