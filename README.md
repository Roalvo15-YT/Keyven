# Keyven

Aprende a tocar en tu teclado MIDI las canciones de piano de YouTube. Pega el enlace: las notas
caen sobre un teclado en pantalla y la canción espera a que pulses la tecla correcta. Unas manos
translúcidas te enseñan dónde poner cada dedo y, si lo prefieres, sigues la canción sobre la
partitura.

| Tráiler (50 s) | Guía de uso (1 min 32 s) |
| :---: | :---: |
| [![Ver el tráiler en YouTube](https://i.ytimg.com/vi/IZnXQpFhjgE/maxresdefault.jpg)](https://www.youtube.com/watch?v=IZnXQpFhjgE) | [![Ver la guía de uso en YouTube](https://i.ytimg.com/vi/ueM4llJKwjk/maxresdefault.jpg)](https://www.youtube.com/watch?v=ueM4llJKwjk) |

Pulsa una imagen para ver el vídeo en YouTube. Están grabados con la propia aplicación, con el
teclado y la conversión simulados (en un uso real, convertir una canción tarda más).

## Descargar

**[Descargar Keyven.exe](https://github.com/Roalvo15-YT/Keyven/releases/latest/download/Keyven.exe)**

1. Abre `Keyven.exe`. No está firmado, así que Windows puede avisar con «Windows protegió su PC»:
   pulsa **Más información** y **Ejecutar de todas formas**.
2. La primera vez, pulsa **Instalar**. Descarga unos 600 MB y tarda unos minutos, según tu
   conexión. No hay que instalar Python ni nada más, ni ser administrador.
3. Keyven se abre en el navegador y queda un icono en el escritorio para las próximas veces.

**Necesitas:** Windows 10 u 11 de 64 bits, Chrome o Edge, unos 2 GB libres y conexión a internet.
El teclado MIDI es opcional: se puede probar con el ratón o con el teclado del PC.

## Usar

1. Conecta el teclado MIDI al PC por USB y enciéndelo.
2. Doble clic en **Keyven**. Se abre el navegador y el programa se queda en segundo plano, con un
   icono junto al reloj (a veces dentro de la flecha de iconos ocultos): con el botón derecho
   puedes **Abrir Keyven** o **Salir**. Al cerrar la pestaña el programa se apaga solo.
3. Permite el acceso MIDI si el navegador lo pide.
4. En **Biblioteca**, pega el enlace de YouTube y pulsa **Añadir canción**. Cuando esté lista se
   abre en **Práctica**.
5. La primera vez, pulsa **Detectar mi teclado** (junto a "Mi teclado") y toca la tecla más grave
   y luego la más aguda. Después, el botón de empezar.

En **Práctica** puedes cambiar de canción con el desplegable de arriba a la izquierda. Con el
sonido en **Piano del PC** puedes elegir el tipo de piano: clásico, de cola, suave, de taberna,
eléctrico, clavecín o de juguete (son sonidos generados por el programa, no grabaciones).

## Manos guía

En **Práctica**, dos manos translúcidas enseñan cómo colocarte: cada una llega a su sitio antes
de la nota y el dedo que toca se llena del color de la mano, o de verde cuando pulsas bien. Con
notas separadas la mano se abre como una de verdad, hasta una novena; si una nota que seguía
sonando queda más lejos, la suelta, como cuando la sostiene el pedal.

Qué dedo usar lo calcula el programa y es una sugerencia: por MIDI no se puede saber con cuál
tocas. Las manos se quitan con la casilla **Manos guía**, en la Práctica o en **Ajustes**.

## Seguir la partitura

En **Práctica**, pon **Seguir con → Partitura** (también está en **Ajustes**). En lugar de las
notas que caen verás la partitura en un solo renglón que avanza solo, con lo que toca encendido
en el color de cada mano; el teclado y las manos guía siguen debajo. Funciona con todos los
modos y lleva las mismas notas que el teclado: el mismo nivel y la misma octava.

El compás y el tempo son los que tenga la canción en la pestaña **Partitura**. Como se deducen
del sonido, el ritmo escrito puede tener fallos.

## Entrenamiento paso a paso

En **Práctica**, elige el modo **Entrenamiento paso a paso** (o **Aprender la canción** en la
página de inicio). La canción se parte en fragmentos cortos y cada uno se aprende así:

1. Lo escuchas.
2. Lo tocas con la mano derecha, con la izquierda y con las dos; la canción te espera.
3. Lo tocas sin paradas: primero despacio (60 %) y después a su ritmo.

Cada fragmento nuevo se une con el anterior y al final se toca la canción entera. Un paso se
supera con un 90 % de aciertos (80 % cuando la canción no espera) o con un solo fallo; si se
atasca, baja la velocidad y vuelve a subirla poco a poco. Al acabar un paso se sigue solo a los
3 segundos, para no tener que soltar el teclado (**Pausa** o `Esc` lo detienen; `Intro` o la barra
espaciadora siguen ya). El avance queda guardado en cada canción: abajo se ve qué fragmentos
llevas, y puedes pulsar cualquiera para repetirlo.

## Consejos para aprender

- **Modo "Esperar a que pulse"**: la canción no avanza hasta que tocas las teclas iluminadas.
- **Manos**: practica primero la derecha y luego la izquierda; el PC toca la otra.
- **Nivel "Sencilla"**: deja una nota por mano.
- **Velocidad**: baja al 50 % en los trozos difíciles.
- **A / B**: marca el principio y el final de un trozo para repetirlo.

Sin teclado MIDI: `A S D F G H J K` son las blancas, `W E T Y U` las negras, `Z`/`X` cambian de
octava y la barra espaciadora pausa.

## Qué vídeos funcionan bien

- Muy bien: tutoriales tipo Synthesia y versiones a piano solo.
- Mal: canciones con voz, batería u otros instrumentos.

La transcripción es automática: puede fallar alguna nota, sobre todo con mucho pedal.

### Qué mano toca cada nota

Si el tutorial pinta cada mano de un color, Keyven lo lee en el vídeo y usa esas manos. Para eso
descarga también la imagen en baja resolución, la mira y la borra. Si el vídeo es de un solo
color, no enseña el teclado o cambia de colores a mitad, las manos se reparten automáticamente,
y en ese caso son una estimación.

Cuando además las notas que caen se ven limpias y cuadran con lo que suena, la canción sigue
**las notas del vídeo**: las mismas teclas, con la misma duración, sin las que el reconocimiento
de audio se inventa.

En las canciones que ya tenías, el botón de la mano de la **Biblioteca** lee el vídeo sin volver
a convertirlas. Con el botón resaltado se usa lo leído en el vídeo; si lo pulsas otra vez, vuelves
a las notas del audio y al reparto automático. Si cambian las notas, el avance del entrenamiento
de esa canción empieza de cero.

### Corregir las manos

Si alguna nota está en la mano que no es, cámbiala en la pestaña **Editor** (o con el botón de
editar de la canción, en la **Biblioteca**):

- Haz clic en una nota para pasarla a la otra mano.
- Arrastra un recuadro para marcar varias (con Mayúsculas se suman) y pulsa **I** (izquierda),
  **D** (derecha) o **X** (intercambiar).
- La rueda del ratón recorre la canción y la barra espaciadora reproduce el audio desde ahí.
- **Ctrl+Z** y **Ctrl+Y** deshacen y rehacen, y **Ctrl+S** guarda.

Al guardar cambian la práctica, el entrenamiento y la partitura, sin perder el avance que
llevabas. **Quitar mis cambios** vuelve a las manos de antes.

## Canciones y partituras

En **Biblioteca** cada canción tiene botones para practicarla, cambiarle el nombre, moverla a una
carpeta o borrarla. También puedes arrastrarla hasta una carpeta. Borrar una canción no se puede
deshacer; borrar una carpeta no borra sus canciones.

Cada canción queda además con su partitura para piano, en la pestaña **Partitura**, y se puede
guardar en PDF. El compás, el pulso y las figuras se deducen del sonido, así que revísalos: se
puede cambiar el compás, hacer las figuras el doble o la mitad de largas y sacar una versión
sencilla. El fichero `partitura.musicxml` de cada canción se abre con MuseScore.

## Tarjeta gráfica o procesador

Las canciones se convierten con la tarjeta gráfica del PC, que se detecta sola: sirve cualquiera
compatible con DirectX 12 (NVIDIA, AMD o Intel). Si no hay, o si falla, se usa el procesador.
También se puede elegir en **Ajustes > Técnico > Convertir con**.

## Actualizar

- **Keyven:** cierra el que tengas abierto, descarga el `Keyven.exe` nuevo y ábrelo. Tus canciones se conservan.
- **Si YouTube deja de funcionar:** botón derecho en el icono junto al reloj,
  **Actualizar descargas de YouTube**, y vuelve a abrir Keyven.

## Desinstalar

En **Ajustes > Técnico > Desinstalar Keyven**. Pregunta si quieres conservar tus canciones y
ajustes:

- **Sí, conservarlos:** quita el programa, Python, las librerías, el modelo y el icono del
  escritorio. Las canciones se quedan en `%USERPROFILE%\.pianoguia` y los ajustes en el
  navegador. Para volver a instalarlo, abre `%USERPROFILE%\.pianoguia\Keyven.exe`.
- **No, borrar todo:** borra además las canciones, las partituras, las carpetas y los ajustes.

## Si algo falla

- **No se instala:** comprueba la conexión y pulsa **Reintentar**. El detalle queda en
  `%USERPROFILE%\.pianoguia\instalacion.txt`.
- **No se abre:** vuelve a abrir `Keyven.exe`, que revisa y repara la instalación. El detalle
  queda en `%USERPROFILE%\.pianoguia\registro.txt`.
- **No aparece el teclado:** cierra otros programas de música (pueden tenerlo ocupado), vuelve a
  conectar el USB y recarga la página.

## Aviso

Keyven funciona entero en tu ordenador y no envía nada tuyo a ningún sitio. Descargar audio de
YouTube va contra sus condiciones de uso: úsalo para practicar en casa, respeta los derechos de
autor y no redistribuyas lo descargado.

## Memoria técnica

El diseño del programa, las decisiones tomadas, las medidas y las limitaciones están explicados en
la [memoria técnica del proyecto](docs/memoria.md).

## Para desarrolladores

```powershell
.\construir.ps1        # crea dist\Keyven.exe con el compilador de C# que trae Windows
```

El programa es un servidor local en Python (`servidor.py`, `motor.py`) con una página en `web/`;
`lanzador/` es el ejecutable que lo instala y lo arranca. Las pruebas están en `pruebas/` y se
ejecutan con el Python de una instalación:

```powershell
& "$env:USERPROFILE\.pianoguia\venv\Scripts\python.exe" -m unittest pruebas/prueba_servidor.py pruebas/prueba_partitura.py pruebas/prueba_desinstalar.py pruebas/prueba_manos.py
```

```powershell
node --test pruebas/logica.test.mjs pruebas/config.test.mjs pruebas/entrenamiento.test.mjs pruebas/digitacion.test.mjs pruebas/anatomia.test.mjs pruebas/seguimiento.test.mjs
```

El nombre de la portada usa **Keyven**, una fuente propia con motivos de notación musical
(`fuente/`).

## Licencia y créditos

Keyven se publica con licencia [MIT](LICENSE). El ejecutable no lleva dentro estos componentes:
los descarga en tu equipo al instalarse, cada uno con su licencia.

- Modelo de transcripción: *High-resolution Piano Transcription with Pedals*, de Qiuqiang Kong
  (ByteDance), [CC BY 4.0](https://zenodo.org/records/4034264), y la librería
  [piano_transcription_inference](https://github.com/qiuqiangkong/piano_transcription_inference) (MIT).
- [PyTorch](https://pytorch.org), [ONNX Runtime](https://onnxruntime.ai) y
  [librosa](https://librosa.org).
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) (Unlicense) y [Deno](https://deno.com) (MIT).
- [FFmpeg](https://ffmpeg.org), a través de
  [imageio-ffmpeg](https://github.com/imageio/imageio-ffmpeg).
- [Verovio](https://www.verovio.org) (LGPL) para dibujar las partituras.
- [uv](https://github.com/astral-sh/uv) para instalar Python y las librerías.

Los iconos de la página son de [Lucide](https://lucide.dev), licencia ISC
(`web/iconos-LICENCIA.txt`).
