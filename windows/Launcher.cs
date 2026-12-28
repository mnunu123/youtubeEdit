// youtubeEdit.exe: 검은 콘솔 창 없이 서버를 켜는 작은 프로그램.
// 하는 일은 runtime\node.exe로 app\server\main.js를 실행하는 것뿐이다.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

[assembly: AssemblyTitle("youtubeEdit")]
[assembly: AssemblyProduct("youtubeEdit")]
[assembly: AssemblyVersion("VERSION.0")]
[assembly: AssemblyFileVersion("VERSION.0")]

static class Launcher
{
    [DllImport("user32.dll")]
    static extern bool AllowSetForegroundWindow(int processId);

    [STAThread]
    static int Main(string[] args)
    {
        string home = AppDomain.CurrentDomain.BaseDirectory;
        string node = Path.Combine(home, @"runtime\node.exe");
        string main = Path.Combine(home, @"app\server\main.js");
        if (!File.Exists(node) || !File.Exists(main))
        {
            Tell("프로그램 파일이 빠져 있습니다. 다시 설치해 주세요.");
            return 2;
        }

        // 낯선 값이 섞이지 않게 아는 인자만 넘긴다
        string flag = "";
        foreach (string arg in args) if (arg == "--serve" || arg == "--quit") flag = " " + arg;

        var info = new ProcessStartInfo(node, "\"" + main + "\"" + flag);
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.WorkingDirectory = home;

        try
        {
            using (Process server = Process.Start(info))
            {
                AllowSetForegroundWindow(-1); // 새로 여는 창이 다른 창 뒤에 숨지 않게 한다
                bool ended = server.WaitForExit(flag == " --quit" ? 15000 : 6000);
                if (!ended || server.ExitCode == 0) return 0;
                Tell("켜지 못했습니다. 자세한 이유는 이 파일에 적혀 있습니다.\n\n"
                    + Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"youtubeEdit\log.txt"));
                return server.ExitCode;
            }
        }
        catch (Exception error)
        {
            Tell("켜지 못했습니다.\n\n" + error.Message);
            return 1;
        }
    }

    static void Tell(string text)
    {
        // 자동 시험에서는 창을 띄우고 기다리지 않는다
        if (Environment.GetEnvironmentVariable("CI") != null) { Console.Error.WriteLine(text); return; }
        MessageBox.Show(text, "youtubeEdit", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }
}
