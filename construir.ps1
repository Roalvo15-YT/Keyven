# Construye dist\Keyven.exe: un solo fichero que instala lo que falte y arranca Keyven.
# Solo usa lo que trae Windows; no hace falta instalar nada para construirlo.
$ErrorActionPreference = 'Stop'
$raiz = $PSScriptRoot
$dist = Join-Path $raiz 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null

# El programa va en un zip dentro del ejecutable.
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$zip = Join-Path $dist 'app.zip'
if (Test-Path $zip) { Remove-Item $zip }
$ficheros = @(Get-ChildItem $raiz -File -Filter *.py) + (Get-Item (Join-Path $raiz 'requirements.txt')) +
    @(Get-ChildItem (Join-Path $raiz 'web') -File)
$archivo = [System.IO.Compression.ZipFile]::Open($zip, 'Create')
foreach ($fichero in $ficheros | Sort-Object FullName) {
    $entrada = $archivo.CreateEntry($fichero.FullName.Substring($raiz.Length + 1).Replace('\', '/'))
    $entrada.LastWriteTime = [DateTimeOffset]'2026-01-01'   # la huella solo cambia si cambia el codigo
    $destino = $entrada.Open()
    $bytes = [IO.File]::ReadAllBytes($fichero.FullName)
    $destino.Write($bytes, 0, $bytes.Length)
    $destino.Close()
}
$archivo.Dispose()
# Icono: el mismo dibujo vectorial que usa la pagina (web\favicon.svg).
Add-Type -AssemblyName PresentationCore, WindowsBase
$svg = [xml](Get-Content (Join-Path $raiz 'web\favicon.svg') -Raw -Encoding UTF8)
$trazos = $svg.svg.g.path | ForEach-Object { [System.Windows.Media.Geometry]::Parse($_.d) }

function New-PianoImagen([int]$lado) {
    $dibujo = New-Object System.Windows.Media.DrawingVisual
    $g = $dibujo.RenderOpen()
    $u = $lado / 32.0
    $g.PushTransform((New-Object System.Windows.Media.ScaleTransform $u, $u))
    $fondo = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.Color]::FromRgb(23, 26, 33))
    $g.DrawRoundedRectangle($fondo, $null, (New-Object System.Windows.Rect 0, 0, 32, 32), 7, 7)
    $color = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.Color]::FromRgb(236, 238, 242))
    $lapiz = New-Object System.Windows.Media.Pen $color, 2
    $lapiz.StartLineCap = $lapiz.EndLineCap = 'Round'
    $lapiz.LineJoin = 'Round'
    $g.PushTransform((New-Object System.Windows.Media.TranslateTransform 4, 4))
    foreach ($trazo in $trazos) { $g.DrawGeometry($null, $lapiz, $trazo) }
    $g.Close()

    $imagen = New-Object System.Windows.Media.Imaging.RenderTargetBitmap `
        $lado, $lado, 96, 96, ([System.Windows.Media.PixelFormats]::Pbgra32)
    $imagen.Render($dibujo)
    $memoria = New-Object System.IO.MemoryStream
    if ($lado -ge 256) {
        $png = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
        $png.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($imagen))
        $png.Save($memoria)
    } else {
        # Los tamanos pequenos van en mapa de bits clasico: el icono junto al reloj
        # no sabe leer los guardados como PNG (salian como ruido).
        $plana = New-Object System.Windows.Media.Imaging.FormatConvertedBitmap `
            $imagen, ([System.Windows.Media.PixelFormats]::Bgra32), $null, 0
        $puntos = New-Object byte[] ($lado * $lado * 4)
        $plana.CopyPixels($puntos, $lado * 4, 0)
        $escribir = New-Object System.IO.BinaryWriter $memoria
        $escribir.Write([uint32]40); $escribir.Write([int32]$lado); $escribir.Write([int32]($lado * 2))
        $escribir.Write([uint16]1); $escribir.Write([uint16]32)
        foreach ($i in 1..6) { $escribir.Write([uint32]0) }
        for ($y = $lado - 1; $y -ge 0; $y--) { $escribir.Write($puntos, $y * $lado * 4, $lado * 4) }
        $mascara = [int][math]::Ceiling($lado / 32.0) * 4   # manda la transparencia de arriba
        $escribir.Write((New-Object byte[] ($mascara * $lado)))
        $escribir.Flush()
    }
    , $memoria.ToArray()
}

$lados = 16, 20, 24, 32, 48, 256
$imagenes = foreach ($lado in $lados) { , (New-PianoImagen $lado) }
$icono = Join-Path $dist 'piano.ico'
$salida = New-Object System.IO.BinaryWriter ([System.IO.File]::Create($icono))
$salida.Write([uint16]0); $salida.Write([uint16]1); $salida.Write([uint16]$lados.Count)
$posicion = 6 + 16 * $lados.Count
for ($i = 0; $i -lt $lados.Count; $i++) {
    $medida = [byte]($lados[$i] % 256)   # 256 se anota como 0
    $salida.Write($medida); $salida.Write($medida); $salida.Write([byte]0); $salida.Write([byte]0)
    $salida.Write([uint16]1); $salida.Write([uint16]32)
    $salida.Write([uint32]$imagenes[$i].Length); $salida.Write([uint32]$posicion)
    $posicion += $imagenes[$i].Length
}
foreach ($imagen in $imagenes) { $salida.Write([byte[]]$imagen) }   # las imagenes, en el mismo orden
$salida.Close()

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw 'No encuentro el compilador de C# de Windows.' }
$exe = Join-Path $dist 'Keyven.exe'
& $csc /nologo /target:winexe /platform:x64 /optimize /codepage:65001 "/win32icon:$icono" `
    "/resource:$icono,piano.ico" "/resource:$zip,app.zip" "/out:$exe" `
    /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
    (Join-Path $raiz 'lanzador\PianoGuia.cs') (Join-Path $raiz 'lanzador\Instalador.cs')
if ($LASTEXITCODE -ne 0) { throw 'No se ha podido crear el ejecutable.' }
Write-Host "Creado: $exe ($([math]::Round((Get-Item $exe).Length / 1KB)) KB)"
