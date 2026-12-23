// Arranca el servidor de Keyven en segundo plano: sin ventana, con un icono junto al reloj.
// La primera vez instala lo necesario (ver Instalador.cs).
// Se compila con el compilador de C# que trae Windows (C# 5): ver construir.ps1.

using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Keyven")]
[assembly: AssemblyProduct("Keyven")]
[assembly: AssemblyDescription("Aprende a tocar en el piano las canciones de YouTube con tu teclado MIDI")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

class PianoGuia : ApplicationContext
{
    const string Url = "http://localhost:8765";

    readonly NotifyIcon icono = new NotifyIcon();
    readonly ToolStripMenuItem abrir = new ToolStripMenuItem("Abrir Keyven");
    readonly System.Windows.Forms.Timer reloj = new System.Windows.Forms.Timer();
    readonly bool conNavegador;
    readonly string carpeta;
    readonly Instalacion instalacion;
    readonly ToolStripMenuItem actualizar = new ToolStripMenuItem("Actualizar descargas de YouTube");
    Process servidor;
    StreamWriter registro;
    bool listo;

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();

    [STAThread]
    static void Main(string[] args)
    {
        // --sin-navegador sirve para probar el programa sin abrir el navegador.
        bool conNavegador = Array.IndexOf(args, "--sin-navegador") < 0;
        // Se suele abrir desde Descargas: que nada dependa de lo que haya en esa carpeta.
        Environment.CurrentDirectory = Environment.SystemDirectory;
        bool primero;
        using (new Mutex(true, "PianoGuia", out primero))
        {
            // Si ya está en marcha, basta con volver a enseñar la página. Si todavía está
            // arrancando no se hace nada: la abrirá él cuando esté listo.
            bool enMarcha = Responde();
            if (!primero || enMarcha)
            {
                if (conNavegador && enMarcha) AbrirNavegador();
                return;
            }
            SetProcessDPIAware(); // para que el menú del icono no salga borroso
            Application.EnableVisualStyles();

            string carpeta = Environment.GetEnvironmentVariable("PIANOGUIA_HOME");
            if (string.IsNullOrEmpty(carpeta))
                carpeta = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".pianoguia");
            Instalacion instalacion = new Instalacion(carpeta);
            bool esEstaVersion;
            try
            {
                esEstaVersion = instalacion.ExtraerPrograma();
                instalacion.Reconocer();
            }
            catch (Exception e)
            {
                MessageBox.Show("No se ha podido preparar Keyven: " + e.Message, "Keyven",
                    MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            if (!instalacion.Completa())
            {
                using (VentanaInstalacion ventana = new VentanaInstalacion(instalacion, Dibujo(new Size(32, 32))))
                {
                    Application.Run(ventana);
                    if (!ventana.Instalada) return;
                }
            }
            if (esEstaVersion) Copiar(instalacion.Carpeta);
            Application.Run(new PianoGuia(conNavegador, instalacion));
        }
    }

    static Icon Dibujo(Size medida)
    {
        using (Stream recurso = Assembly.GetExecutingAssembly().GetManifestResourceStream("piano.ico"))
            return new Icon(recurso, medida);
    }

    static string Escritorio()
    {
        // La variable sirve para probar sin tocar el escritorio de verdad.
        string otro = Environment.GetEnvironmentVariable("KEYVEN_ESCRITORIO");
        return string.IsNullOrEmpty(otro) ? Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory) : otro;
    }

    /// Deja el ejecutable en el escritorio, y otra copia en la carpeta de datos para volver a
    /// instalar si se desinstala conservando las canciones.
    static void Copiar(string carpeta)
    {
        string yo = Application.ExecutablePath;
        foreach (string destino in new[] { Path.Combine(carpeta, "Keyven.exe"), Path.Combine(Escritorio(), "Keyven.exe") })
        {
            if (string.Equals(Path.GetFullPath(destino), yo, StringComparison.OrdinalIgnoreCase)) continue;
            try { File.Copy(yo, destino, true); }
            catch (IOException) { } // está en uso: se queda la que había
            catch (UnauthorizedAccessException) { }
        }
    }

    PianoGuia(bool conNavegador, Instalacion instalacion)
    {
        this.conNavegador = conNavegador;
        this.instalacion = instalacion;
        carpeta = instalacion.Carpeta;

        abrir.Enabled = false;
        abrir.Font = new Font(abrir.Font, FontStyle.Bold);
        abrir.Click += delegate { AbrirNavegador(); };
        ContextMenuStrip menu = new ContextMenuStrip();
        menu.Items.Add(abrir);
        actualizar.Click += delegate { Actualizar(); };
        menu.Items.Add(actualizar);
        menu.Items.Add("Salir", null, delegate { Cerrar(); });

        icono.Icon = Dibujo(SystemInformation.SmallIconSize);
        icono.Text = "Keyven: arrancando…";
        icono.ContextMenuStrip = menu;
        icono.DoubleClick += delegate { if (listo) AbrirNavegador(); };
        icono.Visible = true;

        // El servidor arranca en el primer tic, ya con la aplicación en marcha,
        // para poder avisar y salir si algo falla.
        reloj.Interval = 500;
        reloj.Tick += Vigilar;
        reloj.Start();
    }

    void Arrancar()
    {
        string programa = Path.Combine(carpeta, @"app\servidor.py");
        try
        {
            ProcessStartInfo info = new ProcessStartInfo(instalacion.Python, "\"" + programa + "\"");
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.RedirectStandardOutput = true;
            info.RedirectStandardError = true;
            info.StandardOutputEncoding = Encoding.UTF8;
            info.StandardErrorEncoding = Encoding.UTF8;
            info.EnvironmentVariables["PYTHONIOENCODING"] = "utf-8";
            info.EnvironmentVariables["PYTHONUNBUFFERED"] = "1";
            info.EnvironmentVariables["PIANOGUIA_HOME"] = carpeta;
            // Por si se desinstala: el que hay que borrar es el del escritorio.
            string acceso = Path.Combine(Escritorio(), "Keyven.exe");
            if (File.Exists(acceso)) info.EnvironmentVariables["KEYVEN_EXE"] = acceso;

            registro = new StreamWriter(Path.Combine(carpeta, "registro.txt"), false);
            registro.AutoFlush = true;
            servidor = new Process();
            servidor.StartInfo = info;
            servidor.OutputDataReceived += Anotar;
            servidor.ErrorDataReceived += Anotar;
            servidor.Start();
            servidor.BeginOutputReadLine();
            servidor.BeginErrorReadLine();
        }
        catch (Exception e)
        {
            instalacion.Desmarcar(); // la próxima vez se revisa y, si hace falta, se repara
            Fallar("No se ha podido arrancar: " + e.Message);
        }
    }

    void Actualizar()
    {
        actualizar.Enabled = false;
        icono.ShowBalloonTip(3000, "Keyven", "Actualizando el descargador de YouTube…", ToolTipIcon.Info);
        BackgroundWorker tarea = new BackgroundWorker();
        tarea.DoWork += delegate { instalacion.ActualizarDescargador(); };
        tarea.RunWorkerCompleted += delegate(object origen, RunWorkerCompletedEventArgs fin)
        {
            actualizar.Enabled = true;
            string mensaje = fin.Error == null ? "Listo. Se aplicará al volver a abrir Keyven."
                : "No se ha podido actualizar: " + fin.Error.Message;
            icono.ShowBalloonTip(5000, "Keyven", mensaje, ToolTipIcon.Info);
        };
        tarea.RunWorkerAsync();
    }

    void Anotar(object origen, DataReceivedEventArgs e)
    {
        if (e.Data == null) return;
        lock (registro) registro.WriteLine(e.Data);
    }

    void Vigilar(object origen, EventArgs e)
    {
        if (servidor == null)
        {
            Arrancar();
        }
        else if (servidor.HasExited)
        {
            if (servidor.ExitCode != 0)
            {
                instalacion.Desmarcar();
                Fallar("El programa se ha parado. Mira el detalle en\n" + Path.Combine(carpeta, "registro.txt"));
                return;
            }
            // Sin error: se ha cerrado la pestaña y el programa se apaga con ella.
            servidor.WaitForExit(); // para que las últimas líneas lleguen al registro
            Cerrar();
        }
        else if (!listo && Responde())
        {
            listo = true;
            abrir.Enabled = true;
            icono.Text = "Keyven en marcha";
            if (conNavegador) AbrirNavegador();
        }
    }

    /// Sin ventana donde escribirlo, los problemas se avisan con un mensaje.
    void Fallar(string mensaje)
    {
        reloj.Stop();
        MessageBox.Show(mensaje, "Keyven", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        Cerrar();
    }

    void Cerrar()
    {
        reloj.Stop();
        Despedirse();
        Parar();
        instalacion.Cancelar(); // por si estaba actualizando
        icono.Visible = false; // si no, el icono se queda junto al reloj hasta pasar el ratón
        icono.Dispose();
        ExitThread();
    }

    /// Avisa a las páginas abiertas en el navegador para que cierren su pestaña.
    void Despedirse()
    {
        if (!listo || servidor.HasExited) return;
        try
        {
            HttpWebRequest peticion = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:8765/api/salir");
            peticion.Proxy = null;
            peticion.Timeout = 2000;
            peticion.Method = "POST";
            peticion.ContentType = "application/json";
            peticion.ServicePoint.Expect100Continue = false;
            byte[] cuerpo = Encoding.ASCII.GetBytes("{}");
            using (Stream envio = peticion.GetRequestStream()) envio.Write(cuerpo, 0, cuerpo.Length);
            using (peticion.GetResponse()) { }
        }
        catch (WebException) { }
        catch (IOException) { }
    }

    void Parar()
    {
        try
        {
            if (servidor != null && !servidor.HasExited) servidor.Kill();
        }
        catch (InvalidOperationException) { }
    }

    static bool Responde()
    {
        try
        {
            HttpWebRequest peticion = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:8765/api/canciones");
            peticion.Proxy = null;
            peticion.Timeout = 700;
            using (HttpWebResponse r = (HttpWebResponse)peticion.GetResponse())
                return r.StatusCode == HttpStatusCode.OK;
        }
        catch (WebException) { return false; }
    }

    /// Web MIDI funciona en Chrome y Edge, así que se busca uno de los dos.
    static void AbrirNavegador()
    {
        string[] programas = { @"Google\Chrome\Application\chrome.exe", @"Microsoft\Edge\Application\msedge.exe" };
        foreach (string relativa in programas)
        {
            foreach (string variable in new[] { "ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA" })
            {
                string raiz = Environment.GetEnvironmentVariable(variable);
                if (raiz == null) continue;
                string exe = Path.Combine(raiz, relativa);
                if (File.Exists(exe))
                {
                    Process.Start(exe, Url);
                    return;
                }
            }
        }
        Process.Start(Url);
    }
}
