// Instala lo que Keyven necesita: el programa que lleva dentro el ejecutable, Python, las librerías
// y el modelo de notas. Todo queda en la carpeta de datos y no hacen falta permisos de administrador.

using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

/// avance va de 0 a 1, o es -1 cuando no se sabe cuánto falta.
delegate void Aviso(string paso, string detalle, double avance);

class Instalacion
{
    // uv es quien descarga Python y las librerías. Versión fija y comprobada por su huella.
    const string UvUrl = "https://github.com/astral-sh/uv/releases/download/0.14.0/uv-x86_64-pc-windows-msvc.zip";
    const string UvSha256 = "4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f";
    const string VersionPython = "3.13";
    const string Torch = "torch==2.14.1";
    const string TorchIndice = "https://download.pytorch.org/whl/cpu"; // la gráfica se usa con DirectML
    // Lo que tiene que poder cargarse para dar una instalación por buena.
    const string Importaciones = "import torch, yt_dlp, piano_transcription_inference, verovio, onnxruntime, librosa, mido";

    public readonly string Carpeta;
    public readonly string Python;
    readonly string app, uv, modelo, marca, diario;
    Process proceso; // el que está en marcha, por si se cancela
    volatile bool cancelada;

    public Instalacion(string carpeta)
    {
        Carpeta = Path.GetFullPath(carpeta);
        app = Path.Combine(Carpeta, "app");
        Python = Path.Combine(Carpeta, @"venv\Scripts\python.exe");
        uv = Path.Combine(Carpeta, @"herramientas\uv.exe");
        modelo = Path.Combine(Carpeta, @"modelos\piano_transcription.pth");
        marca = Path.Combine(Carpeta, "instalado.txt");
        diario = Path.Combine(Carpeta, "instalacion.txt");
    }

    /// Saca el programa que va dentro del ejecutable. Si ya hay uno más nuevo no lo toca
    /// y devuelve false.
    public bool ExtraerPrograma()
    {
        Assembly yo = Assembly.GetExecutingAssembly();
        Version mia = yo.GetName().Version;
        MemoryStream zip = new MemoryStream();
        using (Stream dentro = yo.GetManifestResourceStream("app.zip")) dentro.CopyTo(zip);
        string huella = Sha256(zip.ToArray());

        string anotada = Path.Combine(app, "version.txt");
        if (File.Exists(anotada) && File.Exists(Path.Combine(app, "servidor.py")))
        {
            string[] partes = File.ReadAllText(anotada).Trim().Split(' ');
            Version puesta;
            if (Version.TryParse(partes[0], out puesta))
            {
                if (puesta > mia) return false;
                if (puesta == mia && partes.Length > 1 && partes[1] == huella) return true;
            }
        }
        zip.Position = 0;
        using (ZipArchive archivo = new ZipArchive(zip))
        {
            foreach (ZipArchiveEntry entrada in archivo.Entries)
            {
                string destino = Path.GetFullPath(Path.Combine(app, entrada.FullName));
                if (!destino.StartsWith(app + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) continue;
                Directory.CreateDirectory(Path.GetDirectoryName(destino));
                entrada.ExtractToFile(destino, true);
            }
        }
        File.WriteAllText(anotada, mia + " " + huella);
        return true;
    }

    public bool Completa()
    {
        return File.Exists(Python) && HayModelo() && File.Exists(marca) && File.ReadAllText(marca) == Huella();
    }

    /// Una instalación anterior a este instalador vale si sus librerías cargan. Si la hizo este
    /// (queda su registro), además tiene que estar todo: pudo quedarse a medias.
    public void Reconocer()
    {
        if (File.Exists(marca) || !File.Exists(Python)) return;
        bool propia = File.Exists(diario);
        if (propia && !File.Exists(Path.Combine(Carpeta, @"venv\Scripts\deno.exe"))) return;
        if (Funciona(Importaciones + (propia ? ", imageio_ffmpeg" : ""))) Marcar();
    }

    /// Para que la próxima vez se vuelva a comprobar.
    public void Desmarcar()
    {
        if (File.Exists(marca)) File.Delete(marca);
    }

    public void Instalar(Aviso avisar)
    {
        cancelada = false;
        Directory.CreateDirectory(Carpeta);
        DescargarUv(avisar);

        if (!File.Exists(Python) || !Funciona("import sys"))
        {
            string venv = Path.Combine(Carpeta, "venv");
            Uv("venv " + (Directory.Exists(venv) ? "--clear " : "") + "--python " + VersionPython + " \"" + venv + "\"",
                "Instalando Python", avisar);
        }
        Uv("pip install --python \"" + Python + "\" " + Torch + " --index-url " + TorchIndice,
            "Descargando PyTorch (unos 120 MB)", avisar);
        Uv("pip install --python \"" + Python + "\" -r \"" + Path.Combine(app, "requirements.txt") + "\"",
            "Descargando las librerías (unos 250 MB)", avisar);

        if (!HayModelo())
        {
            const string paso = "Descargando el modelo de notas (165 MB)";
            avisar(paso, "", -1);
            Ejecutar(Python, "\"" + Path.Combine(app, "descargar_modelo.py") + "\"", delegate(string linea)
            {
                Match porcentaje = Regex.Match(linea, @"^\s*(\d+)%$");
                if (porcentaje.Success) avisar(paso, linea.Trim(), int.Parse(porcentaje.Groups[1].Value) / 100.0);
            });
        }

        avisar("Comprobando la instalación", "", -1);
        if (!Funciona(Importaciones)) throw new InvalidOperationException("Las librerías no cargan.");
        Marcar();
        // Con uv, que sabe borrar sus rutas largas.
        try { Uv("cache clean --force", "Comprobando la instalación", avisar); }
        catch (InvalidOperationException) { } // solo es espacio que sobra
    }

    /// YouTube cambia a menudo y el descargador tiene que ir al día.
    public void ActualizarDescargador()
    {
        cancelada = false; // al cerrar la ventana de instalación pudo quedar puesta
        DescargarUv(delegate { });
        Uv("pip install --python \"" + Python + "\" --upgrade \"yt-dlp[default,deno]\"", "Actualizando", delegate { });
    }

    public void Cancelar()
    {
        cancelada = true;
        try
        {
            Process actual = proceso;
            if (actual != null && !actual.HasExited) actual.Kill();
        }
        catch (InvalidOperationException) { }
        catch (System.ComponentModel.Win32Exception) { }
    }

    bool HayModelo()
    {
        FileInfo fichero = new FileInfo(modelo);
        return fichero.Exists && fichero.Length > 160000000;
    }

    string Huella()
    {
        string requisitos = Path.Combine(app, "requirements.txt");
        string texto = File.Exists(requisitos) ? File.ReadAllText(requisitos) : "";
        return Sha256(Encoding.UTF8.GetBytes(Torch + "\n" + texto));
    }

    void Marcar()
    {
        File.WriteAllText(marca, Huella());
    }

    static string Sha256(byte[] datos)
    {
        using (SHA256 sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(datos)).Replace("-", "").ToLowerInvariant();
    }

    void DescargarUv(Aviso avisar)
    {
        if (File.Exists(uv)) return;
        const string paso = "Descargando el instalador de librerías (15 MB)";
        avisar(paso, "", 0);
        ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072; // TLS 1.2
        HttpWebRequest peticion = (HttpWebRequest)WebRequest.Create(UvUrl);
        peticion.UserAgent = "Keyven";
        MemoryStream zip = new MemoryStream();
        using (WebResponse respuesta = peticion.GetResponse())
        using (Stream origen = respuesta.GetResponseStream())
        {
            byte[] trozo = new byte[1 << 17];
            int leidos;
            while ((leidos = origen.Read(trozo, 0, trozo.Length)) > 0)
            {
                if (cancelada) throw new OperationCanceledException();
                zip.Write(trozo, 0, leidos);
                if (respuesta.ContentLength > 0) avisar(paso, "", (double)zip.Length / respuesta.ContentLength);
            }
        }
        if (Sha256(zip.ToArray()) != UvSha256)
            throw new InvalidOperationException("La descarga no es la esperada. Vuelve a intentarlo.");

        Directory.CreateDirectory(Path.GetDirectoryName(uv));
        zip.Position = 0;
        using (ZipArchive archivo = new ZipArchive(zip))
        {
            foreach (ZipArchiveEntry entrada in archivo.Entries)
                if (entrada.Name == "uv.exe") entrada.ExtractToFile(uv, true);
        }
    }

    void Uv(string argumentos, string paso, Aviso avisar)
    {
        avisar(paso, "", -1);
        Ejecutar(uv, argumentos, delegate(string linea) { avisar(paso, linea.Trim(), -1); });
    }

    /// ¿Puede el Python del programa ejecutar esto?
    bool Funciona(string codigo)
    {
        ProcessStartInfo info = new ProcessStartInfo(Python, "-I -c \"" + codigo + "\""); // -I: sin ficheros ajenos
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        try
        {
            using (Process p = Process.Start(info))
            {
                if (!p.WaitForExit(180000)) { p.Kill(); return false; }
                return p.ExitCode == 0;
            }
        }
        catch (System.ComponentModel.Win32Exception) { return false; }
    }

    void Ejecutar(string exe, string argumentos, Action<string> alLeer)
    {
        if (cancelada) throw new OperationCanceledException();
        ProcessStartInfo info = new ProcessStartInfo(exe, argumentos);
        info.WorkingDirectory = Carpeta;
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.RedirectStandardOutput = true;
        info.RedirectStandardError = true;
        info.StandardOutputEncoding = Encoding.UTF8;
        info.StandardErrorEncoding = Encoding.UTF8;
        info.EnvironmentVariables["PIANOGUIA_HOME"] = Carpeta;
        info.EnvironmentVariables["PYTHONIOENCODING"] = "utf-8";
        info.EnvironmentVariables["PYTHONUNBUFFERED"] = "1";
        // Todo dentro de la carpeta de datos, sin tocar el Python que pueda tener el equipo.
        info.EnvironmentVariables["UV_PYTHON_INSTALL_DIR"] = Path.Combine(Carpeta, "python");
        info.EnvironmentVariables["UV_CACHE_DIR"] = Path.Combine(Carpeta, @"cache\uv");
        info.EnvironmentVariables["UV_PYTHON_PREFERENCE"] = "only-managed";
        info.EnvironmentVariables["UV_PYTHON_INSTALL_BIN"] = "0";
        info.EnvironmentVariables["UV_PYTHON_INSTALL_REGISTRY"] = "0";
        info.EnvironmentVariables["UV_NO_CONFIG"] = "1";
        info.EnvironmentVariables["UV_NO_PROGRESS"] = "1";

        string ultima = "";
        object candado = new object();
        using (StreamWriter registro = new StreamWriter(diario, true))
        using (Process p = new Process())
        {
            registro.WriteLine("> " + Path.GetFileName(exe) + " " + argumentos);
            DataReceivedEventHandler anotar = delegate(object origen, DataReceivedEventArgs e)
            {
                if (e.Data == null || e.Data.Trim().Length == 0) return;
                lock (candado)
                {
                    registro.WriteLine(e.Data);
                    ultima = e.Data.Trim();
                }
                alLeer(e.Data);
            };
            p.StartInfo = info;
            p.OutputDataReceived += anotar;
            p.ErrorDataReceived += anotar;
            p.Start();
            proceso = p;
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            p.WaitForExit();
            proceso = null;
            if (cancelada) throw new OperationCanceledException();
            if (p.ExitCode != 0) throw new InvalidOperationException(ultima);
        }
    }
}

/// Barra de progreso fina; con avance -1 un tramo va de lado a lado.
class Barra : Control
{
    readonly System.Windows.Forms.Timer reloj = new System.Windows.Forms.Timer();
    double avance = -1, giro;

    public Barra()
    {
        DoubleBuffered = true;
        reloj.Interval = 30;
        reloj.Tick += delegate { giro = (giro + 0.012) % 1.3; if (avance < 0) Invalidate(); };
        reloj.Start();
    }

    public double Avance
    {
        set { avance = value; Invalidate(); }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        using (Brush fondo = new SolidBrush(Color.FromArgb(44, 49, 61))) e.Graphics.FillRectangle(fondo, ClientRectangle);
        int desde = avance < 0 ? (int)((giro - 0.3) * Width) : 0;
        int ancho = (int)((avance < 0 ? 0.3 : Math.Min(avance, 1)) * Width);
        using (Brush color = new SolidBrush(Color.FromArgb(90, 141, 255))) e.Graphics.FillRectangle(color, desde, 0, ancho, Height);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) reloj.Dispose();
        base.Dispose(disposing);
    }
}

class VentanaInstalacion : Form
{
    const string VisualCpp = "https://aka.ms/vs/17/release/vc_redist.x64.exe";

    readonly Instalacion instalacion;
    readonly Label paso = new Label();
    readonly Label detalle = new Label();
    readonly Barra barra = new Barra();
    readonly Button aceptar = new Button();
    readonly Button cancelar = new Button();
    Thread hilo;
    public bool Instalada;

    public VentanaInstalacion(Instalacion instalacion, Icon icono)
    {
        this.instalacion = instalacion;
        SuspendLayout();
        AutoScaleDimensions = new SizeF(96F, 96F);
        AutoScaleMode = AutoScaleMode.Dpi;
        Text = "Keyven";
        Icon = icono;
        Font = new Font("Segoe UI", 9.75F);
        BackColor = Color.FromArgb(23, 26, 33);
        ForeColor = Color.FromArgb(236, 238, 242);
        ClientSize = new Size(500, 230);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;

        Label titulo = new Label();
        titulo.Text = "Instalar Keyven";
        titulo.Font = new Font("Segoe UI Semibold", 15F);
        titulo.SetBounds(24, 18, 452, 32);
        paso.SetBounds(24, 60, 452, 68);
        barra.SetBounds(24, 136, 452, 6);
        barra.Visible = false;
        detalle.SetBounds(24, 150, 452, 20);
        detalle.ForeColor = Color.FromArgb(150, 156, 170);
        detalle.AutoEllipsis = true;
        Estilo(aceptar, Color.FromArgb(90, 141, 255), Color.FromArgb(10, 16, 32));
        Estilo(cancelar, Color.FromArgb(44, 49, 61), ForeColor);
        aceptar.SetBounds(356, 180, 120, 32);
        cancelar.SetBounds(228, 180, 120, 32);
        cancelar.Text = "Cancelar";
        aceptar.Click += delegate { Empezar(); };
        cancelar.Click += delegate { Close(); };
        Controls.AddRange(new Control[] { titulo, paso, barra, detalle, aceptar, cancelar });
        AcceptButton = aceptar;
        CancelButton = cancelar;
        ResumeLayout(false);
        PerformLayout();
        Preguntar();
        FormClosing += delegate
        {
            if (hilo != null && hilo.IsAlive)
            {
                instalacion.Cancelar();
                hilo.Join(5000);
            }
        };
    }

    static void Estilo(Button boton, Color fondo, Color texto)
    {
        boton.FlatStyle = FlatStyle.Flat;
        boton.FlatAppearance.BorderSize = 0;
        boton.BackColor = fondo;
        boton.ForeColor = texto;
    }

    static bool FaltaVisualCpp()
    {
        return !File.Exists(Path.Combine(Environment.SystemDirectory, "msvcp140.dll"));
    }

    void Preguntar()
    {
        if (FaltaVisualCpp())
        {
            paso.Text = "A este equipo le falta Microsoft Visual C++, que necesitan las librerías. " +
                "Descárgalo de Microsoft, instálalo y vuelve a esta ventana.";
            aceptar.Text = "Descargar";
            return;
        }
        aceptar.Text = "Instalar";
        if (File.Exists(instalacion.Python))
        {
            paso.Text = "Hay que terminar o reparar la instalación. Solo se descarga lo que falta.";
            return;
        }
        paso.Text = "La primera vez se descargan unos 600 MB (Python, las librerías y el modelo de notas), " +
            "que ocupan unos 2 GB en tu carpeta de usuario.";
        DriveInfo disco = new DriveInfo(Path.GetPathRoot(instalacion.Carpeta));
        if (disco.AvailableFreeSpace < 3L << 30) paso.Text += " Queda poco espacio libre en " + disco.Name;
    }

    void Empezar()
    {
        if (aceptar.Text == "Descargar")
        {
            Process.Start(VisualCpp);
            aceptar.Text = "Continuar";
            return;
        }
        if (aceptar.Text == "Continuar")
        {
            Preguntar();
            return;
        }
        aceptar.Enabled = false;
        barra.Visible = true;
        hilo = new Thread(Trabajar);
        hilo.IsBackground = true;
        hilo.Start();
    }

    void Trabajar()
    {
        try
        {
            instalacion.Instalar(Avisar);
            EnVentana(delegate { Instalada = true; Close(); });
        }
        catch (OperationCanceledException) { }
        catch (Exception e)
        {
            EnVentana(delegate
            {
                paso.Text = "No se ha podido instalar. Comprueba la conexión a internet y vuelve a intentarlo.\n" +
                    "El detalle está en " + Path.Combine(instalacion.Carpeta, "instalacion.txt");
                detalle.Text = e.Message;
                barra.Visible = false;
                aceptar.Text = "Reintentar";
                aceptar.Enabled = true;
            });
        }
    }

    void Avisar(string texto, string linea, double avance)
    {
        EnVentana(delegate
        {
            paso.Text = texto;
            detalle.Text = linea;
            barra.Avance = avance;
        });
    }

    void EnVentana(MethodInvoker accion)
    {
        try
        {
            if (IsHandleCreated && !IsDisposed) BeginInvoke(accion);
        }
        catch (InvalidOperationException) { } // la ventana se estaba cerrando
    }
}
