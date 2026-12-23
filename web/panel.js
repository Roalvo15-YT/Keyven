// Página de Ajustes: enlaza los controles con config.js y enseña los datos del programa.
import { ajustes, CLAVES_TAMANO, POR_DEFECTO, restablecer, TAMANOS } from './config.js';
import { dibujarPrevia } from './inicio.js';
import { api, avisoDesinstalado, confirmar, crear, elegir, mensaje } from './ui.js';

const $ = (id) => document.getElementById(id);

const FORMATO = {
  velocidad: (v) => `${v}%`,
  segundosVista: (v) => `${String(v).replace('.', ',')} s`,
  volumenPiano: (v) => `${v}%`,
  volumenVideo: (v) => `${v}%`,
  tolerancia: (v) => `± ${v} ms`,
  latencia: (v) => `${v > 0 ? '+' : ''}${v} ms`,
};

/** Pone en los controles de `clave` (o en todos) el valor actual. */
export function reflejar(clave) {
  const filtro = clave ? `="${clave}"` : '';
  for (const c of document.querySelectorAll(`[data-ajuste${filtro}]`)) {
    const valor = ajustes[c.dataset.ajuste];
    if (c.type === 'radio') c.checked = c.value === String(valor);
    else if (c.type === 'checkbox') c.checked = valor;
    else c.value = valor;
  }
  for (const salida of document.querySelectorAll(`[data-valor${filtro}]`)) {
    salida.textContent = (FORMATO[salida.dataset.valor] ?? String)(ajustes[salida.dataset.valor]);
  }
}

/** Todos los controles con data-ajuste avisan a `cambiar` con el valor ya convertido. */
export function enlazar(cambiar) {
  for (const c of document.querySelectorAll('[data-ajuste]')) {
    const clave = c.dataset.ajuste;
    const enVivo = c.type === 'range' || c.type === 'color';
    c.addEventListener(enVivo ? 'input' : 'change', () => {
      const tipo = typeof POR_DEFECTO[clave];
      cambiar(clave, tipo === 'boolean' ? c.checked : tipo === 'number' ? Number(c.value) : c.value);
    });
    // Sin foco, la barra espaciadora sigue sirviendo para empezar y pausar.
    if (c.closest('#vistaPractica') && !enVivo) c.addEventListener('change', () => c.blur());
  }
}

const tamano = (bytes) => (bytes < 1e9 ? `${(bytes / 1e6).toFixed(0)} MB` : `${(bytes / 1e9).toFixed(1).replace('.', ',')} GB`);

/** Bajo el selector «Convertir con»: qué tarjeta se ha detectado. */
function contarTarjeta({ grafica, usaGrafica }) {
  $('tarjetaDetectada').textContent = usaGrafica ? `Detectada: ${grafica}.`
    : grafica ? `Detectada: ${grafica}, pero falta prepararla (vuelve a abrir Keyven). Se usa el procesador.`
      : 'No se ha detectado ninguna tarjeta gráfica: se usa el procesador.';
}

async function cargarSistema() {
  const lista = $('datosSistema');
  try {
    const s = await api('/api/sistema');
    contarTarjeta(s);
    const filas = [
      ['Tarjeta gráfica', s.grafica ?? 'No detectada'],
      ['PyTorch', s.torch ?? 'No instalado'],
      ['yt-dlp', s.ytdlp ?? 'No instalado'],
      ['FFmpeg', s.ffmpeg ? 'Encontrado' : 'No encontrado'],
      ['Node.js', s.node ? 'Encontrado' : 'No encontrado'],
      ['Modelo de notas', s.modelo ? 'Descargado' : 'Falta: vuelve a abrir Keyven'],
      ['Canciones', `${s.canciones} (${tamano(s.bytes)})`],
      ['Carpeta de datos', s.carpeta],
    ];
    lista.replaceChildren(...filas.flatMap(([nombre, valor]) => [crear('dt', {}, nombre), crear('dd', {}, valor)]));
    $('registro').textContent = s.registro || 'El registro está vacío (solo se escribe al abrir Keyven desde el escritorio).';
  } catch (e) {
    lista.replaceChildren(crear('dt', {}, 'No disponible'), crear('dd', {}, e.message));
  }
}

/** Quita el programa, con o sin las canciones. Lo hace un proceso aparte cuando Keyven se apaga. */
async function desinstalar() {
  try {
    const n = (await api('/api/canciones')).length;
    const tuyo = n === 0 ? 'tus ajustes' : n === 1 ? 'tu canción y tus ajustes' : `tus ${n} canciones y tus ajustes`;
    const respuesta = await elegir('Desinstalar Keyven',
      `¿Quieres conservar ${tuyo} para cuando vuelvas a instalarlo? En los dos casos se quitan el programa, `
      + 'el modelo, las librerías y el icono del escritorio. Si borras todo, no se puede deshacer.',
      'Sí, conservarlos', 'No, borrar todo');
    if (!respuesta) return;
    const conservar = respuesta !== 'otro';
    await api('/api/desinstalar', { metodo: 'POST', datos: { confirmar: 'desinstalar', conservar } });
    avisoDesinstalado(conservar);
  } catch (e) {
    mensaje(e.message, true);
  }
}

/** El selector «Todas a la vez» solo marca un tamaño si todas coinciden. */
function reflejarTodas() {
  const [primero, ...resto] = CLAVES_TAMANO.map((clave) => ajustes[clave]);
  $('escalaTodas').value = resto.every((v) => v === primero) ? primero : '';
}

/** alDetectar() y alProbar(): acciones que viven en la práctica. alCambiar(clave, valor) guarda un ajuste. */
export function crearPanel({ alDetectar, alProbar, alCambiar }) {
  let hoja = 'estilo';

  for (const lista of document.querySelectorAll('select[data-tamano]')) {
    for (const t of TAMANOS) lista.add(new Option(`${t}%`, String(t)));
  }
  $('escalaTodas').addEventListener('change', (e) => {
    const valor = Number(e.target.value);
    for (const clave of CLAVES_TAMANO) alCambiar(clave, valor);
  });
  reflejarTodas();

  for (let i = 0; i < 16; i++) {
    $('canalMidi').add(new Option(`Canal ${i + 1}`, String(i)));
  }

  function abrirHoja(nombre) {
    hoja = nombre;
    for (const b of document.querySelectorAll('[data-hoja]')) {
      b.classList.toggle('activa', b.dataset.hoja === nombre);
      $(`hoja-${b.dataset.hoja}`).hidden = b.dataset.hoja !== nombre;
    }
    document.querySelector('.hojas').scrollTop = 0;
    if (nombre === 'estilo') dibujarPrevia($('previa'));
    if (nombre === 'tecnico') cargarSistema();
  }

  for (const b of document.querySelectorAll('[data-hoja]')) b.addEventListener('click', () => abrirHoja(b.dataset.hoja));
  $('detectarDesdeAjustes').addEventListener('click', alDetectar);
  $('probarSonido').addEventListener('click', alProbar);
  $('actualizarSistema').addEventListener('click', cargarSistema);
  $('abrirCarpeta').addEventListener('click', () => {
    api('/api/sistema/carpeta', { metodo: 'POST', datos: {} }).catch((e) => mensaje(e.message, true));
  });
  $('desinstalar').addEventListener('click', desinstalar);
  $('restablecer').addEventListener('click', async () => {
    const si = await confirmar('Restablecer ajustes',
      'Los ajustes vuelven a los de fábrica. Tus canciones y carpetas no se tocan.', 'Restablecer');
    if (!si) return;
    restablecer();
    location.reload();
  });
  window.addEventListener('resize', () => hoja === 'estilo' && dibujarPrevia($('previa')));

  return {
    mostrar: () => abrirHoja(hoja),
    /** Tras un cambio, para que la muestra y los tamaños lo reflejen. */
    repintar() {
      reflejarTodas();
      if (hoja === 'estilo') dibujarPrevia($('previa'));
    },
  };
}
