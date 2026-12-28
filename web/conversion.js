// Panel de progreso mientras se convierte una canción: un teclado que se va encendiendo.
import { ajustes, TEMAS, zoom } from './config.js';
import { cambiarIcono } from './ui.js';

const $ = (id) => document.getElementById(id);
const SIN_MOVIMIENTO = matchMedia('(prefers-reduced-motion: reduce)');

// Cuánto ocupa cada fase en el total. La de reconocer las notas es la larga.
const FASES = {
  en_cola: { desde: 0, ancho: 0, texto: 'En cola, esperando su turno' },
  descargando: { desde: 0, ancho: 0.2, texto: 'Descargando el audio' },
  preparando: { desde: 0.2, ancho: 0, texto: 'Cargando el reconocedor de notas' },
  transcribiendo: { desde: 0.25, ancho: 0.57, texto: 'Reconociendo las notas' },
  anotando: { desde: 0.82, ancho: 0, texto: 'Montando la canción' },
  manos: { desde: 0.83, ancho: 0.14, texto: 'Mirando en el vídeo qué teclas toca cada mano' },
  partitura: { desde: 0.98, ancho: 0, texto: 'Escribiendo la partitura' },
  listo: { desde: 1, ancho: 0, texto: 'Canción lista' },
};
const PASOS = ['descargando', 'preparando', 'transcribiendo', 'manos', 'partitura'];
// Al leer solo las manos de una canción que ya estaba, esa fase es casi toda la barra.
const SOLO_MANOS = { desde: 0.03, ancho: 0.92 };
const RESULTADO_MANOS = {
  notas: 'Con las notas y las manos que se ven en el vídeo',
  video: 'Con las manos que se ven en el vídeo',
  no: 'El vídeo no enseña qué mano toca: reparto automático',
};
const NEGRAS_TRAS = [0, 1, 3, 4, 5]; // tras qué teclas blancas (de Do a Si) hay una negra

const minSeg = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function crearConversion() {
  const panel = $('conversion');
  const lienzo = $('conversionArte');
  const g = lienzo.getContext('2d');
  let fase = 'en_cola';
  let objetivo = 0; // progreso real, de 0 a 1
  let visto = 0; // el que se dibuja, que lo persigue con suavidad
  let inicio = 0;
  let inicioNotas = 0;
  let detalle = '';
  let motor = ''; // con qué se está convirtiendo
  let soloManos = false;
  let notas = []; // las que van cayendo: {tecla, y, color}
  let destellos = []; // teclas recién golpeadas: {tecla, fuerza}
  let anterior = 0;
  let siguiente = 0; // cuándo suelta la próxima nota
  let cuadro = null;

  const quieto = () => SIN_MOVIMIENTO.matches || !ajustes.animaciones;

  function soltarNota(teclas) {
    const frontera = visto * teclas;
    // Mientras avanza, casi todas caen junto al borde encendido; si no, por todo el teclado.
    const tecla = fase === 'transcribiendo' || fase === 'descargando' || (soloManos && fase === 'manos')
      ? Math.round(frontera + (Math.random() - 0.35) * 5)
      : Math.floor(Math.random() * teclas);
    const color = Math.random() < 0.5 ? ajustes.colorDer : ajustes.colorIzq;
    notas.push({ tecla: Math.min(teclas - 1, Math.max(0, tecla)), y: -20, color });
  }

  function dibujar(ahora) {
    const ancho = lienzo.clientWidth;
    const alto = lienzo.clientHeight;
    if (!ancho || !alto) return;
    const escala = (window.devicePixelRatio || 1) * zoom();
    if (lienzo.width !== Math.round(ancho * escala) || lienzo.height !== Math.round(alto * escala)) {
      lienzo.width = Math.round(ancho * escala);
      lienzo.height = Math.round(alto * escala);
    }
    g.setTransform(escala, 0, 0, escala, 0, 0);
    g.clearRect(0, 0, ancho, alto);

    const dt = Math.min((ahora - anterior) / 1000, 0.05);
    anterior = ahora;
    const terminado = fase === 'listo';
    // Al acabar llega hasta la última tecla, sin quedarse a medias.
    if (quieto()) visto = objetivo;
    else if (terminado) visto = Math.min(1, visto + dt * 1.5);
    else visto += (objetivo - visto) * Math.min(1, dt * 4);

    const tema = TEMAS[ajustes.tema];
    const teclas = Math.max(21, Math.round(ancho / 15));
    const w = ancho / teclas;
    const altoTeclas = Math.min(40, alto * 0.42);
    const base = alto - altoTeclas;
    const encendido = terminado ? getComputedStyle(panel).getPropertyValue('--ok').trim() : ajustes.acento;

    // Notas que caen.
    if (!quieto() && !terminado) {
      if (ahora >= siguiente) {
        soltarNota(teclas);
        siguiente = ahora + 90 + Math.random() * 130;
      }
      for (const n of notas) n.y += dt * (base + 30) * 1.15;
      for (const n of notas.filter((x) => x.y + 16 >= base)) destellos.push({ tecla: n.tecla, fuerza: 1, color: n.color });
      notas = notas.filter((n) => n.y + 16 < base);
    } else notas = [];
    for (const n of notas) {
      g.globalAlpha = Math.max(0, Math.min(1, (n.y + 10) / (base * 0.6)));
      g.fillStyle = n.color;
      g.beginPath();
      g.roundRect(n.tecla * w + 1.5, n.y, w - 3, 16, ajustes.formaNotas === 'redondas' ? 3 : 0);
      g.fill();
    }
    g.globalAlpha = 1;

    // Teclas blancas: encendidas hasta donde llega el progreso.
    const llenas = visto * teclas;
    g.fillStyle = tema.linea; // asoma entre las teclas: en el tema claro son blancas como el fondo
    g.fillRect(0, base, ancho, altoTeclas);
    for (let i = 0; i < teclas; i++) {
      g.fillStyle = tema.blanca;
      g.fillRect(i * w, base, w - 1, altoTeclas - 1);
      const parte = Math.min(1, Math.max(0, llenas - i));
      if (parte) {
        g.fillStyle = encendido;
        g.fillRect(i * w, base, (w - 1) * parte, altoTeclas - 1);
      }
    }
    for (const d of destellos) {
      g.globalAlpha = d.fuerza * 0.7;
      g.fillStyle = d.color;
      g.fillRect(d.tecla * w, base, w - 1, altoTeclas);
      d.fuerza -= dt * 3.5;
    }
    destellos = destellos.filter((d) => d.fuerza > 0);
    g.globalAlpha = 1;

    g.fillStyle = tema.negra;
    for (let i = 0; i < teclas - 1; i++) {
      if (NEGRAS_TRAS.includes(i % 7)) g.fillRect((i + 1) * w - w * 0.3, base, w * 0.6, altoTeclas * 0.6);
    }
    g.fillStyle = encendido;
    g.fillRect(0, base - 2, ancho * visto, 2);
  }

  function escribir() {
    const total = Math.round(objetivo * 100);
    $('conversionPorciento').textContent = `${total}%`;
    $('conversionBarra').setAttribute('aria-valuenow', total);
    $('conversionBarra').firstElementChild.style.width = `${total}%`;
    const transcurrido = (performance.now() - inicio) / 1000;
    const partes = [detalle];
    if (fase !== 'listo') partes.push(`${minSeg(transcurrido)} transcurridos`);
    const linea = partes.join(' · ');
    if ($('conversionDetalle').textContent !== linea) $('conversionDetalle').textContent = linea;
  }

  function animar(ahora) {
    dibujar(ahora);
    escribir();
    cuadro = panel.hidden ? null : requestAnimationFrame(animar);
  }

  function marcarPasos() {
    // Montar las notas es el final de reconocerlas.
    const actual = fase === 'listo' ? PASOS.length : PASOS.indexOf(fase === 'anotando' ? 'transcribiendo' : fase);
    for (const [i, li] of [...panel.querySelectorAll('[data-fase]')].entries()) {
      li.hidden = soloManos && i < PASOS.indexOf('manos');
      li.classList.toggle('hecho', i < actual);
      li.classList.toggle('activo', i === actual);
      cambiarIcono(li.querySelector('.ico'), i < actual ? 'check' : i === actual ? 'loader-circle' : li.dataset.icono);
      li.querySelector('.ico').classList.toggle('gira', i === actual);
    }
  }

  function arrancar() {
    anterior = performance.now();
    if (!cuadro) cuadro = requestAnimationFrame(animar);
  }

  return {
    empezar(opciones = {}) {
      soloManos = !!opciones.soloManos;
      objetivo = visto = 0;
      notas = [];
      destellos = [];
      inicio = performance.now();
      inicioNotas = 0;
      motor = '';
      fase = 'en_cola';
      detalle = 'Preparando';
      panel.classList.remove('terminado');
      $('conversionTitulo').textContent = soloManos ? 'Leyendo las manos del vídeo' : 'Convirtiendo la canción';
      marcarPasos();
      panel.hidden = false;
      arrancar();
    },

    /** trabajo: {estado, progreso, titulo, con} tal como lo cuenta el programa. */
    actualizar({ estado, progreso, titulo, con }) {
      if (!FASES[estado]) return;
      const cambio = estado !== fase;
      fase = estado;
      const f = soloManos && estado === 'manos' ? { ...FASES.manos, ...SOLO_MANOS } : FASES[estado];
      // Nunca retrocede, aunque yt-dlp reajuste el tamaño que calculaba.
      objetivo = Math.max(objetivo, f.desde + f.ancho * (progreso ?? 0));
      // Si la gráfica falla y sigue el procesador, el tiempo restante se calcula de nuevo.
      if (con && con !== motor) {
        motor = con;
        inicioNotas = 0;
      }
      detalle = f.texto;
      if (motor && ['preparando', 'transcribiendo'].includes(estado)) {
        detalle += ` con ${motor.replace(/^Procesador/, 'el procesador')}`;
      }
      if (estado === 'transcribiendo' && progreso != null) {
        inicioNotas ||= performance.now();
        const van = (performance.now() - inicioNotas) / 1000;
        if (progreso > 0.12 && van > 2) {
          const quedan = Math.max(1, Math.round((van * (1 - progreso)) / progreso));
          detalle += ` · quedan unos ${quedan < 90 ? `${quedan} s` : `${Math.round(quedan / 60)} min`}`;
        }
      }
      if (titulo) {
        $('conversionTitulo').textContent = soloManos
          ? `Leyendo las manos de «${titulo}»` : `Convirtiendo «${titulo}»`;
      }
      if (cambio) marcarPasos();
      escribir();
    },

    /** Enciende todo el teclado un momento, dice de dónde salen las manos y esconde el panel. */
    async terminar(titulo, manos) {
      this.actualizar({ estado: 'listo', titulo });
      panel.classList.add('terminado');
      $('conversionTitulo').textContent = titulo ? `«${titulo}» está lista` : 'Canción lista';
      detalle = RESULTADO_MANOS[manos] ?? detalle;
      escribir();
      await new Promise((r) => setTimeout(r, manos ? 2400 : 1300));
      this.ocultar();
    },

    ocultar() {
      panel.hidden = true;
      cancelAnimationFrame(cuadro);
      cuadro = null;
    },

    /** En la práctica y en los ajustes se queda en una línea, para no quitar sitio. */
    compacto(si) {
      panel.classList.toggle('compacto', si);
    },
  };
}
