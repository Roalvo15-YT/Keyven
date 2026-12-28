// Pestaña Editor: elegir qué notas de una canción toca cada mano.
import { asignarManos, esNegra, limpiar, nombreNota, simplificar } from './logica.js';
import { cortarFragmentos, crearPlan, trasladarProgreso } from './entrenamiento.js';
import { ajustes, oscurecer, TEMAS, textoSobre, zoom } from './config.js';
import { api, cambiarIcono, confirmar, crear, elegir, mensaje } from './ui.js';

const $ = (id) => document.getElementById(id);
const OTRA = { I: 'D', D: 'I' };
const BORDE = 36; // al arrastrar hasta aquí arriba o abajo, la canción corre sola
const ALTO_MINIMO = 12; // que hasta las notas más cortas se puedan pinchar y enseñen su color
const minSeg = (s) => `${Math.floor(Math.max(s, 0) / 60)}:${String(Math.floor(Math.max(s, 0) % 60)).padStart(2, '0')}`;

/** enPractica(): id de la canción cargada en la práctica. alGuardar(id): han cambiado sus manos. */
export function crearEditor({ enPractica, alGuardar }) {
  const lienzo = $('editorLienzo');
  const g = lienzo.getContext('2d');
  const audio = $('editorAudio');

  let id = null; // la canción elegida aquí
  let seguida = null; // la última de la práctica que se copió aquí
  let cancion = null; // la que está cargada
  let notas = [];
  let cargadas = new Map(); // nota -> mano con la que se cargó
  let seleccion = new Set();
  let hechos = []; // cambios, para deshacer: cada uno es [[nota, antes, después]]
  let deshechos = [];
  let tiempo = 0; // segundo de la canción que está en la línea del teclado
  let tecla = [21, 108]; // primera y última tecla dibujadas
  let arrastre = null; // {x, t, hastaX, hastaY, previas, movido}
  let cuadro = 0;
  let pedido = 0;
  let guardando = false;

  const pendientes = () => notas.filter((n) => n.m !== cargadas.get(n));
  const elegidaPorTi = (n) => n.me !== undefined || n.m !== cargadas.get(n);

  // ---------- Cargar ----------

  function prepararNotas(datos) {
    notas = asignarManos(limpiar(datos.notas));
    cargadas = new Map(notas.map((n) => [n, n.m]));
    seleccion = new Set();
    hechos = [];
    deshechos = [];
    let min = 60;
    let max = 72;
    for (const n of notas) {
      min = Math.min(min, n.p);
      max = Math.max(max, n.p);
    }
    // Octavas enteras, que es como se reconoce el teclado.
    tecla = [Math.max(21, min - (min % 12)), Math.min(108, max + 11 - (max % 12))];
  }

  function vaciar() {
    parar();
    cancion = null;
    notas = [];
    cargadas = new Map();
    seleccion = new Set();
    hechos = [];
    deshechos = [];
    audio.removeAttribute('src');
    audio.load();
    pintarControles();
  }

  /** Trae la canción elegida; con `seguirEn` se queda en el mismo punto. */
  async function cargar(seguirEn = null) {
    const turno = ++pedido;
    vaciar();
    if (!id) return;
    try {
      const datos = await api(`/api/canciones/${id}`);
      if (turno !== pedido) return;
      cancion = datos;
      prepararNotas(datos);
      audio.src = `/api/canciones/${id}/audio`;
      $('editorBarra').max = datos.duracion;
      $('editorTotal').textContent = minSeg(datos.duracion);
      ir(seguirEn ?? (notas[0]?.t ?? 0) - 0.5);
      pintarControles();
    } catch (e) {
      mensaje(e.message, true);
    }
  }

  async function mostrar() {
    let canciones;
    try {
      canciones = await api('/api/canciones');
    } catch (e) {
      mensaje(e.message, true);
      return;
    }
    // Al cambiar de canción en la práctica se sigue, salvo que aquí haya cambios sin guardar.
    const practica = enPractica() ?? null;
    if (practica && practica !== seguida && !pendientes().length) id = seguida = practica;
    if (!canciones.some((c) => c.id === id)) id = canciones[0]?.id ?? null;
    $('editorCancion').replaceChildren(...canciones.map((c) => new Option(c.titulo, c.id)));
    $('editorCancion').value = id ?? '';
    $('editorVacio').hidden = !!id;
    if (cancion?.id !== id) await cargar();
    else pintarControles();
    animar();
  }

  function ocultar() {
    parar();
    arrastre = null;
    cancelAnimationFrame(cuadro);
    cuadro = 0;
  }

  // ---------- Cambiar de mano ----------

  /** Aplica [[nota, mano]] como un solo paso que se puede deshacer. */
  function cambiar(parejas) {
    const paso = parejas.filter(([n, m]) => n.m !== m).map(([n, m]) => [n, n.m, m]);
    if (!paso.length) return;
    for (const [n, , m] of paso) n.m = m;
    hechos.push(paso);
    deshechos = [];
    pintarControles();
  }

  const asignar = (mano) => cambiar([...seleccion].map((n) => [n, mano]));
  const intercambiar = () => cambiar([...seleccion].map((n) => [n, OTRA[n.m]]));

  function deshacer() {
    const paso = hechos.pop();
    if (!paso) return;
    for (const [n, antes] of paso) n.m = antes;
    deshechos.push(paso);
    pintarControles();
  }

  function rehacer() {
    const paso = deshechos.pop();
    if (!paso) return;
    for (const [n, , despues] of paso) n.m = despues;
    hechos.push(paso);
    pintarControles();
  }

  // ---------- Guardar ----------

  /**
   * El avance del entrenamiento depende de qué manos toca cada trozo: se lleva al plan
   * nuevo para que cambiar unas notas no lo borre.
   */
  async function conservarAvance(antes) {
    if (!antes.progreso) return;
    const despues = await api(`/api/canciones/${antes.id}`);
    for (const [nivel, cadena] of Object.entries(antes.progreso)) {
      const plan = (datos) => {
        const limpias = asignarManos(limpiar(datos.notas));
        return crearPlan(cortarFragmentos(limpias), nivel === 'sencilla' ? simplificar(limpias) : limpias);
      };
      const nueva = trasladarProgreso(plan(antes), plan(despues), cadena);
      if (nueva !== null && nueva !== cadena) {
        await api(`/api/canciones/${antes.id}`, { metodo: 'PATCH', datos: { progreso: { nivel, hechos: nueva } } });
      }
    }
  }

  /** Hace el cambio en el programa y vuelve a cargar la canción. */
  async function enviar(accion, aviso) {
    if (guardando || !cancion) return false;
    guardando = true;
    pintarControles();
    const antes = cancion;
    const punto = tiempo;
    try {
      // El avance puede haber cambiado en la práctica desde que se cargó aquí.
      const actual = await api(`/api/canciones/${antes.id}`);
      await accion(antes.id);
      await conservarAvance(actual);
      await cargar(punto);
      await alGuardar(antes.id);
      mensaje(aviso);
      return true;
    } catch (e) {
      mensaje(e.message, true);
      return false;
    } finally {
      guardando = false;
      pintarControles();
    }
  }

  function guardar() {
    const cambios = pendientes().map((n) => [n.p, n.t, n.m]);
    if (!cambios.length) return Promise.resolve(true);
    return enviar((cual) => api(`/api/reparto/${cual}`, { metodo: 'PATCH', datos: { cambios } }), 'Manos guardadas');
  }

  async function restaurar() {
    const si = await confirmar('Quitar tus cambios',
      `«${cancion.titulo}» volverá a las manos de antes de editarla: las del vídeo o las automáticas.`, 'Quitar');
    if (!si) return;
    await enviar((cual) => api(`/api/reparto/${cual}`, { metodo: 'DELETE' }), 'Cambios quitados');
  }

  async function cambiarCancion(nueva) {
    if (pendientes().length) {
      const que = await elegir('Cambios sin guardar',
        `Has cambiado ${pendientes().length === 1 ? '1 nota' : `${pendientes().length} notas`} de «${cancion.titulo}».`,
        'Guardar', 'Descartar');
      if (que === null || (que === 'si' && !await guardar())) {
        $('editorCancion').value = id;
        return;
      }
    }
    id = nueva;
    await cargar();
  }

  // ---------- Reproducir ----------

  function ir(t) {
    tiempo = Math.min(Math.max(t, -1), Math.max((cancion?.duracion ?? 0) - 0.5, 0));
    if (cancion) audio.currentTime = Math.max(tiempo, 0);
  }

  function parar() {
    audio.pause();
    cambiarIcono($('editorPlay'), 'play');
  }

  function alternar() {
    if (!cancion) return;
    if (!audio.paused) return parar();
    audio.volume = ajustes.volumenVideo / 100;
    audio.currentTime = Math.max(tiempo, 0);
    audio.play().then(() => cambiarIcono($('editorPlay'), 'pause')).catch(() => {});
  }

  // ---------- Dibujo ----------

  function medidas() {
    const ancho = lienzo.clientWidth;
    const alto = lienzo.clientHeight;
    const teclado = Math.min(Math.max(alto * 0.14, 56), 110);
    const suelo = alto - teclado;
    return { ancho, alto, teclado, suelo, pps: suelo / Number($('editorZoom').value) };
  }

  function teclas(ancho) {
    const [min, max] = tecla;
    let blancas = 0;
    for (let p = min; p <= max; p++) if (!esNegra(p)) blancas++;
    const w = ancho / blancas;
    const mapa = new Map();
    let i = 0;
    for (let p = min; p <= max; p++) {
      if (esNegra(p)) mapa.set(p, { x: i * w - w * 0.3, w: w * 0.6, negra: true });
      else mapa.set(p, { x: i++ * w, w, negra: false });
    }
    return mapa;
  }

  /** Dónde se dibuja cada nota que se ve ahora, las de las teclas negras al final (van encima). */
  function visibles({ ancho, suelo, pps }, mapa = teclas(ancho)) {
    const fin = tiempo + suelo / pps;
    const salida = [];
    for (const n of notas) {
      if (n.t > fin) break;
      if (n.t + n.d < tiempo) continue;
      const k = mapa.get(n.p);
      if (!k) continue;
      const alto = Math.max(n.d * pps - 2, ALTO_MINIMO);
      salida.push({ n, x: k.x + 1, w: k.w - 2, y: suelo - (n.t - tiempo) * pps - alto, h: alto, negra: k.negra });
    }
    return salida.sort((a, b) => a.negra - b.negra);
  }

  function dibujar() {
    const m = medidas();
    const { ancho, alto, teclado, suelo, pps } = m;
    const escala = (window.devicePixelRatio || 1) * zoom();
    if (lienzo.width !== Math.round(ancho * escala) || lienzo.height !== Math.round(alto * escala)) {
      lienzo.width = Math.round(ancho * escala);
      lienzo.height = Math.round(alto * escala);
    }
    g.setTransform(escala, 0, 0, escala, 0, 0);
    g.clearRect(0, 0, ancho, alto);
    if (!cancion) return;

    const tema = TEMAS[ajustes.tema];
    const mapa = teclas(ancho);
    const color = { D: [ajustes.colorDer, oscurecer(ajustes.colorDer)], I: [ajustes.colorIzq, oscurecer(ajustes.colorIzq)] };
    const borde = ajustes.tema === 'claro' ? '#12141a' : '#ffffff';
    const letra = '"Segoe UI Variable Text", "Segoe UI", sans-serif';

    g.save();
    g.beginPath();
    g.rect(0, 0, ancho, suelo);
    g.clip();
    // Guías: en cada Do y en cada segundo, con la hora cada cinco.
    g.fillStyle = tema.guia;
    for (const [p, k] of mapa) if (p % 12 === 0) g.fillRect(k.x, 0, 1, suelo);
    g.font = `11px ${letra}`;
    g.textAlign = 'left';
    for (let s = Math.max(Math.ceil(tiempo), 0); s <= tiempo + suelo / pps; s++) {
      const y = suelo - (s - tiempo) * pps;
      g.fillStyle = s % 5 ? tema.guia : tema.linea;
      g.fillRect(0, y, ancho, 1);
      if (s % 5 === 0) {
        g.fillStyle = tema.rotulo;
        g.fillText(minSeg(s), 6, y - 4);
      }
    }

    for (const v of visibles(m, mapa)) {
      const { n } = v;
      g.fillStyle = color[n.m][v.negra ? 1 : 0];
      g.beginPath();
      g.roundRect(v.x, v.y, v.w, v.h, ajustes.formaNotas === 'redondas' ? 4 : 0);
      g.fill();
      // El borde va por fuera, para que se siga viendo el color de la mano.
      if (seleccion.has(n)) {
        g.strokeStyle = borde;
        g.lineWidth = 2;
        g.beginPath();
        g.roundRect(v.x - 2, v.y - 2, v.w + 4, v.h + 4, ajustes.formaNotas === 'redondas' ? 6 : 0);
        g.stroke();
      }
      // Un punto en las notas cuya mano has elegido tú.
      if (elegidaPorTi(n)) {
        g.fillStyle = textoSobre(n.m === 'D' ? ajustes.colorDer : ajustes.colorIzq);
        g.beginPath();
        g.arc(v.x + v.w / 2, v.y + v.h - Math.min(6, v.h / 2), Math.min(2.5, v.w / 4), 0, 2 * Math.PI);
        g.fill();
      }
    }

    if (arrastre?.movido) {
      const ay = suelo - (arrastre.t - tiempo) * pps;
      g.fillStyle = 'rgb(128 160 255 / 0.18)';
      g.strokeStyle = ajustes.acento;
      g.lineWidth = 1;
      const x = Math.min(arrastre.x, arrastre.hastaX);
      const y = Math.min(ay, arrastre.hastaY);
      g.fillRect(x, y, Math.abs(arrastre.hastaX - arrastre.x), Math.abs(arrastre.hastaY - ay));
      g.strokeRect(x, y, Math.abs(arrastre.hastaX - arrastre.x), Math.abs(arrastre.hastaY - ay));
    }
    g.restore();

    g.fillStyle = tema.linea;
    g.fillRect(0, suelo - 2, ancho, 3);
    // El teclado, con la mano de lo que suena en la línea.
    const suenan = new Map();
    for (const n of notas) {
      if (n.t > tiempo) break;
      if (tiempo < n.t + n.d) suenan.set(n.p, n.m);
    }
    g.fillStyle = tema.base;
    g.fillRect(0, suelo + 1, ancho, teclado);
    for (const negras of [false, true]) {
      for (const [p, k] of mapa) {
        if (k.negra !== negras) continue;
        const h = negras ? teclado * 0.62 : teclado;
        const mano = suenan.get(p);
        g.fillStyle = mano ? color[mano][0] : negras ? tema.negra : tema.blanca;
        g.beginPath();
        g.roundRect(k.x + 0.5, suelo + 1, k.w - 1, h - 2, [0, 0, 4, 4]);
        g.fill();
        if (p % 12 === 0 && k.w > 11) {
          g.fillStyle = mano ? textoSobre(mano === 'D' ? ajustes.colorDer : ajustes.colorIzq) : tema.rotulo;
          g.font = `600 ${Math.min(11, k.w * 0.45)}px ${letra}`;
          g.textAlign = 'center';
          g.fillText(nombreNota(p, ajustes.cifrado), k.x + k.w / 2, suelo + h - 8);
        }
      }
    }
  }

  function animar() {
    cancelAnimationFrame(cuadro);
    const paso = () => {
      if (cancion) {
        if (!audio.paused) tiempo = audio.currentTime;
        if (arrastre?.movido) correrAlArrastrar();
        $('editorReloj').textContent = minSeg(tiempo);
        if (document.activeElement !== $('editorBarra')) $('editorBarra').value = tiempo;
      }
      dibujar();
      cuadro = requestAnimationFrame(paso);
    };
    paso();
  }

  // ---------- Ratón ----------

  /** Del punto de la pantalla a las medidas del lienzo, que no cambian al ampliar. */
  function punto(e) {
    const caja = lienzo.getBoundingClientRect();
    return {
      x: (e.clientX - caja.left) * (lienzo.clientWidth / caja.width),
      y: (e.clientY - caja.top) * (lienzo.clientHeight / caja.height),
    };
  }

  /** Selecciona lo que toca el recuadro, aunque parte ya no se vea. */
  function seleccionarRecuadro() {
    const m = medidas();
    const { x, t, hastaX, hastaY, previas } = arrastre;
    const hasta = tiempo + (m.suelo - hastaY) / m.pps;
    const [t1, t2] = [Math.min(t, hasta), Math.max(t, hasta)];
    const [x1, x2] = [Math.min(x, hastaX), Math.max(x, hastaX)];
    const mapa = teclas(m.ancho);
    seleccion = new Set(previas);
    for (const n of notas) {
      if (n.t > t2) break;
      const k = mapa.get(n.p);
      // La misma altura mínima con la que se dibuja.
      if (k && n.t + Math.max(n.d, ALTO_MINIMO / m.pps) >= t1 && k.x + 1 <= x2 && k.x + k.w - 1 >= x1) seleccion.add(n);
    }
    pintarControles();
  }

  function correrAlArrastrar() {
    const { suelo, pps } = medidas();
    const { hastaY } = arrastre;
    const fuerza = hastaY < BORDE ? BORDE - hastaY : hastaY > suelo - BORDE ? suelo - BORDE - hastaY : 0;
    if (!fuerza) return;
    const antes = tiempo;
    ir(tiempo + (Math.max(-BORDE, Math.min(BORDE, fuerza)) / pps) * 0.25);
    if (tiempo !== antes) seleccionarRecuadro();
  }

  lienzo.addEventListener('pointerdown', (e) => {
    if (!cancion || e.button !== 0) return;
    const m = medidas();
    const { x, y } = punto(e);
    if (y >= m.suelo) return;
    parar();
    lienzo.setPointerCapture(e.pointerId);
    arrastre = {
      x, y, t: tiempo + (m.suelo - y) / m.pps, hastaX: x, hastaY: y, movido: false,
      sumar: e.shiftKey || e.ctrlKey, previas: e.shiftKey || e.ctrlKey ? new Set(seleccion) : new Set(),
    };
  });

  lienzo.addEventListener('pointermove', (e) => {
    if (!arrastre) return;
    const { x, y } = punto(e);
    arrastre.hastaX = x;
    arrastre.hastaY = y;
    arrastre.movido ||= Math.hypot(x - arrastre.x, y - arrastre.y) > 4;
    if (arrastre.movido) seleccionarRecuadro();
  });

  lienzo.addEventListener('pointerup', (e) => {
    if (!arrastre) return;
    const { movido, sumar } = arrastre;
    arrastre = null;
    if (movido) return;
    const { x, y } = punto(e);
    // La de encima es la última dibujada.
    const nota = visibles(medidas()).reverse()
      .find((v) => x >= v.x && x <= v.x + v.w && y >= v.y && y <= v.y + v.h)?.n;
    if (!nota) {
      seleccion = new Set();
      pintarControles();
    } else if (sumar) {
      if (!seleccion.delete(nota)) seleccion.add(nota);
      pintarControles();
    } else {
      seleccion = new Set();
      cambiar([[nota, OTRA[nota.m]]]);
      pintarControles();
    }
  });

  lienzo.addEventListener('pointercancel', () => { arrastre = null; });

  lienzo.addEventListener('wheel', (e) => {
    if (!cancion) return;
    e.preventDefault();
    parar();
    // Hacia arriba se avanza: lo que viene después está arriba.
    const pixeles = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    ir(tiempo - pixeles / medidas().pps);
    if (arrastre?.movido) seleccionarRecuadro();
  }, { passive: false });

  // ---------- Controles ----------

  function pintarControles() {
    const cambiadas = pendientes().length;
    const hay = !!cancion;
    const elegidas = seleccion.size;
    for (const boton of ['editorIzq', 'editorDer', 'editorCambiar']) $(boton).disabled = !elegidas;
    $('editorDeshacer').disabled = !hechos.length;
    $('editorRehacer').disabled = !deshechos.length;
    $('editorGuardar').disabled = !cambiadas || guardando;
    $('editorRestaurar').disabled = !hay || guardando || !notas.some((n) => n.me !== undefined);
    $('editorCancion').disabled = !id || guardando;
    for (const control of ['editorPlay', 'editorInicio', 'editorBarra', 'editorZoom']) $(control).disabled = !hay;
    const partes = [];
    if (elegidas) partes.push(elegidas === 1 ? '1 nota seleccionada' : `${elegidas} notas seleccionadas`);
    if (cambiadas) partes.push(cambiadas === 1 ? '1 cambio sin guardar' : `${cambiadas} cambios sin guardar`);
    $('editorEstado').textContent = partes.join(' · ');
    $('irEditor').classList.toggle('pendiente', cambiadas > 0);
    if (!hay) {
      $('editorReloj').textContent = $('editorTotal').textContent = '0:00';
      $('editorBarra').value = 0;
    }
  }

  $('editorCancion').addEventListener('change', (e) => {
    e.target.blur();
    cambiarCancion(e.target.value);
  });
  $('editorIzq').addEventListener('click', () => asignar('I'));
  $('editorDer').addEventListener('click', () => asignar('D'));
  $('editorCambiar').addEventListener('click', intercambiar);
  $('editorDeshacer').addEventListener('click', deshacer);
  $('editorRehacer').addEventListener('click', rehacer);
  $('editorGuardar').addEventListener('click', guardar);
  $('editorRestaurar').addEventListener('click', restaurar);
  $('editorPlay').addEventListener('click', alternar);
  $('editorInicio').addEventListener('click', () => ir((notas[0]?.t ?? 0) - 0.5));
  $('editorBarra').addEventListener('input', (e) => ir(Number(e.target.value)));
  $('editorBarra').addEventListener('change', (e) => e.target.blur());
  audio.addEventListener('ended', parar);
  for (const boton of document.querySelectorAll('#vistaEditor button')) {
    boton.addEventListener('click', () => boton.blur());
  }

  window.addEventListener('keydown', (e) => {
    if ($('vistaEditor').hidden || $('dialogo').open || e.altKey || e.target.matches('input[type="text"], select')) return;
    const orden = e.ctrlKey || e.metaKey;
    const ventana = Number($('editorZoom').value);
    const hacer = orden
      ? {
        KeyZ: e.shiftKey ? rehacer : deshacer,
        KeyY: rehacer,
        KeyS: guardar,
      }[e.code]
      : {
        KeyI: () => asignar('I'),
        KeyD: () => asignar('D'),
        KeyX: intercambiar,
        Escape: () => { seleccion = new Set(); pintarControles(); },
        Space: alternar,
        ArrowUp: () => { parar(); ir(tiempo + ventana / 8); },
        ArrowDown: () => { parar(); ir(tiempo - ventana / 8); },
        PageUp: () => { parar(); ir(tiempo + ventana * 0.9); },
        PageDown: () => { parar(); ir(tiempo - ventana * 0.9); },
        Home: () => { parar(); ir((notas[0]?.t ?? 0) - 0.5); },
      }[e.code];
    // Las flechas sobre el deslizador lo mueven a él.
    if (!hacer || (e.target.matches('input[type="range"]') && e.code.startsWith('Arrow'))) return;
    e.preventDefault();
    hacer();
  });

  window.addEventListener('beforeunload', (e) => {
    if (pendientes().length) e.preventDefault();
  });

  return {
    mostrar,
    ocultar,
    hayCambios: () => pendientes().length > 0,
    /** La próxima vez que se muestre, con esta canción (si no hay cambios a medias en otra). */
    elegir(cancionId) {
      if (cancionId !== id && pendientes().length) {
        mensaje('Guarda o deshaz los cambios del editor antes de abrir otra canción.', true);
        return;
      }
      id = cancionId;
      seguida = enPractica() ?? null;
    },
    /** La canción ha cambiado o se ha borrado por fuera: se vuelve a cargar al entrar. */
    olvidar(cancionId) {
      if (cancion?.id !== cancionId) return;
      if (pendientes().length) mensaje('Los cambios sin guardar del editor se han descartado.', true);
      vaciar();
    },
  };
}
