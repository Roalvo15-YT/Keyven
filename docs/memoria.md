# Keyven: memoria técnica del proyecto

Álvaro Cardoso Serrano

## 1. Resumen

Keyven es una aplicación para Windows que convierte un vídeo de piano de YouTube en una lección interactiva para teclado MIDI. Está publicada en GitHub con licencia MIT; la versión actual, la 1.4.0, permite además seguir la canción sobre la partitura en lugar de con las notas que caen.

El usuario pega un enlace y el programa descarga el audio, lo transcribe a notas con una red neuronal y las muestra cayendo sobre un teclado en pantalla. La canción espera hasta que se pulsa la tecla correcta. Además genera una partitura para piano exportable a PDF.

Todo el procesamiento ocurre en el ordenador del usuario. Un ejecutable de unos 230 KB instala lo necesario la primera vez y no requiere permisos de administrador.

| Dato | Valor |
| --- | --- |
| Nombre | Keyven (inicialmente «Piano Guía») |
| Versión | 1.4.0 |
| Plataforma | Windows 10 u 11 de 64 bits, con Chrome o Edge |
| Lenguajes | Python, JavaScript, HTML y CSS, C# |
| Tamaño del código | Unas 13.000 líneas en 53 ficheros (programa, pruebas y estilos) |
| Pruebas automáticas | 73 en Python y 55 en JavaScript |
| Primera instalación | Unos 600 MB de descarga; 2 min 19 s en la prueba realizada |
| Repositorio | [github.com/Roalvo15-YT/Keyven](https://github.com/Roalvo15-YT/Keyven) |
| Licencia | MIT |

## 2. Introducción: motivación, objetivos y alcance

El proyecto nació para aprender a tocar canciones concretas sin depender de partituras ni de lecciones ya preparadas. La petición original fue conectar un teclado MIDI al PC, darle un vídeo de YouTube y que el programa indicara qué tecla pulsar.

### 2.1 Objetivo general

Obtener, a partir de un enlace, una guía de práctica sincronizada con el audio y verificada con el teclado del usuario.

### 2.2 Objetivos específicos

- Transcribir automáticamente el audio de piano a notas con su instante, duración e intensidad.
- Guiar la interpretación en pantalla y comprobar por MIDI cada tecla pulsada.
- Enseñar una canción por partes, hasta poder tocarla entera.
- Ofrecer una partitura para piano imprimible de cada canción.
- Funcionar en cualquier PC con Windows, con o sin tarjeta gráfica compatible.
- Poder instalarse, usarse y desinstalarse sin conocimientos técnicos.
- Presentar una interfaz sobria, en español, con iconos vectoriales y sin emojis.

### 2.3 Alcance

| Dentro del alcance | Fuera del alcance |
| --- | --- |
| Piano solo: tutoriales tipo Synthesia y arreglos a piano | Separar el piano de voz, batería u otros instrumentos |
| Vídeos de YouTube de hasta 20 minutos que no sean en directo | Otras plataformas o ficheros de audio locales |
| Uso local en un solo PC y un solo usuario | Cuentas, servidor en la nube o sincronización |
| Windows 10 u 11 de 64 bits | macOS, Linux o móviles |
| Reparto y digitación orientativos | Comprobar con qué dedo se toca: el MIDI no lo dice |

## 3. Requisitos

Los requisitos se fueron fijando por iteraciones a partir de las peticiones del usuario; todos los de esta lista están implementados en la versión 1.4.0.

### 3.1 Funcionales

| Código | Requisito |
| --- | --- |
| RF-01 | Añadir una canción pegando un enlace de YouTube |
| RF-02 | Transcribir el audio a notas y mostrar el avance por fases |
| RF-03 | Practicar con notas que caen sobre un teclado, en cuatro modos |
| RF-04 | Leer el teclado MIDI y, sin él, permitir ratón o teclado del PC |
| RF-05 | Practicar una mano o las dos, en versión completa o sencilla |
| RF-06 | Cambiar la velocidad y repetir un tramo entre dos marcas |
| RF-07 | Gestionar la biblioteca: carpetas, búsqueda, nombre, traslado y borrado |
| RF-08 | Generar la partitura, ajustarla y guardarla en PDF |
| RF-09 | Configurar estilo, tamaño de cada pestaña y opciones técnicas |
| RF-10 | Elegir entre varios tipos de piano sintetizado |
| RF-11 | Convertir con la tarjeta gráfica o con el procesador |
| RF-12 | Ejecutarse en segundo plano y cerrar a la vez programa y pestaña |
| RF-13 | Instalarse solo desde un único ejecutable |
| RF-14 | Desinstalarse, conservando las canciones si se desea |
| RF-15 | Aprender una canción con un entrenamiento guiado por fragmentos y guardar el avance |
| RF-16 | Usar las manos y, si se ven bien, las notas que muestra el vídeo; si no, reconocerlas del audio y repartirlas automáticamente |
| RF-17 | Corregir a mano qué mano toca cada nota de una canción convertida |
| RF-18 | Enseñar en la práctica, con dos manos translúcidas, qué dedo va en cada tecla |
| RF-19 | Seguir la canción en la práctica sobre la partitura, con lo que toca resaltado |

### 3.2 No funcionales

| Código | Requisito |
| --- | --- |
| RNF-01 | Procesamiento local: el audio, las notas y lo que se toca no salen del equipo |
| RNF-02 | Instalación sin permisos de administrador ni programas previos |
| RNF-03 | Funcionar en equipos sin tarjeta gráfica compatible |
| RNF-04 | Interfaz en español, con iconos vectoriales y sin emojis |
| RNF-05 | No perder canciones al actualizar ni ante un fallo a mitad de escritura |
| RNF-06 | Ocupar un espacio asumible: unos 2 GB instalado |

## 4. Arquitectura general

Keyven tiene tres piezas en el mismo ordenador: un ejecutable, un servidor local en Python y una página web. El navegador pone el MIDI, el dibujo y el sonido; Python pone la inteligencia artificial y los ficheros.

![Arquitectura de Keyven: todo el trabajo ocurre en el PC del usuario](img/arquitectura.png)

### 4.1 Decisiones de diseño

| Decisión | Motivo |
| --- | --- |
| Interfaz en el navegador | Chrome y Edge ofrecen MIDI, lienzo gráfico y síntesis de audio sin instalar nada |
| Servidor en Python | Las librerías de transcripción y de descarga existen en Python |
| HTTP solo en el propio equipo | Separa interfaz y motor sin exponer nada a la red |
| Sin marcos ni paquetes en la interfaz | La página se sirve tal cual, sin paso de compilación |
| Ejecutable en C# | El compilador viene con Windows; el resultado es un fichero de unos 230 KB |
| Datos fuera del programa | El código se puede actualizar o quitar sin tocar las canciones |

### 4.2 Componentes

| Componente | Tecnología | Ficheros principales | Líneas |
| --- | --- | --- | --- |
| Lanzador e instalador | C# 5 | `lanzador/PianoGuia.cs`, `lanzador/Instalador.cs` | 797 |
| Servidor y motor | Python 3.13 | 11 módulos en la raíz | 3.270 |
| Interfaz web | JavaScript, HTML, CSS | `web/` | 6.715 |
| Pruebas | unittest y node:test | `pruebas/` | 1.633 |
| Construcción y fuente tipográfica | PowerShell y Python | `construir.ps1`, `fuente/`, `requirements.txt` | 558 |

## 5. Tecnologías y dependencias

La parte pesada es Python con PyTorch y ONNX Runtime; la interfaz no usa ninguna librería externa. Las versiones de Python están fijadas salvo la del descargador de YouTube, que debe ir al día.

| Capa | Componente | Versión | Función |
| --- | --- | --- | --- |
| Ejecutable | C# con el compilador de .NET Framework 4 | C# 5 | Instalar, arrancar y vigilar |
| Instalación | [uv](https://github.com/astral-sh/uv) | 0.14.0 | Descargar Python y las librerías |
| Lenguaje | Python | 3.13 | Servidor y motor |
| Modelo | [Transcripción de piano de ByteDance](https://zenodo.org/records/4034264) (Qiuqiang Kong) | 165 MB, CC BY 4.0 | Audio a notas, con pedal |
| Modelo | piano\_transcription\_inference y torchlibrosa | 0.0.6 y 0.1.0 | Ejecutar el modelo |
| Cálculo | PyTorch (variante de procesador) | 2.14.1 | Motor del modelo y exportación |
| Cálculo | ONNX y onnxruntime-directml | 1.24.0 y 1.24.4 | Gráficas AMD, Intel y NVIDIA |
| Audio | librosa, numpy, scipy, numba | 1.1.0, 2.5.5, 1.18.1, 0.68.1 | Tratamiento de la señal |
| Audio | imageio-ffmpeg | 0.8.2 | FFmpeg incluido si el PC no tiene |
| Descarga | yt-dlp con Deno | sin fijar (2026.12.12 en la prueba) | Obtener el audio de YouTube |
| MIDI | mido | 1.3.3 | Guardar `notas.mid` |
| Partitura | [Verovio](https://www.verovio.org) | 6.5.0 | Dibujar MusicXML como SVG |
| Interfaz | Web MIDI, Web Audio, Canvas 2D, módulos ES | nativas del navegador | Práctica, sonido y dibujo |
| Iconos | [Lucide](https://lucide.dev) | licencia ISC | Iconos vectoriales |

## 6. Del vídeo a las notas

Cada enlace pasa por una cola que procesa un vídeo cada vez y publica su fase, para que la pantalla muestre el avance. Una canción ya convertida no se repite: se abre directamente.

### 6.1 Fases del trabajo

| Estado | Qué ocurre | Resultado |
| --- | --- | --- |
| `en_cola` | Espera a que termine la conversión anterior | Petición registrada |
| `descargando` | yt-dlp baja solo el audio e informa del porcentaje | Fichero temporal `fuente.*` |
| `preparando` | FFmpeg deja un M4A y lo decodifica a mono de 16 kHz; se carga el modelo | `audio.m4a` y la señal en memoria |
| `transcribiendo` | La red recorre el audio en tramos de 10 s solapados a la mitad | Avance por tramo |
| `anotando` | La salida de la red se convierte en notas | `notas.json` y `notas.mid` |
| `manos` | Se termina de mirar la imagen y se toman de ella las manos y, si se puede, las notas (apartado 6.6) | `mv` en cada nota y `notas_audio.json` |
| `partitura` | Se calcula la partitura; si falla, la canción vale igual | `partitura.musicxml` |
| `listo` o `error` | Fin del trabajo | Canción en la biblioteca o mensaje para el usuario |

### 6.2 Validación del enlace

Se aceptan direcciones de `youtube.com` y `youtu.be` (también `www`, `m` y `music`) con formato `watch`, `shorts`, `embed` o `live`. Solo se conserva el identificador de 11 caracteres, y con él se reconstruye la dirección. Así el programa nunca abre una URL arbitraria.

### 6.3 Descarga

- Formato preferido: audio M4A; si no existe, el mejor audio disponible.
- Se rechazan las emisiones en directo y los vídeos de más de 20 minutos.
- YouTube exige ejecutar JavaScript: sirve Node.js o el Deno que instala Keyven.
- Si el servidor de vídeo principal no responde en 5 segundos, se prueba con los de reserva que indica la propia dirección.

### 6.4 Formato de una nota

Cada nota guarda cuatro valores, ordenados por instante y altura. `meta.json` se escribe en último lugar y marca que la canción está completa.

```json
{"p": 60, "t": 12.483, "d": 0.412, "v": 78}
```

`p` es el número MIDI (60 es el Do central), `t` el inicio en segundos, `d` la duración y `v` la fuerza de la pulsación.

### 6.5 Depuración antes de practicar

Al reconocerlas, el modelo añade notas que nadie toca, sobre todo con pedal, así que el motor las repasa antes de guardarlas. Cada nota se queda según lo seguro que esté el modelo de su ataque y la fuerza que tiene frente a las demás; si duda de toda la canción, el listón baja para no llevarse notas buenas. Además, cada mano suelta sus teclas cuando toca lo siguiente, porque con el pedal pisado el modelo las daba por pulsadas hasta que se levantaba. Medido con las notas leídas del vídeo de seis tutoriales, se va cerca del 40 % de las notas inventadas a cambio de menos del 1 % de las buenas, y en las canciones donde más se acumulaban se pasa de unas ocho teclas a la vez a unas tres. Las canciones convertidas antes no cambian hasta que se vuelven a convertir.

1. **Limpieza:** se descartan notas de menos de 30 ms o con fuerza menor de 15. Se unen las que el modelo parte en dos.
2. **Manos:** si se han leído en el vídeo (apartado 6.6), esas mandan. El audio no dice qué mano toca cada nota, así que en los demás casos se estima. En cada acorde se prueban todos los cortes (lo grave a la izquierda, lo agudo a la derecha) y se conservan los 32 repartos que menos esfuerzo piden en toda la canción. Penalizan los saltos rápidos, abrir la mano más de una octava, tocar con una mano que mantiene otra tecla, cruzar las manos y alejarse de su lado del teclado; una mano alcanza diez semitonos sin tener que moverse, una nota suelta pegada a la anterior tiende a seguir en la misma mano y lo muy grave es de la izquierda. Un acorde medio-grave tras un bajo se asigna a la izquierda y, si son dos notas, al menos la de abajo. Los pesos se han ajustado comparando con los colores de seis vídeos tutoriales, donde acierta alrededor del 96 % de las notas; en canciones que no se usaron para ajustarlo es de esperar algo menos.
3. **Nivel sencillo:** una nota por mano, sin ataques a menos de 0,2 segundos.
4. **Tamaño del teclado:** las notas que no caben cambian de octava. La canción entera solo se desplaza si así cabe más de un 5 % adicional.

### 6.6 Manos y notas leídas del vídeo

Muchos tutoriales pintan cada mano de un color. `manos_video.py` lo lee así:

1. **Imagen:** se descarga aparte, a 480p como mucho y sin sonido, y se borra al terminar.
2. **Teclado:** en la mediana de unas decenas de fotogramas (lo que se mueve desaparece) se busca el dibujo de las teclas negras, en grupos de dos y de tres.
3. **Color:** en cada fotograma se mira cada tecla y, por separado, las barras que caen sobre ella a tres alturas, porque en algunos vídeos las teclas brillan en blanco y solo las barras conservan el color.
4. **Casar:** se buscan la octava y el desfase que hacen coincidir más encendidos con las notas reconocidas.
5. **Aceptar o no:** hace falta ver al menos el 60 % de las notas, dos colores separados que expliquen el 90 %, que uno suene más grave y que ambos suenen a la vez. Si no, se usa el reparto automático. Las notas que el vídeo no enseña toman la mano que toca más cerca.

**Las notas.** El reconocimiento del audio inventa algunas notas, sobre todo armónicos una octava por encima, y la canción sonaba a algo distinto de lo que enseñaba el tutorial. Cuando las barras que caen se ven limpias, la canción sale de ellas:

1. **Barras:** en una fila 70 píxeles por encima del teclado se miran tres puntos de cada tecla, dos junto a los bordes y uno en el centro. Sabiendo a qué velocidad caen, las franjas de fotogramas seguidos se cosen en una sola imagen con resolución de píxel, que separa las repeticiones pegadas y no se deja engañar por las letras escritas sobre las barras.
2. **Casar:** se buscan la octava y el desfase, y se corrige por tramos la deriva entre imagen y sonido.
3. **Aceptar o no:** el 93 % de las barras tiene que oírse en el audio (ellas o un armónico suyo) y cubrir el 85 % de sus notas, o bien el 85 % y el 97 %. También hacen falta los dos colores de las manos. Si no, la canción sigue con las notas del audio.
4. **Resultado:** la tecla, la duración y la mano salen de la barra; el momento exacto y la fuerza, del audio cuando coinciden. Donde el vídeo deja de enseñar las notas (una pantalla final, por ejemplo) se conservan las del audio. Las del audio se guardan en `notas_audio.json` para poder volver a ellas.

La imagen se procesa en otro hilo mientras se reconocen las notas, siempre con el procesador: a 480p descodificar con la tarjeta gráfica resultó entre cuatro y ocho veces más lento (1,1 s frente a 4-9 s en un vídeo de la biblioteca de prueba). La gráfica queda para el modelo.

Se probó con 19 vídeos: en los 10 con dos colores por mano se leyeron, y los 9 restantes (un solo color, sin teclado, degradados o parejas de colores que cambian) se rechazaron. En los 6 en los que se habían medido las manos a mano, coincide en el 100 % de las notas comparadas, frente al 92-100 % del reparto automático.

Con esos mismos 19 vídeos, en 6 la canción sigue las notas del vídeo, en 4 se leen solo las manos y los otros 9 quedan igual. Como comprobación aparte se mira si la tecla dibujada en el teclado se enciende al empezar cada nota: en las 6 canciones pasa del 63-99 % de las notas del audio al 94-100 % de las del vídeo (en la que motivó el cambio, del 92 % al 100 %).

### 6.7 Manos corregidas a mano

La pestaña **Editor** muestra la canción en vertical, con las notas del color de su mano sobre un teclado, y permite cambiarlas una a una o por recuadros, escuchando el audio original. Las elecciones se guardan en `reparto.json` como `[tecla, inicio, mano]`, aparte de `notas.json`. Al leer la canción se apunta en cada nota (`me`) casando la tecla y el inicio con un margen de 60 ms, de modo que no se pierden aunque las notas pasen a ser las del vídeo o las del audio.

Al repartir manda, por este orden, la mano elegida en el editor, la vista en el vídeo (`mv`) y la calculada. Al guardar se rehace la partitura y el avance del entrenamiento se lleva al plan nuevo: un paso superado lo sigue estando en su mismo trozo, y los que antes no existían quedan por hacer.

## 7. Aceleración por hardware

La aplicación detecta la tarjeta gráfica y la usa por defecto; si algo falla, baja al siguiente motor sin que la conversión se pierda. El resultado musical es el mismo en todos.

![Selección del motor de conversión: cuatro niveles](img/motores.png)

En pantalla se indica con qué se está convirtiendo, y si la gráfica ha fallado se avisa junto al nombre del motor de reserva.

### 7.1 Detección de la tarjeta

`equipo.py` pregunta a DirectX (DXGI) mediante `ctypes`, sin cargar PyTorch. Descarta los adaptadores por software y ordena primero las NVIDIA y después por memoria dedicada.

### 7.2 Exportación a ONNX

Para DirectML y para ONNX en el procesador, el modelo de PyTorch se convierte una sola vez (opset 17). El resultado, `piano_transcription.onnx`, ocupa 147 MB y queda guardado junto al original.

DirectML exige desactivar el patrón de memoria y ejecutar en serie. Como ONNX Runtime puede pasar al procesador sin avisar, el programa lo comprueba y lo trata como fallo.

### 7.3 Tiempos medidos

Segundos por cada minuto de música en el equipo de desarrollo: Ryzen 5 7535HS, NVIDIA RTX 2050 y Radeon integrada.

![Segundos por minuto de música según el motor](img/tiempos.png)

CUDA va primero porque se prepara antes (unos 4 s frente a 17 s), aunque por minuto de música DirectML fue más rápido.

En una instalación nueva, la primera conversión de 9,5 s de audio tardó 67 s, porque incluye exportar el modelo. Al volver a abrir el programa, la misma tardó 26,5 s con la carga incluida.

La versión pública instala PyTorch sin CUDA para no descargar varios gigabytes. En ella las tarjetas NVIDIA trabajan por DirectML, que en estas medidas no fue más lento.

## 8. Generación de partituras

El audio no dice ni el compás ni las figuras, así que `partitura.py` los estima a partir de los instantes de las notas. Por eso la pantalla permite corregir lo que la estimación puede fallar.

### 8.1 Proceso

1. **Limpieza y manos:** las mismas reglas que en la práctica (apartado 6.5), reescritas en Python.
2. **Golpes:** cada ataque recibe un peso según su fuerza; los graves pesan un 50 % más.
3. **Duración del pulso:** se busca la separación que más se repite entre ataques, con preferencia por velocidades en torno a 100 pulsos por minuto.
4. **Seguimiento del pulso:** programación dinámica que sigue los cambios suaves de velocidad del intérprete. Cada pulso se ajusta a un ataque a menos de 50 ms.
5. **Figuras:** los instantes se redondean a semicorcheas.
6. **Compás:** 4/4, salvo que el acento se repita claramente cada tres pulsos (3/4).
7. **Primer tiempo:** el pulso donde más se concentran los acentos.
8. **Tonalidad:** correlación con los perfiles de Krumhansl para las 24 tonalidades.
9. **Escritura:** dos pentagramas, ligaduras entre compases, barras de corcheas y alteraciones según la armadura, en MusicXML 4.0.

### 8.2 Opciones del usuario

| Opción | Valores | Efecto |
| --- | --- | --- |
| Compás | Automático, 2/4, 3/4, 4/4 | Reagrupa las notas en compases |
| Figuras | Normal, el doble de largas, la mitad | Cambia la velocidad del pulso estimado |
| Versión | Completa, sencilla | La sencilla deja una nota por mano, con el mismo pulso y tonalidad |

Las opciones se guardan en el `meta.json` de cada canción.

### 8.3 Dibujo y PDF

Verovio dibuja una imagen SVG por página A4. El PDF lo genera Edge o Chrome en modo sin ventana y con un perfil temporal propio, para que funcione aunque el navegador esté abierto.

Dos ajustes evitan fallos de Verovio: solo se dibuja una partitura a la vez y la ruta de sus tipos de letra se indica en cada dibujo. El fichero `partitura.musicxml` se puede abrir en MuseScore para corregirlo a mano.

### 8.4 La partitura que se sigue en la práctica

Añadida en la versión 1.4.0. La práctica manda al programa las notas tal como se van a tocar (con su octava, nivel y manos) y `grabado.py` devuelve un dibujo de un solo renglón.

- **Mismos compases:** el pulso, el compás y el principio se calculan con la canción entera, como en la pestaña Partitura, aunque se escriban menos notas o en otra octava.
- **Reconocer cada nota:** cada una lleva un nombre propio en el dibujo, y las ligadas comparten su principio, así que se encienden juntas.
- **Avance:** `seguimiento.js` mide dónde queda cada nota y desplaza el renglón entre una y otra al ritmo de la canción. La clave y la armadura quedan fijas a la izquierda.
- **Seguridad:** el dibujo no lleva el título ni ningún otro texto escrito por terceros.

## 9. Servidor local y API

`servidor.py` usa solo la biblioteca estándar de Python y escucha en `127.0.0.1:8765`. Atiende cada petición en un hilo y convierte los vídeos en otro aparte.

### 9.1 Rutas

| Método y ruta | Función |
| --- | --- |
| `GET /api/canciones` | Lista de canciones, de la más reciente a la más antigua |
| `GET /api/biblioteca` | Carpetas y canciones |
| `GET /api/canciones/{id}` | Datos y notas de una canción |
| `GET /api/canciones/{id}/audio` | Audio, por rangos para poder saltar |
| `GET /api/canciones/{id}/partitura` y `partitura.pdf` | Páginas SVG o PDF |
| `POST /api/seguimiento/{id}` | Partitura en un renglón de las notas que se practican: `{notas: [[tecla, inicio, duración, mano]]}` |
| `GET /api/trabajos/{id}` | Fase y avance de una conversión |
| `POST /api/manos/{id}` | Encola la lectura de las manos del vídeo de una canción ya convertida |
| `DELETE /api/manos/{id}` | Vuelve al reparto automático |
| `PATCH /api/reparto/{id}` | Guarda las manos elegidas en el editor: `{cambios: [[tecla, inicio, mano]]}` |
| `DELETE /api/reparto/{id}` | Olvida las manos elegidas |
| `GET /api/sistema` | Gráfica, versiones, espacio y registro |
| `GET /api/salida` | Espera larga con la que la página sabe si debe cerrarse |
| `POST /api/canciones` | Encola un enlace: `{url, dispositivo}` |
| `PATCH /api/canciones/{id}` | Cambia título, carpeta, opciones de partitura o avance del entrenamiento |
| `DELETE /api/canciones/{id}` | Borra la canción |
| `POST`, `PATCH`, `DELETE /api/carpetas` | Crea, renombra o borra carpetas |
| `POST /api/sistema/carpeta` | Abre la carpeta de datos |
| `POST /api/salir` | Avisa a las páginas de que se cierra |
| `POST /api/desinstalar` | Desinstala: `{confirmar, conservar}` |

Los errores se devuelven como `{"error": "..."}` con un mensaje en español que se muestra tal cual.

### 9.2 Saber si la página sigue abierta

Cada pestaña mantiene una petición a `/api/salida` que el servidor contesta a los 20 segundos o al salir. Si el navegador corta la conexión y no queda ninguna, el programa espera 6 segundos, por si era una recarga, y se apaga. Si hay una canción convirtiéndose, aguarda a que termine.

## 10. Datos y persistencia

Todo lo que crea Keyven vive en `%USERPROFILE%\.pianoguia`, salvo el icono del escritorio y los ajustes del navegador. No se usa base de datos: cada canción es una carpeta con ficheros legibles.

```text
.pianoguia\
  app\            programa extraído del ejecutable (version.txt)
  python\         Python propio de Keyven
  venv\           librerías
  herramientas\   uv.exe
  modelos\        piano_transcription.pth y .onnx
  canciones\<id>\ audio.m4a, notas.json, notas.mid,
                  partitura.musicxml, meta.json, notas_audio.json,
                  reparto.json
  cache\          cachés del descargador y de Deno
  carpetas.json   carpetas de la biblioteca
  instalado.txt   marca de instalación completa
  instalacion.txt, registro.txt
  Keyven.exe      copia para reinstalar
```

| Fichero | Contenido |
| --- | --- |
| `meta.json` | `id`, `titulo`, `duracion`, `fecha` y, opcionales, `carpeta`, `partitura`, `progreso`, `manos` y `notas_del_video` |
| `notas.json` | Lista de `{p, t, d, v}`; `mv` si la mano se ha visto en el vídeo |
| `notas_audio.json` | Solo si las notas son las del vídeo: las reconocidas en el audio |
| `reparto.json` | Solo si se han corregido manos en el editor: lista de `[tecla, inicio, mano]` |
| `carpetas.json` | Lista de `{id, nombre}` |
| Navegador (`localStorage`) | Ajustes (`pianoguia`) y última canción (`pianoguia-ultima`) |

Los cambios se escriben en un fichero temporal que sustituye al original de una vez. Si `carpetas.json` está estropeado, se aparta como `carpetas.roto` en lugar de sobrescribirlo.

Los identificadores internos conservan el nombre antiguo, «pianoguia», para no perder datos al cambiar el nombre a Keyven.

## 11. Interfaz web

La interfaz es una sola página con seis pantallas, escrita en JavaScript sin marcos ni librerías. Sigue una estética sobria, con iconos vectoriales y una portada inspirada en las páginas de lanzamiento de videojuegos.

Para el desarrollo del frontend se ha usado Claude, el asistente de inteligencia artificial de Anthropic.

### 11.1 Pantallas

| Pantalla | Contenido |
| --- | --- |
| Inicio | Portada animada, carrusel de hasta 24 canciones, demostración, cuatro formas de practicar y guía en tres pasos |
| Biblioteca | Carpetas laterales, alta por enlace, búsqueda, orden y acciones por canción; admite arrastrar a carpetas |
| Práctica | Selector de canción, indicación de la siguiente nota, lienzo con las manos guía (con las notas que caen o con la partitura encima), transporte, bucle A/B y controles; en el entrenamiento, la lección, el mapa de fragmentos y la tarjeta de resultado |
| Editor | Selector de canción, notas en vertical con el color de cada mano, selección por clic o recuadro, deshacer y rehacer, audio original y guardado |
| Partitura | Vista de las páginas, ajustes de compás, figuras y versión, y descarga en PDF |
| Ajustes | Tres apartados: estilo, interfaz y técnico |

Las carátulas y la portada se dibujan en lienzo a partir de las notas de cada canción: la aplicación no incluye imágenes.

### 11.2 Ajustes disponibles

| Apartado | Opciones |
| --- | --- |
| Estilo | Tema oscuro, medianoche o claro; color de acento; color de cada mano; portada (atardecer, océano, bosque, nocturno); forma de las notas |
| Interfaz | Tamaño de cada pestaña y de la barra (80 a 150 %); pantalla de arranque; animaciones; nombres de notas y teclas; manos guía; seguir con notas que caen o partitura; segundos de anticipación; altura del teclado; marcador |
| Técnico | Gráfica o procesador; entrada y canal MIDI; octava; tamaño del teclado; volúmenes; margen de acierto; compensación de retraso; datos del sistema, carpeta, registro y desinstalación |

Tamaños de fábrica: inicio 130 %, biblioteca 115 %, práctica 100 %, editor 100 %, partitura 100 %, ajustes 130 % y barra superior 130 %. Los ajustes se guardan en el navegador y, al leerlos, solo se aceptan valores válidos.

### 11.3 Módulos

| Módulo | Responsabilidad |
| --- | --- |
| `app.js` | Navegación, reloj de la canción, práctica, MIDI y dibujo |
| `logica.js` | Lógica musical sin pantalla: manos, limpieza, rango, filtros |
| `digitacion.js` | Manos guía: qué dedo toca cada nota y cómo está cada mano en cada momento |
| `anatomia.js` | Manos guía: el esqueleto de la mano y hasta dónde llega cada dedo |
| `fantasma.js` | Manos guía: dibujo de la silueta translúcida |
| `seguimiento.js` | La partitura que se sigue: avance y resaltado |
| `entrenamiento.js` y `entrenador.js` | Entrenamiento: corte en fragmentos, evaluación y lección en pantalla |
| `editor.js` | Editor de manos: dibujo, selección, historial y guardado |
| `sonido.js` | Síntesis de los pianos |
| `config.js` | Ajustes, temas y tamaños |
| `inicio.js` y `conversion.js` | Menú de inicio y animación de progreso |
| `gestor.js`, `partitura.js`, `panel.js`, `ui.js` | Biblioteca, partitura, ajustes y diálogos comunes |

La animación de conversión es un teclado que se enciende según el avance real. Cada fase ocupa una parte del total: descarga 25 %, carga del modelo 5 % y reconocimiento 66 %.

El nombre de la portada usa **Keyven**, una fuente propia con motivos de notación musical, generada por `fuente/crear_fuente.py`.

## 12. MIDI, sonido y modo de práctica

La práctica compara en tiempo real las teclas pulsadas con las notas de la canción. El margen de acierto es de 250 ms y se puede ajustar entre 80 y 500 ms.

### 12.1 Modos

| Modo | Comportamiento | Marcador |
| --- | --- | --- |
| Esperar a que pulse | La canción se detiene en cada acorde hasta que se pulsan todas sus notas | Aciertos y teclas erróneas |
| Tocar a ritmo | La canción avanza sola; cuenta la nota pulsada dentro del margen | Aciertos, errores y notas perdidas |
| Solo escuchar | El ordenador toca las dos manos | No hay |
| Entrenamiento paso a paso | Lección por fragmentos que combina los otros tres (apartado 12.4) | Aciertos de cada intento |

En el modo de espera, una pulsación vale si la tecla sigue abajo desde hace menos de 2 segundos, o si se pulsó hace menos de 0,6 segundos y ya se soltó. Cada pulsación se usa una sola vez, así que repetir una nota exige volver a pulsarla.

### 12.2 Entrada

- **Web MIDI:** detecta el teclado al conectarlo, permite elegir entrada y canal, desplazar octavas y respeta el pedal de sostenido.
- **Detección del tamaño:** se toca la tecla más grave y la más aguda. El programa adapta a ese rango la canción y el dibujo.
- **Sin teclado:** las teclas `A W S E D F T G Y H U J K` del PC hacen de piano, `Z` y `X` cambian de octava y la barra espaciadora pausa. También se puede hacer clic en las teclas.

### 12.3 Sonido

Se puede oír el piano del PC, el audio original del vídeo o nada. El audio original acompaña la velocidad elegida (25 a 150 %) y marca el reloj mientras suena.

Los pianos se sintetizan con Web Audio, sin descargar muestras: clásico, de cola, suave, de taberna, eléctrico (por modulación de frecuencia), clavecín y de juguete.

Por encima del Do5 cada nota suena más floja, más corta y con menos armónicos, y se añade el golpe del macillo. Así se corrigió un sonido agudo estridente y artificial.

### 12.4 Entrenamiento paso a paso

Añadido en la versión 1.1.0, enseña una canción por partes hasta poder tocarla entera. Se elige como modo en **Práctica** o con **Aprender la canción** en el menú de inicio.

La canción se corta en fragmentos de unos 6 a 12 segundos, con 48 acordes como máximo. Entre los cortes posibles se prefiere la pausa o el silencio más largo. Se calculan con todas las notas, así que son los mismos en los dos niveles.

| Paso | Cómo avanza la canción | Se supera con |
| --- | --- | --- |
| Escuchar | Suena sola | Oírlo entero |
| Derecha | Espera en cada nota | 90 % de aciertos |
| Izquierda | Espera en cada nota | 90 % de aciertos |
| Las dos | Espera en cada nota | 90 % de aciertos |
| Despacio | No espera, al 60 % | 80 % de aciertos |
| A su ritmo | No espera, al 100 % | 80 % de aciertos |

Un fragmento tocado con una sola mano omite los pasos que sobran. Desde el segundo, cada fragmento se une con el anterior: las dos manos, despacio y a su ritmo. Al final se toca la canción entera con esos tres pasos.

### 12.5 Evaluación y progreso del entrenamiento

- **Precisión:** aciertos entre aciertos más fallos. También aprueba un único fallo si hubo al menos tres aciertos.
- **Velocidad:** tras dos intentos fallidos seguidos baja 10 puntos, hasta un mínimo del 40 %. Al aprobar sube 20; el paso solo cuenta a la velocidad pedida.
- **Manos en el teclado:** la tarjeta de resultado sigue sola a los 3 segundos. **Pausa** o `Esc` la detienen; `Intro` o la barra espaciadora continúan ya.
- **Libertad:** se puede repetir, saltar un paso o ir a cualquier fragmento desde un mapa que muestra lo aprendido.

El avance se guarda en el campo `progreso` de `meta.json`: una cadena de unos y ceros por nivel, con un carácter por paso. El servidor solo acepta los dos niveles conocidos y cadenas de hasta 4.000 caracteres.

La lógica está en `entrenamiento.js`, sin pantalla y con pruebas propias; `entrenador.js` se ocupa de lo que se ve.

### 12.6 Manos guía

Añadidas en la versión 1.3.0, son dos siluetas translúcidas sobre el teclado que enseñan cómo colocarse. Cada mano llega a su sitio antes de la nota; el dedo que toca se llena del color de la mano y pasa a verde al acertar. Se quitan con una casilla de la Práctica o en Ajustes.

- **Digitación:** `digitacion.js` elige los dedos mirando la canción entera, por programación dinámica: puntúa lo forzado de cada acorde y lo que cuesta pasar al siguiente, con el paso del pulgar en las escalas. Es una sugerencia, no la de una partitura.
- **Forma:** `anatomia.js` es un esqueleto de huesos de longitud fija. Para llegar lejos los dedos solo giran en los nudillos, sobre todo el pulgar y el meñique, hasta una novena.
- **Notas que no se alcanzan:** si la mano tiene que irse a más de una novena, o ese dedo hace falta en otra tecla, suelta la nota; en un piano la sostendría el pedal.
- **Dibujo:** `fantasma.js` traza cada mano de un solo contorno. Para las palmas la práctica deja una banda libre debajo del teclado.

## 13. Ejecutable, instalación y desinstalación

Keyven se reparte como un único `Keyven.exe` de unos 230 KB, que lleva dentro el programa y descarga el resto. No pide permisos de administrador.

### 13.1 Construcción

`construir.ps1` usa solo lo que ya trae Windows:

1. Empaqueta los `.py`, `requirements.txt` y `web/` en `app.zip`. Usa una fecha fija, así su huella solo cambia si cambia el código.
2. Dibuja el icono a partir de `favicon.svg` en seis tamaños.
3. Compila `PianoGuia.cs` e `Instalador.cs` con el compilador de C# de Windows e incluye el zip y el icono.

### 13.2 Qué hace al abrirlo

1. Si Keyven ya está en marcha, solo abre la página.
2. Extrae el programa en `app\`. Nunca sustituye una versión más nueva por una anterior.
3. Reconoce una instalación previa si sus librerías cargan.
4. Si falta algo, muestra la ventana de instalación y no descarga nada hasta pulsar «Instalar».
5. Deja una copia de sí mismo en el escritorio y en la carpeta de datos.

La ventana avisa si falta Microsoft Visual C++ o si quedan menos de 3 GB libres. Ante un fallo ofrece reintentar y guarda el detalle en `instalacion.txt`.

### 13.3 Pasos de la instalación

![Tiempos de una instalación limpia, paso a paso](img/instalacion.png)

Si se interrumpe, al volver a abrirlo solo se descarga lo que falta. Al terminar se comprueba que las librerías cargan y se anota en `instalado.txt` una huella de las dependencias.

Python y las librerías quedan dentro de la carpeta de datos, sin registrarse en Windows ni tocar otro Python del equipo.

### 13.4 Icono junto al reloj

| Opción | Efecto |
| --- | --- |
| Abrir Keyven (o doble clic) | Muestra la página en Chrome o Edge |
| Actualizar descargas de YouTube | Pone al día yt-dlp y Deno; se aplica al volver a abrir |
| Salir | Cierra el servidor y la pestaña del navegador |

El programa vigila el servidor dos veces por segundo. Si se detiene al cerrar la pestaña, sale; si falla, muestra un aviso y revisa la instalación la próxima vez.

### 13.5 Desinstalación

Se inicia en Ajustes y pregunta si se quieren conservar las canciones. Una copia temporal de `desinstalar.py` borra los ficheros cuando el programa se ha cerrado.

- Solo borra lo que Keyven creó; lo demás se respeta y se informa.
- Si algo está en uso, insiste durante 90 segundos.
- Al conservar, quedan las canciones, las carpetas, los ajustes del navegador y una copia del ejecutable.
- Al borrar todo, se eliminan también el modelo y los ajustes.

## 14. Seguridad y privacidad

Keyven no usa cuentas ni recoge datos, y su servidor solo es accesible desde el propio equipo. Sí se conecta a internet para instalarse, descargar el audio pedido y actualizar el descargador.

### 14.1 Protecciones del servidor

| Riesgo | Medida |
| --- | --- |
| Acceso desde la red | Solo escucha en `127.0.0.1` |
| Una web ajena que apunte su dominio a este PC (*DNS rebinding*) | Toda petición debe llevar `localhost` o `127.0.0.1` como `Host` |
| Una web ajena que intente borrar o desinstalar | Se comprueba `Origin` y se exige JSON; desinstalar pide además confirmación |
| Peticiones enormes | Cuerpo limitado a 10.000 bytes (1 MB solo para guardar las manos del editor) |
| Leer ficheros del equipo | Solo se sirven ficheros de `web/`; los identificadores de canción se validan |
| Direcciones arbitrarias | Solo enlaces de YouTube, reconstruidos a partir del identificador |

### 14.2 Integridad de lo que se instala

- `uv` se comprueba con su huella SHA-256, fijada en el ejecutable.
- El modelo se comprueba con el MD5 que publica Zenodo, lo que detecta descargas dañadas.
- Las librerías llegan por HTTPS de PyPI y PyTorch, con versiones fijadas salvo yt-dlp.
- Al extraer el programa se rechaza cualquier ruta que se salga de su carpeta.
- El desinstalador solo borra nombres conocidos y no sigue enlaces hacia otras carpetas.

### 14.3 Riesgos que se aceptan

- El ejecutable no está firmado, así que Windows puede mostrar un aviso de SmartScreen.
- Cualquier programa que ya se ejecute en el PC puede hablar con el servidor, que no pide contraseña.
- yt-dlp no tiene versión fija: es necesario para seguir funcionando cuando YouTube cambia.

Descargar vídeos puede estar limitado por las condiciones de YouTube y los derechos de autor. El uso previsto es el estudio personal.

## 15. Pruebas y resultados

Las 128 pruebas automáticas pasan (73 en Python y 55 en JavaScript). La instalación desde cero se ensayó, con la versión 1.0.0, en un equipo limpio simulado.

### 15.1 Pruebas automáticas

| Fichero | Pruebas | Qué comprueba |
| --- | --- | --- |
| `prueba_servidor.py` | 45 | Enlaces, API, seguridad, cierre, elección de motor, biblioteca, manos y desinstalación |
| `prueba_partitura.py` | 14 | Reparto de manos, compases, opciones, versión sencilla, hojas, PDF y la partitura que se sigue |
| `prueba_manos.py` | 6 | Lectura de manos y notas en tutoriales dibujados por la propia prueba, y rechazo cuando no se ven o no cuadran |
| `prueba_desinstalar.py` | 8 | Qué se borra, qué se conserva y qué no se toca |
| `logica.test.mjs` | 22 | Manos, limpieza, rango del teclado, pulsaciones y filtros |
| `config.test.mjs` | 6 | Carga y validación de ajustes |
| `entrenamiento.test.mjs` | 11 | Corte en fragmentos, pasos de la lección, evaluación, velocidad y progreso |
| `digitacion.test.mjs` | 9 | Dedos elegidos, posturas y movimiento de cada mano |
| `anatomia.test.mjs` | 5 | Huesos que no se estiran, apertura y alcance |
| `seguimiento.test.mjs` | 2 | Avance del renglón de la partitura |

```powershell
& "$env:USERPROFILE\.pianoguia\venv\Scripts\python.exe" -m unittest pruebas/prueba_servidor.py pruebas/prueba_partitura.py pruebas/prueba_desinstalar.py pruebas/prueba_manos.py
node --test pruebas/logica.test.mjs pruebas/config.test.mjs pruebas/entrenamiento.test.mjs pruebas/digitacion.test.mjs pruebas/anatomia.test.mjs pruebas/seguimiento.test.mjs
```

Aparte, `prueba_motor.py` sintetiza el *Himno a la alegría* con bajo y comprueba que el modelo lo reconoce. En la instalación de prueba detectó las 19 notas esperadas.

### 15.2 Instalación desde cero

Se usó un perfil de usuario falso, sin Python, FFmpeg ni Node accesibles.

| Comprobación | Resultado |
| --- | --- |
| Ventana de consentimiento | Nada se descarga antes de aceptar |
| Instalación completa | 139 s; 1424 MB en disco |
| Transcripción y partitura | Correctas; PDF de 39 KB |
| Lectura de un vídeo de YouTube | Correcta con Deno y FFmpeg incluidos (solo datos, sin descargar) |
| Segundo arranque | 3 s, sin ventana |
| Desinstalar conservando | Quedan canciones y ejecutable |
| Desinstalar borrando | Desaparece la carpeta, sin procesos ni copias temporales |

### 15.3 Actualización en el equipo real

El ejecutable nuevo reconoció la instalación anterior, no descargó nada y arrancó en 12 segundos. Las 11 canciones quedaron intactas (48 ficheros).

Tras la publicación, se descargó el ejecutable sin sesión de GitHub: su huella coincidía con la del probado.

### 15.4 Modo de entrenamiento

Se probó en el navegador con una canción sintética, una biblioteca aparte y pulsaciones simuladas desde el teclado del PC.

| Comprobación | Resultado |
| --- | --- |
| Todos los pasos, las uniones y la canción entera | Correctos |
| Fallos seguidos | Baja la velocidad y después la recupera |
| Recargar la página | El avance se conserva |
| Ventana estrecha, de 820 píxeles | La interfaz se adapta |
| Corte de las canciones reales de la biblioteca | Entre 4 y 27 fragmentos |
| Ejecutable 1.1.0 publicado | Misma huella que el compilado |

### 15.5 Versión 1.1.1

La conversión se probó con una biblioteca aparte y sin descargar vídeos de YouTube; la lectura de las manos, como se cuenta en 6.6.

| Comprobación | Resultado |
| --- | --- |
| Canción nueva con un color por mano | Usa las manos del vídeo |
| Vídeo de un solo color | Reparto automático |
| Fallo al descargar la imagen | La canción se convierte igual |
| Botón de la mano en una canción ya convertida | Lee el vídeo y se puede deshacer |
| Programa extraído del ejecutable en una carpeta vacía y sobre una de la 1.1.0 | Igual al del código |

### 15.6 Versión 1.1.2

Las notas leídas del vídeo y la limpieza del reconocimiento se midieron sobre la biblioteca de prueba, como se cuenta en 6.5 y 6.6.

| Comprobación | Resultado |
| --- | --- |
| Piano sintético de notas conocidas | Salen las 19, ni una más |
| Limpieza de las 20 canciones de la biblioteca | De 29.400 a 27.797 notas en uso; las manos leídas del vídeo se conservan |
| Volver a las notas del audio desde la Biblioteca | Se deshace sin perder nada |
| Programa extraído del ejecutable en una carpeta vacía y sobre una de la 1.1.1 | Incluye los cambios y arranca |

### 15.7 Versión 1.2.0

El editor se probó en el navegador sobre una copia de una canción, con la interfaz al 100 y al 130 %.

| Comprobación | Resultado |
| --- | --- |
| Clic, recuadro, teclas, deshacer y rehacer | Cambian las notas señaladas |
| Guardar | Las manos se ven en la práctica, la partitura se rehace y el avance del entrenamiento se conserva |
| Cambiar de canción con cambios sin guardar | Pregunta si guardarlos o descartarlos |
| Quitar los cambios | Vuelven las manos de antes |
| Guardar en una instalación real | Funciona tras reiniciar Keyven |

### 15.8 Versión 1.3.0

Las manos guía se probaron en el navegador y midiendo las posturas en dos canciones reales, sin teclado MIDI.

| Comprobación | Resultado |
| --- | --- |
| Dedo que toca sobre su tecla | Al menos el 98,5 % del tiempo; falla por una tecla o tecla y media en acordes de más de una novena |
| Dibujo en la práctica | 60 imágenes por segundo, sin errores, en varios tamaños de ventana |
| Huesos | No se estiran en ninguna postura |
| Programa extraído del ejecutable en una carpeta vacía y sobre una de la 1.2.0 | Igual al del código, y arranca |

### 15.9 Versión 1.4.0

La partitura que se sigue se probó en el navegador con tres canciones reales, sin teclado MIDI.

| Comprobación | Resultado |
| --- | --- |
| Notas practicadas que se encuentran en el dibujo | Todas |
| Tiempo en dibujar el renglón, de 709 a 4.142 notas | De 0,4 a 1,4 s |
| Entrenamiento, una mano, nivel sencillo, teclado de 25 teclas, cambio de compás y tema claro | Sin errores |
| Programa extraído del ejecutable en una carpeta vacía y sobre una de la 1.3.0 | Igual al del código, y arranca |

## 16. Evolución del proyecto e incidencias resueltas

El programa creció por iteraciones cortas: cada petición del usuario se implementó y se revisó antes de pasar a la siguiente.

### 16.1 Iteraciones

| N.º | Entrega |
| --- | --- |
| 1 | Guía de teclas a partir de un vídeo de YouTube, para piano solo y con gráfica NVIDIA |
| 2 | Ejecutable en el escritorio |
| 3 | Interfaz profesional con iconos vectoriales y gestor de canciones |
| 4 | Menú de inicio al estilo de una página de lanzamiento de videojuego |
| 5 | Página de ajustes y tamaño de interfaz, después independiente por pestaña |
| 6 | Animación del progreso de conversión |
| 7 | Partitura exportable a PDF |
| 8 | Conversión por procesador y detección de cualquier tarjeta gráfica |
| 9 | Nuevo nombre, Keyven, e icono actualizado |
| 10 | Cambio de canción desde Práctica, cierre conjunto y fuente propia |
| 11 | Tipos de piano y corrección de los agudos |
| 12 | Ejecución en segundo plano |
| 13 | Desinstalación, con opción de conservar las canciones |
| 14 | Instalador autónomo y publicación en GitHub como versión 1.0.0 |
| 15 | Modo de entrenamiento paso a paso, publicado como versión 1.1.0 |
| 16 | Mejor reparto de las manos y lectura de las manos del vídeo, publicado como versión 1.1.1 |
| 17 | Notas leídas del vídeo y limpieza de las notas de más, publicado como versión 1.1.2 |
| 18 | Editor para corregir qué mano toca cada nota, publicado como versión 1.2.0 |
| 19 | Manos guía translúcidas con apertura natural, publicado como versión 1.3.0 |
| 20 | Seguir la canción sobre la partitura, publicado como versión 1.4.0 |

### 16.2 Incidencias

| Síntoma | Causa | Solución |
| --- | --- | --- |
| YouTube fallaba por tiempo de espera | El servidor de vídeo asignado no respondía | Probar antes los servidores de reserva |
| La partitura decía «No encontrado» | Seguía en marcha una versión antigua | Reiniciar el programa |
| Agudos robóticos y estridentes | La síntesis trataba igual todas las alturas | Suavizar volumen, armónicos y duración |
| El icono junto al reloj salía como ruido | Tamaños pequeños guardados como PNG | Guardarlos como mapa de bits |
| Una segunda pestaña no avisaba al desinstalar | Faltaba importar una función y el navegador usaba código en caché | Importarla y servir con `no-store` |
| El Python propio no se borraba | La orden diferida de borrado fallaba | Esperar y reintentar dos veces |
| La caché de uv no se borraba | Rutas demasiado largas | Usar `uv cache clean` |
| Deno escribía fuera de la carpeta de datos | Usaba su ubicación por defecto | Fijar `DENO_DIR` |
| Aviso de FFmpeg ausente | yt-dlp no sabía dónde estaba el incluido | Indicar `ffmpeg_location` |
| Una instalación a medias se daba por buena | La comprobación no miraba todos los componentes | Exigir también Deno y FFmpeg |
| Canciones densas cortadas en hasta 55 fragmentos de 1 a 3 segundos | El límite de acordes mandaba sobre la duración | Fragmentos de 6 a 12 segundos y hasta 48 acordes |
| Muchas más notas en pantalla que en el vídeo, sobre todo con pedal | El modelo inventa resonancias y deja las teclas pulsadas mientras dura el pedal | Leerlas del vídeo cuando se puede y, si no, filtrar las dudosas y soltar cada mano al tocar lo siguiente |
| Las manos guía se deformaban con notas muy separadas | Los dedos se estiraban hasta la tecla y una nota larga retenía un dedo mientras la mano se iba | Huesos de longitud fija y soltar la nota que no se alcanza |

## 17. Publicación y mantenimiento

El código está publicado en [github.com/Roalvo15-YT/Keyven](https://github.com/Roalvo15-YT/Keyven) con licencia MIT. La versión 1.4.0, la actual, adjunta `Keyven.exe` (237.056 bytes) como descarga directa.

El repositorio no incluye canciones, modelos ni datos personales: el modelo se descarga de su origen al instalar.

### 17.1 Cómo sacar una versión

1. Subir el número de versión en `lanzador/PianoGuia.cs`.
2. Ejecutar las pruebas (apartado 15.1).
3. Generar el ejecutable.
4. Confirmar y subir los cambios.
5. Crear la publicación y adjuntar `dist\Keyven.exe`.

```powershell
powershell -ExecutionPolicy Bypass -File construir.ps1
```

### 17.2 Cómo se actualiza un usuario

Basta con salir de Keyven, descargar el ejecutable nuevo y abrirlo. Se sustituye el programa y se conservan las canciones; las librerías solo se actualizan si cambia la lista de dependencias.

### 17.3 Mantenimiento previsible

| Situación | Actuación |
| --- | --- |
| YouTube deja de descargar | El usuario pulsa «Actualizar descargas de YouTube» |
| Versión nueva de `uv` | Cambiar dirección y huella en `Instalador.cs` |
| Versión nueva de PyTorch u otra librería | Cambiar la versión fijada, probar y publicar |

## 18. Limitaciones y trabajo futuro

Keyven sirve bien para piano solo; fuera de ese caso la transcripción pierde calidad. Además, parte de la instalación pública aún no se ha probado fuera del equipo de desarrollo.

### 18.1 Limitaciones

- Otros instrumentos o la voz confunden al modelo.
- Vídeos de hasta 20 minutos y nunca en directo.
- Puede haber notas erróneas, sobre todo con mucho pedal o reverberación.
- El compás y las figuras son estimaciones, y también el reparto de manos cuando el vídeo no lo enseña.
- La digitación de las manos guía es una sugerencia calculada, y en acordes de más de una novena algún dedo queda fuera de su tecla.
- Las manos del vídeo no se leen si los dos colores son muy parecidos, cambian a mitad de la canción o el teclado se ve en perspectiva o tapado.
- El entrenamiento corta por tiempo y pausas, no por compases ni estrofas.
- El editor solo cambia de mano: no corrige teclas ni duraciones.
- La partitura que se sigue va en un solo renglón: en canciones muy densas las notas se ven pequeñas, y el ritmo escrito es una estimación.
- Solo Windows de 64 bits con Chrome o Edge.
- La primera conversión con la gráfica tarda bastante más, porque hay que preparar el modelo.
- El ejecutable no está firmado.

### 18.2 Pendiente de verificar

| Caso | Estado |
| --- | --- |
| Otro ordenador físico y Windows 10 | Sin probar |
| Pantalla de falta de Visual C++ | Sin probar |
| Descargar una canción completa en una instalación pública nueva | Solo se comprobó la lectura del vídeo |
| Opción «Actualizar descargas de YouTube» del menú | Solo se ensayó la orden, sin instalar |
| Instalación desde cero con el ejecutable 1.4.0 | Solo se comprobó que extrae el programa; el ensayo completo fue con la 1.0.0 |
| Entrenamiento con un teclado MIDI real y de oído | Solo con pulsaciones simuladas |
| Actualizar a la 1.4.0 con el ejecutable descargado de GitHub | Solo se ensayó la extracción sobre una carpeta de la 1.3.0 |
| Manos guía con un teclado MIDI real | Solo con pulsaciones simuladas |
| Seguir la partitura tocando con un teclado MIDI real | Solo en el navegador, sin teclado |

### 18.3 Posibles líneas de mejora

- Firmar el ejecutable para evitar el aviso de Windows.
- Añadir canciones desde ficheros de audio o MIDI del propio equipo.
- Editor para corregir notas mal reconocidas.
- Historial de intentos para ver la evolución en cada canción.
- Pruebas automáticas en cada cambio del repositorio.
- Versiones para macOS y Linux.

## 19. Anexos

### Anexo A. Estructura del repositorio

El número entre paréntesis son las líneas de cada fichero.

```text
Keyven/
  lanzador/     PianoGuia.cs (312), Instalador.cs (485)
  servidor.py (527)      motor.py (562)        partitura.py (633)
  biblioteca.py (220)    grabado.py (157)      onnx_modelo.py (76)
  equipo.py (70)         sistema.py (69)       descargar_modelo.py (48)
  desinstalar.py (145)   manos_video.py (763)
  web/          app.js (1072), index.html (785), editor.js (585),
                estilo.css (588), inicio.js (354), fantasma.js (325),
                logica.js (306), entrenador.js (270), conversion.js (245),
                digitacion.js (237), inicio.css (216), gestor.js (214),
                sonido.js (211), entrenamiento.js (164), config.js (165),
                panel.js (153), anatomia.js (151), ui.js (134),
                seguimiento.js (248), partitura.js (126), panel.css (94), conversion.css (39),
                editor.css (33), favicon.svg, iconos.svg, keyven.woff2
  pruebas/      11 ficheros
  fuente/       crear_fuente.py (447), Keyven.ttf
  construir.ps1 (95), requirements.txt, README.md, LICENSE
```

### Anexo B. Componentes de terceros

| Componente | Licencia |
| --- | --- |
| Modelo de transcripción de piano (Qiuqiang Kong) | CC BY 4.0 |
| piano\_transcription\_inference y torchlibrosa | MIT |
| Verovio | LGPL-3.0 |
| yt-dlp | Unlicense |
| Deno | MIT |
| imageio-ffmpeg | BSD-2-Clause |
| Iconos Lucide | ISC |

### Anexo C. Guía rápida de uso

1. Descargar `Keyven.exe` de la página de publicaciones y abrirlo.
2. Pulsar **Instalar** la primera vez y esperar.
3. Conectar el teclado MIDI por USB y permitir su uso en el navegador.
4. En **Biblioteca**, pegar el enlace de un vídeo de piano.
5. En **Práctica**, detectar el tamaño del teclado y elegir modo, manos y velocidad; el entrenamiento paso a paso enseña la canción por partes.
6. Si alguna nota está en la mano que no es, corregirla en **Editor**.
7. Las manos guía enseñan dónde poner los dedos; se quitan con su casilla.
8. Para leer la canción en partitura, poner **Seguir con → Partitura**.
9. Para cerrar, cerrar la pestaña o usar **Salir** en el icono junto al reloj.

### Anexo D. Controles sin teclado MIDI

| Tecla | Acción |
| --- | --- |
| `A S D F G H J K` | Teclas blancas |
| `W E T Y U` | Teclas negras |
| `Z` y `X` | Bajar o subir una octava |
| Barra espaciadora | Empezar o pausar |
| `Intro` | Seguir, en la tarjeta del entrenamiento |
| `Esc` | Detener la cuenta atrás de la tarjeta |

### Anexo E. Glosario

| Término | Significado |
| --- | --- |
| MIDI | Norma por la que un teclado comunica qué tecla se pulsa y con qué fuerza |
| Transcripción | Obtener las notas a partir del sonido |
| Fragmento | Trozo de la canción, de unos 6 a 12 segundos, que se aprende por separado |
| CUDA | Cálculo en tarjetas NVIDIA |
| DirectML | Cálculo en cualquier tarjeta compatible con DirectX 12 |
| ONNX | Formato abierto de modelos que se ejecuta con distintos motores |
| MusicXML | Formato estándar de partituras |
| Octava | Distancia de doce teclas entre dos notas del mismo nombre |
