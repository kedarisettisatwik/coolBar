// CoolBar helper: the only part that talks to Windows itself.
// Reads one command per line on stdin (fields split by tabs), writes one JSON object per line on stdout.
// It hides the taskbar, and puts it back when told to, when stdin closes, or when the app dies.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32;

static class Helper
{
    // ---- Windows API
    delegate bool EnumProc(IntPtr h, IntPtr l);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] struct APPBARDATA { public int cbSize; public IntPtr hWnd; public uint msg, edge; public RECT rc; public IntPtr lParam; }
    [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor, rcWork; public uint flags; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public int pad; public int dx, dy; public uint data, flags, time; public IntPtr extra; }
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string c, string t);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int n);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int n);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] static extern IntPtr SetWindowLongPtr(IntPtr h, int i, IntPtr v);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int c, uint f);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO i);
    delegate bool MonitorProc(IntPtr m, IntPtr dc, ref RECT r, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorProc p, IntPtr l);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr m, int type, out uint x, out uint y);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, IntPtr extra);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool LockWorkStation();
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern bool IsClipboardFormatAvailable(uint f);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint RegisterClipboardFormat(string s);
    [DllImport("shell32.dll")] static extern IntPtr SHAppBarMessage(uint m, ref APPBARDATA d);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint p);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr p, uint f, StringBuilder s, ref int n);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)] static extern void SHCreateItemFromParsingName(string p, IntPtr b, [In] ref Guid g, [MarshalAs(UnmanagedType.Interface)] out IImageFactory o);
    [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, [In] ref Guid g, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore o);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
    [DllImport("gdi32.dll")] static extern int GetDIBits(IntPtr dc, IntPtr bmp, uint start, uint lines, byte[] bits, ref BITMAPINFO bi, uint use);
    [DllImport("gdi32.dll", EntryPoint = "GetObjectW")] static extern int GetObject(IntPtr h, int n, ref BITMAP b);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
    [DllImport("ole32.dll")] static extern int PropVariantClear(ref PROPVARIANT v);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern void SHChangeNotify(int what, uint how, string item, IntPtr other);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool MoveFileEx(string from, string to, uint how);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct FOLDERSETTINGS { public int size; public uint mask; public IntPtr view, template; public int templateSize; public IntPtr version, tip; public int tipSize; public IntPtr clsid; public uint flags; [MarshalAs(UnmanagedType.LPWStr)] public string icon; public int iconSize, index; public IntPtr logo; public int logoSize; }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHGetSetFolderCustomSettings(ref FOLDERSETTINGS s, string folder, uint how);
    [DllImport("powrprof.dll")] static extern bool SetSuspendState(bool hibernate, bool force, bool noWake);

    [StructLayout(LayoutKind.Sequential)] struct SIZE { public int W, H; }
    [StructLayout(LayoutKind.Sequential)] struct BITMAP { public int type, w, h, stride; public ushort planes, bpp; public IntPtr bits; }
    [StructLayout(LayoutKind.Sequential)] struct BITMAPINFO { public int size, w, h; public short planes, bpp; public int comp, image, x, y, used, important; public int c0, c1, c2; }
    [StructLayout(LayoutKind.Sequential)] struct PROPERTYKEY { public Guid id; public uint pid; }
    [StructLayout(LayoutKind.Sequential)] struct PROPVARIANT { public ushort vt, r1, r2, r3; public IntPtr p; public IntPtr p2; }
    [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IImageFactory { void GetImage(SIZE s, int flags, out IntPtr bmp); }
    [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore { void GetCount(out uint n); void GetAt(uint i, out PROPERTYKEY k); void GetValue(ref PROPERTYKEY k, out PROPVARIANT v); }

    // The desktop's own view, the way Explorer shows it. Only the slots that are used have real signatures.
    [ComImport, Guid("85CB6900-4D95-11CF-960C-0080C7F4EE85"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
    interface IShellWindows { void a(); void b(); void c(); void d(); void e(); void f(); void g(); void h(); [PreserveSig] int FindWindowSW([In] ref object place, [In] ref object root, int kind, out int hwnd, int options, [MarshalAs(UnmanagedType.IDispatch)] out object found); }
    [ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IServices { void QueryService([In] ref Guid service, [In] ref Guid kind, [MarshalAs(UnmanagedType.IUnknown)] out object found); }
    [ComImport, Guid("000214E2-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellBrowser { void a(); void b(); void c(); void d(); void e(); void f(); void g(); void h(); void i(); void j(); void k(); void l(); void QueryActiveShellView([MarshalAs(UnmanagedType.IUnknown)] out object view); }
    [ComImport, Guid("1AF3A467-214F-4298-908E-06B03E0B39F9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IFolderView2
    {
        void a1(); void a2(); void a3(); void a4(); void a5(); void a6(); void a7(); void a8(); void a9(); void a10(); void a11(); void a12(); void a13(); void a14();
        void b1(); void b2(); void b3(); void b4(); void b5(); void b6(); void b7();
        void SetCurrentFolderFlags(uint mask, uint flags); void GetCurrentFolderFlags(out uint flags);
        void c1(); void c2(); void c3(); void c4(); void c5(); void c6(); void c7(); void c8(); void c9();
        void SetViewModeAndIconSize(int mode, int size); void GetViewModeAndIconSize(out int mode, out int size);
    }

    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellLink
    {
        void a(); void b(); void c(); void d(); void e(); void f(); void g(); void h(); void i(); void j(); void k(); void l(); void m();
        void GetIconLocation([MarshalAs(UnmanagedType.LPWStr), Out] StringBuilder file, int size, out int index);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string file, int index);
    }

    // ---- output
    static readonly object gate = new object();
    static StreamWriter output;
    static void Say(string json) { lock (gate) { try { output.Write(json + "\n"); output.Flush(); } catch (IOException) { } } }
    static string Q(string s)
    {
        if (s == null) return "\"\"";
        var b = new StringBuilder("\"");
        foreach (char c in s)
            if (c == '"' || c == '\\') b.Append('\\').Append(c);
            else if (c < 32 || c == '\u2028' || c == '\u2029' || char.IsSurrogate(c)) b.Append("\\u").Append(((int)c).ToString("x4"));
            else b.Append(c);
        return b.Append('"').ToString();
    }
    static string lastError = "";
    static void Try(string what, Action run) { try { run(); } catch (Exception e) { if (what + e.Message == lastError) return; lastError = what + e.Message; Say("{\"type\":\"error\",\"what\":" + Q(what) + ",\"text\":" + Q(e.GetType().Name + ": " + e.Message) + "}"); } }

    static string Text(IntPtr h) { var s = new StringBuilder(512); GetWindowText(h, s, 512); return s.ToString(); }
    static string Class(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }

    // ---- taskbar, icons and work area
    static string StateFile { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CoolBar", "windows-state.txt"); } }
    static volatile bool shellHidden;
    static bool peek; // the taskbar is let back in, for the small icons that live there
    static int strip;
    static IEnumerable<IntPtr> Taskbars()
    {
        IntPtr h = FindWindow("Shell_TrayWnd", null);
        if (h != IntPtr.Zero) yield return h;
        h = IntPtr.Zero;
        while ((h = FindWindowEx(IntPtr.Zero, h, "Shell_SecondaryTrayWnd", null)) != IntPtr.Zero) yield return h;
    }
    static IntPtr DesktopIcons()
    {
        IntPtr view = FindWindowEx(FindWindow("Progman", null), IntPtr.Zero, "SHELLDLL_DefView", null);
        if (view == IntPtr.Zero) EnumWindows((h, l) => { if (Class(h) == "WorkerW") view = FindWindowEx(h, IntPtr.Zero, "SHELLDLL_DefView", null); return view == IntPtr.Zero; }, IntPtr.Zero);
        return view == IntPtr.Zero ? view : FindWindowEx(view, IntPtr.Zero, "SysListView32", null);
    }
    static APPBARDATA Bar(int state)
    {
        var d = new APPBARDATA { hWnd = FindWindow("Shell_TrayWnd", null), lParam = (IntPtr)state };
        d.cbSize = Marshal.SizeOf(d);
        return d;
    }
    static void Hide(int height)
    {
        strip = height;
        // The first hide writes down how Windows looked. A later one, after a crash, must not overwrite that.
        if (!File.Exists(StateFile))
        {
            var get = Bar(0);
            int icons = DesktopIcons() == IntPtr.Zero || IsWindowVisible(DesktopIcons()) ? 1 : 0;
            Directory.CreateDirectory(Path.GetDirectoryName(StateFile));
            File.WriteAllText(StateFile, (int)SHAppBarMessage(4, ref get) + " " + icons);
        }
        shellHidden = true;
        KeepHidden();
    }
    // Explorer brings the taskbar back now and then, and forgets everything when it restarts.
    static IntPtr taskbar;
    static int returns;
    static DateTime minute;
    static void KeepHidden()
    {
        var now = FindWindow("Shell_TrayWnd", null);
        if (now == IntPtr.Zero) return; // Explorer is starting again
        if (now != taskbar)
        {
            taskbar = now;
            Release();
            var set = Bar(1); // auto-hide, so Windows gives the taskbar's own strip back to other windows
            SHAppBarMessage(10, ref set);
        }
        Reserve();
        // Never a tug-of-war: if something keeps bringing the taskbar back, leave it to slide away by itself.
        if (DateTime.UtcNow - minute > TimeSpan.FromMinutes(1)) { minute = DateTime.UtcNow; returns = 0; }
        if (!peek && returns <= 10)
        {
            var back = Taskbars().Where(IsWindowVisible).ToList();
            if (back.Count > 0 && ++returns > 10) throw new Exception("the taskbar keeps coming back, leaving it for a minute");
            foreach (var h in back) ShowWindow(h, 0);
        }
    }

    // The room for the notch is asked for the way docked toolbars do it: once for each screen, and Windows itself keeps it free.
    static System.Windows.Forms.Control pump; // lives on a thread that answers Windows' messages
    static readonly List<System.Windows.Forms.NativeWindow> strips = new List<System.Windows.Forms.NativeWindow>();
    static string reserved = "";
    static void Reserve()
    {
        var want = new List<RECT>();
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr m, IntPtr dc, ref RECT r, IntPtr l) =>
        {
            uint x = 96, y = 96;
            if (GetDpiForMonitor(m, 0, out x, out y) != 0) y = 96;
            want.Add(new RECT { L = r.L, T = r.B - (int)Math.Round(strip * y / 96.0), R = r.R, B = r.B });
            return true;
        }, IntPtr.Zero);
        string key = string.Join(" ", want.Select(r => r.L + "," + r.T + "," + r.R + "," + r.B));
        if (key == reserved) return;
        Release();
        if (pump == null)
        {
            var up = new ManualResetEvent(false);
            var t = new Thread(() => { pump = new System.Windows.Forms.Control(); var made = pump.Handle; up.Set(); System.Windows.Forms.Application.Run(); }) { IsBackground = true };
            t.SetApartmentState(ApartmentState.STA);
            t.Start();
            up.WaitOne();
        }
        foreach (var r in want)
        {
            var window = new System.Windows.Forms.NativeWindow();
            pump.Invoke((Action)(() => window.CreateHandle(new System.Windows.Forms.CreateParams { Caption = "CoolBar strip", ExStyle = 0x80, X = r.L, Y = r.T, Width = r.R - r.L, Height = r.B - r.T, Style = unchecked((int)0x80000000) })));
            strips.Add(window);
            var d = new APPBARDATA { hWnd = window.Handle, msg = 0x8001, edge = 3, rc = r };
            d.cbSize = Marshal.SizeOf(d);
            SHAppBarMessage(0, ref d);
            SHAppBarMessage(2, ref d); // Windows moves it up if another toolbar is already there
            d.rc.T = d.rc.B - (r.B - r.T);
            SHAppBarMessage(3, ref d);
        }
        reserved = key;
        Say("{\"type\":\"note\",\"text\":" + Q("strips " + key) + "}");
    }
    static void Release()
    {
        foreach (var window in strips)
        {
            var d = new APPBARDATA { hWnd = window.Handle };
            d.cbSize = Marshal.SizeOf(d);
            SHAppBarMessage(1, ref d);
            pump.Invoke((Action)window.DestroyHandle);
        }
        strips.Clear();
        reserved = "";
    }
    static void Restore()
    {
        shellHidden = false;
        int state = 0, icons = 1;
        try
        {
            var n = File.ReadAllText(StateFile).Split(' ').Select(int.Parse).ToArray();
            state = n[0]; icons = n[n.Length - 1];
        }
        catch (Exception) { }
        Release();
        bool away = false;
        for (int i = 0; i < 40 && FindWindow("Shell_TrayWnd", null) == IntPtr.Zero; i++) { away = true; Thread.Sleep(500); }
        if (away) Thread.Sleep(4000); // Explorer is starting again: without it the taskbar would stay on auto-hide
        foreach (var h in Taskbars()) ShowWindow(h, 5);
        if (icons == 1 && DesktopIcons() != IntPtr.Zero) ShowWindow(DesktopIcons(), 5);
        // Switching auto-hide on and then back makes Windows work out the free area of every screen again.
        foreach (int n in new[] { 1, state }) { var set = Bar(n); SHAppBarMessage(10, ref set); }
        taskbar = IntPtr.Zero;
        try { File.Delete(StateFile); } catch (Exception) { }
    }

    // ---- a wallpaper of ours: a window that lives between the desktop icons and the Windows wallpaper
    [DllImport("user32.dll")] static extern IntPtr SetParent(IntPtr h, IntPtr parent);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint what);
    [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte alpha, uint flags);
    [DllImport("user32.dll")] static extern int MapWindowPoints(IntPtr from, IntPtr to, ref RECT r, int points);
    [StructLayout(LayoutKind.Sequential)] struct SPOT { public int X, Y; }
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(SPOT p, uint flags);
    [DllImport("user32.dll")] static extern bool RedrawWindow(IntPtr h, IntPtr r, IntPtr region, uint flags);
    [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW")] static extern IntPtr SendTimeout(IntPtr h, uint msg, IntPtr w, IntPtr l, uint flags, uint wait, out IntPtr done);
    static readonly Dictionary<IntPtr, IntPtr> walls = new Dictionary<IntPtr, IntPtr>(); // our window and its screen
    // Where it goes, and which window it has to stay behind.
    static IntPtr WallHome(out IntPtr behind)
    {
        behind = IntPtr.Zero;
        IntPtr desktop = FindWindow("Progman", null), done, home = IntPtr.Zero;
        if (desktop == IntPtr.Zero) return home;
        SendTimeout(desktop, 0x052C, (IntPtr)0xD, (IntPtr)1, 0, 1000, out done); // asks Explorer to give the wallpaper a window of its own
        // Since Windows 11 24H2 icons and wallpaper are both children of the desktop window.
        if (((long)GetWindowLongPtr(desktop, -20) & 0x200000) == 0)
            EnumWindows((h, l) => { if (FindWindowEx(h, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero) home = FindWindowEx(IntPtr.Zero, h, "WorkerW", null); return true; }, IntPtr.Zero);
        if (home != IntPtr.Zero) return home;
        behind = FindWindowEx(desktop, IntPtr.Zero, "SHELLDLL_DefView", null);
        return behind == IntPtr.Zero ? behind : desktop;
    }
    static void Wall(IntPtr h, int x, int y)
    {
        IntPtr behind, home = WallHome(out behind), screen = MonitorFromPoint(new SPOT { X = x, Y = y }, 2);
        var m = new MONITORINFO();
        m.cbSize = Marshal.SizeOf(m);
        bool ok = home != IntPtr.Zero && IsWindow(h) && GetMonitorInfo(screen, ref m);
        if (ok)
        {
            if (GetAncestor(h, 1) != home)
            {
                SetWindowLongPtr(h, -16, (IntPtr)(((long)GetWindowLongPtr(h, -16) & ~0x80CF0000L) | 0x40000000L)); // no frame, a child
                if (behind != IntPtr.Zero)
                {
                    SetWindowLongPtr(h, -20, (IntPtr)((long)GetWindowLongPtr(h, -20) | 0x80000)); // this desktop draws only layered windows
                    SetLayeredWindowAttributes(h, 0, 255, 2);
                }
                SetParent(h, home);
            }
            var r = m.rcMonitor;
            MapWindowPoints(IntPtr.Zero, home, ref r, 2);
            ok = SetWindowPos(h, behind, r.L, r.T, r.R - r.L, r.B - r.T, 0x0070) && GetAncestor(h, 1) == home; // shown, never active
        }
        if (ok) walls[h] = screen;
        Say("{\"type\":\"wall\",\"id\":" + (long)h + ",\"ok\":" + (ok ? "true" : "false") + "}");
    }
    // Explorer can put its own wallpaper window back on top, for example after the wallpaper changed.
    static void KeepWalls()
    {
        foreach (var h in walls.Keys.ToList())
        {
            if (!IsWindow(h)) { walls.Remove(h); continue; }
            IntPtr behind = FindWindowEx(GetAncestor(h, 1), IntPtr.Zero, "SHELLDLL_DefView", null);
            if (behind != IntPtr.Zero && GetWindow(h, 3) != behind && !walls.ContainsKey(GetWindow(h, 3))) SetWindowPos(h, behind, 0, 0, 0, 0, 0x0013);
        }
    }
    static void Unwall() // Windows draws its own wallpaper again; it was never changed
    {
        walls.Clear();
        IntPtr behind, home = WallHome(out behind);
        if (home != IntPtr.Zero) RedrawWindow(home, IntPtr.Zero, IntPtr.Zero, 0x0585);
    }

    // ---- Energy saver
    delegate uint PowerChanged(IntPtr context, uint type, IntPtr setting);
    [StructLayout(LayoutKind.Sequential)] struct POWERCALL { public PowerChanged Call; public IntPtr Context; }
    [StructLayout(LayoutKind.Sequential)] struct POWERSTATUS { public byte Line, Flag, Percent, Saver; public int Left, Full; }
    [DllImport("powrprof.dll")] static extern uint PowerSettingRegisterNotification(ref Guid what, uint flags, ref POWERCALL call, out IntPtr handle);
    [DllImport("kernel32.dll")] static extern bool GetSystemPowerStatus(out POWERSTATUS s);
    static POWERCALL power;
    static volatile bool saving;
    static void WatchPower()
    {
        power.Call = (context, type, setting) => { if (setting != IntPtr.Zero && Marshal.ReadInt32(setting, 16) == 4) saving = Marshal.ReadInt32(setting, 20) != 0; return 0; };
        var what = new Guid("550E8400-E29B-41D4-A716-446655440000"); // Windows 11 24H2 and later, also while plugged in
        IntPtr handle;
        PowerSettingRegisterNotification(ref what, 2, ref power, out handle);
    }
    static bool Saver { get { POWERSTATUS s; return saving || (GetSystemPowerStatus(out s) && s.Saver == 1); } }

    // ---- open windows
    static uint appPid;
    static IntPtr lastActive;
    static string lastWindows = "";
    static readonly Dictionary<uint, string> paths = new Dictionary<uint, string>();
    static readonly Dictionary<string, string> names = new Dictionary<string, string>();
    static string PathOf(uint pid)
    {
        string path;
        if (paths.TryGetValue(pid, out path)) return path;
        IntPtr p = OpenProcess(0x1000, false, pid);
        var s = new StringBuilder(1024);
        int n = s.Capacity;
        path = p != IntPtr.Zero && QueryFullProcessImageName(p, 0, s, ref n) ? s.ToString() : "";
        if (p != IntPtr.Zero) CloseHandle(p);
        return paths[pid] = path;
    }
    static string NameOf(string path, string title)
    {
        string name;
        if (names.TryGetValue(path, out name)) return name;
        try { name = FileVersionInfo.GetVersionInfo(path).FileDescription; } catch (Exception) { }
        if (string.IsNullOrWhiteSpace(name)) name = Path.GetFileNameWithoutExtension(path);
        return names[path] = string.IsNullOrWhiteSpace(name) ? title : name.Trim();
    }
    static string AppIdOf(IntPtr h)
    {
        var g = typeof(IPropertyStore).GUID;
        IPropertyStore store;
        if (SHGetPropertyStoreForWindow(h, ref g, out store) != 0) return "";
        var key = new PROPERTYKEY { id = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 };
        PROPVARIANT v;
        store.GetValue(ref key, out v);
        string id = v.vt == 31 ? Marshal.PtrToStringUni(v.p) : "";
        PropVariantClear(ref v);
        Marshal.ReleaseComObject(store);
        return id;
    }
    static bool OnTaskbar(IntPtr h)
    {
        if (!IsWindowVisible(h)) return false;
        long ex = (long)GetWindowLongPtr(h, -20);
        if ((ex & 0x80) != 0) return false; // tool window
        if (GetWindow(h, 4) != IntPtr.Zero && (ex & 0x40000) == 0) return false; // owned, unless it asks to be shown
        int cloaked;
        if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return false; // another desktop, or a sleeping Store app
        string c = Class(h);
        return c != "Progman" && c != "WorkerW" && c != "Shell_TrayWnd" && c != "Windows.UI.Core.CoreWindow" && Text(h) != "";
    }
    static void Windows()
    {
        var list = new List<string>();
        var alive = new HashSet<uint>();
        var covered = new HashSet<string>();
        EnumWindows((h, l) =>
        {
            Try("window", () => // one odd window must not hide all others
            {
                uint pid;
                GetWindowThreadProcessId(h, out pid);
                alive.Add(pid);
                if (pid == appPid || !OnTaskbar(h)) return;
                // shortcut: one window has to fill the screen; two halves side by side do not count
                RECT w;
                var on = new MONITORINFO();
                on.cbSize = Marshal.SizeOf(on);
                if (!IsIconic(h) && GetWindowRect(h, out w) && GetMonitorInfo(MonitorFromWindow(h, 2), ref on) && w.L <= on.rcWork.L && w.T <= on.rcWork.T && w.R >= on.rcWork.R && w.B >= on.rcWork.B)
                    covered.Add("[" + (on.rcMonitor.L + on.rcMonitor.R) / 2 + "," + (on.rcMonitor.T + on.rcMonitor.B) / 2 + "]");
                string path = PathOf(pid), title = Text(h), key = path, name = NameOf(path, title);
                if (Class(h) == "ApplicationFrameWindow") // Store apps all live in one Windows process: tell them apart by app id
                {
                    string id = AppIdOf(h);
                    if (id != "") { key = "shell:AppsFolder\\" + id; name = title; }
                }
                else if (Class(h) == "Chrome_WidgetWin_1") // a website installed as an app is its own app, not one more browser window
                {
                    string id = AppIdOf(h);
                    if (id.Contains("_crx_")) { key = "shell:AppsFolder\\" + id; name = title; }
                }
                list.Add("{\"id\":" + (long)h + ",\"key\":" + Q(key) + ",\"name\":" + Q(name) + ",\"title\":" + Q(title) + ",\"min\":" + (IsIconic(h) ? "true" : "false") + "}");
            });
            return true;
        }, IntPtr.Zero);
        foreach (var gone in paths.Keys.Where(p => !alive.Contains(p)).ToList()) paths.Remove(gone); // Windows gives the number to another program later
        list.Sort(StringComparer.Ordinal); // z-order changes on every click, which is not news
        IntPtr top = GetForegroundWindow();
        uint owner;
        GetWindowThreadProcessId(top, out owner);
        if (owner != appPid) lastActive = top; // a click on the notch must not make the app you were in look inactive
        string full = "false";
        RECT r;
        string topClass = Class(top);
        if (owner != appPid && topClass != "Progman" && topClass != "WorkerW" && topClass != "" && GetWindowRect(top, out r))
        {
            var m = new MONITORINFO();
            m.cbSize = Marshal.SizeOf(m);
            if (GetMonitorInfo(MonitorFromWindow(top, 2), ref m))
                // A window with a title bar is only maximised. The screen is named by its middle.
                if (IsWindowVisible(top) && ((long)GetWindowLongPtr(top, -16) & 0xC00000) != 0xC00000 && r.L <= m.rcMonitor.L && r.T <= m.rcMonitor.T && r.R >= m.rcMonitor.R && r.B >= m.rcMonitor.B) full = "[" + (m.rcMonitor.L + m.rcMonitor.R) / 2 + "," + (m.rcMonitor.T + m.rcMonitor.B) / 2 + "]";
        }
        string json = "{\"type\":\"windows\",\"active\":" + (long)lastActive + ",\"full\":" + full + ",\"covered\":[" + string.Join(",", covered.OrderBy(c => c)) + "],\"list\":[" + string.Join(",", list) + "]}";
        if (json != lastWindows) Say(lastWindows = json);
    }
    static void Activate(IntPtr h)
    {
        if (!IsWindow(h)) return;
        if (IsIconic(h)) ShowWindowAsync(h, 9);
        // Windows only lets a program that just had input bring a window forward. An empty mouse event counts.
        SendInput(1, new[] { new INPUT() }, Marshal.SizeOf(typeof(INPUT)));
        SetForegroundWindow(h);
    }
    static void Press(params byte[] keys)
    {
        foreach (byte k in keys) keybd_event(k, 0, k >= 0xA0 ? 1u : 0u, IntPtr.Zero);
        foreach (byte k in keys.Reverse()) keybd_event(k, 0, k >= 0xA0 ? 3u : 2u, IntPtr.Zero);
    }

    // ---- icons and installed apps
    static string Icon(string item, int size)
    {
        IImageFactory factory;
        var g = typeof(IImageFactory).GUID;
        SHCreateItemFromParsingName(item, IntPtr.Zero, ref g, out factory);
        IntPtr hbmp;
        factory.GetImage(new SIZE { W = size, H = size }, 4, out hbmp); // 4: the icon, never a picture of the contents
        Marshal.ReleaseComObject(factory);
        try
        {
            var info = new BITMAP();
            GetObject(hbmp, Marshal.SizeOf(info), ref info);
            var bi = new BITMAPINFO { size = 40, w = info.w, h = -Math.Abs(info.h), planes = 1, bpp = 32 };
            var bits = new byte[info.w * Math.Abs(info.h) * 4];
            IntPtr dc = GetDC(IntPtr.Zero);
            GetDIBits(dc, hbmp, 0, (uint)Math.Abs(info.h), bits, ref bi, 0);
            ReleaseDC(IntPtr.Zero, dc);
            // Old icons carry no transparency at all: without this they would come out invisible.
            bool clear = true;
            for (int i = 3; i < bits.Length && clear; i += 4) clear = bits[i] == 0;
            if (clear) for (int i = 3; i < bits.Length; i += 4) bits[i] = 255;
            using (var bmp = new Bitmap(info.w, Math.Abs(info.h), PixelFormat.Format32bppPArgb))
            {
                var data = bmp.LockBits(new Rectangle(0, 0, bmp.Width, bmp.Height), ImageLockMode.WriteOnly, PixelFormat.Format32bppPArgb);
                Marshal.Copy(bits, 0, data.Scan0, bits.Length);
                bmp.UnlockBits(data);
                using (var png = new MemoryStream()) { bmp.Save(png, ImageFormat.Png); return Convert.ToBase64String(png.ToArray()); }
            }
        }
        finally { DeleteObject(hbmp); }
    }
    static object Get(object o, string name, BindingFlags how, params object[] args) { return o.GetType().InvokeMember(name, how, null, o, args); }
    static void Apps()
    {
        object shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
        object folder = Get(shell, "NameSpace", BindingFlags.InvokeMethod, "shell:AppsFolder");
        object items = Get(folder, "Items", BindingFlags.InvokeMethod);
        int count = (int)Get(items, "Count", BindingFlags.GetProperty);
        var list = new List<string>();
        for (int i = 0; i < count; i++)
        {
            object item = Get(items, "Item", BindingFlags.InvokeMethod, i);
            string name = (string)Get(item, "Name", BindingFlags.GetProperty), id = "shell:AppsFolder\\" + (string)Get(item, "Path", BindingFlags.GetProperty);
            if (name.IndexOf("uninstall", StringComparison.OrdinalIgnoreCase) >= 0) continue;
            string target = "";
            try { target = Get(item, "ExtendedProperty", BindingFlags.InvokeMethod, "System.Link.TargetParsingPath") as string ?? ""; } catch (Exception) { }
            list.Add("{\"id\":" + Q(id) + ",\"name\":" + Q(name) + ",\"key\":" + Q(target.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? target : id) + "}");
        }
        Say("{\"type\":\"apps\",\"list\":[" + string.Join(",", list) + "]}");
    }

    // ---- the desktop icons stay Windows' own: here they only get their size, their grid and the look of the folders
    static string Own(string name) { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CoolBar", name); }
    static IFolderView2 DesktopView()
    {
        var windows = (IShellWindows)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("9BA05972-F6A8-11CF-A442-00A0C90A8F39")));
        object place = 0, root = null, found, browser, view;
        int hwnd;
        if (windows.FindWindowSW(ref place, ref root, 8, out hwnd, 1, out found) != 0 || found == null) throw new Exception("Explorer shows no desktop");
        Guid service = new Guid("4C96BE40-915C-11CF-99D3-00AA004AE837"), kind = typeof(IShellBrowser).GUID;
        ((IServices)found).QueryService(ref service, ref kind, out browser);
        ((IShellBrowser)browser).QueryActiveShellView(out view);
        return (IFolderView2)view;
    }
    static readonly object gridGate = new object(); // one at a time: the first change also writes down how it was
    const uint ARRANGE = 1, SNAP = 4;
    // Before the first change: how the icons were, for the uninstaller.
    static void Remember(IFolderView2 view)
    {
        if (File.Exists(Own("icons.txt"))) return;
        uint flags; int mode, size;
        view.GetCurrentFolderFlags(out flags);
        view.GetViewModeAndIconSize(out mode, out size);
        Directory.CreateDirectory(Own(""));
        File.WriteAllText(Own("icons.txt"), (flags & (ARRANGE | SNAP)) + " " + mode + " " + size);
    }
    static void Grid(string want)
    {
        var view = DesktopView();
        uint flags;
        view.GetCurrentFolderFlags(out flags);
        // "Auto arrange" is off in both, or nothing could be put where you like.
        if (want != "") { Remember(view); view.SetCurrentFolderFlags(ARRANGE | SNAP, flags = want == "1" ? SNAP : 0); }
        Say("{\"type\":\"grid\",\"on\":" + ((flags & SNAP) != 0 ? "true" : "false") + "}");
    }

    static IEnumerable<DirectoryInfo> MyFolders()
    {
        string root = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        return root == "" || !Directory.Exists(root) ? new DirectoryInfo[0] : new DirectoryInfo(root).GetDirectories().Where(d => (d.Attributes & (FileAttributes.Hidden | FileAttributes.System)) == 0);
    }
    static bool IsIcon(string line) { return System.Text.RegularExpressions.Regex.IsMatch(line, @"^\s*Icon(Resource|File|Index)\s*=", System.Text.RegularExpressions.RegexOptions.IgnoreCase); }
    static string Ini(string folder) { return Path.Combine(folder, "desktop.ini"); }
    // "" has the plain Windows icon, "other" one that somebody else chose, anything else is ours.
    static string Look(string folder)
    {
        if (!File.Exists(Ini(folder))) return "";
        string line = File.ReadAllLines(Ini(folder), Encoding.Default).FirstOrDefault(l => IsIcon(l) && !l.TrimStart().StartsWith("IconIndex", StringComparison.OrdinalIgnoreCase));
        if (line == null) return "";
        string file = line.Substring(line.IndexOf('=') + 1).Split(',')[0].Trim();
        return file.StartsWith(Own("icons") + "\\", StringComparison.OrdinalIgnoreCase) ? Path.GetFileNameWithoutExtension(file) : "other";
    }
    static void Folders()
    {
        var list = new List<string>();
        foreach (var d in MyFolders()) { string look = "other"; Try("folder", () => { look = Look(d.FullName); if (!nudged && look != "" && look != "other") Nudge(d.FullName, Path.Combine(Own("icons"), look + ".ico")); }); list.Add("{\"path\":" + Q(d.FullName) + ",\"name\":" + Q(d.Name) + ",\"look\":" + Q(look) + "}"); }
        nudged = true;
        Say("{\"type\":\"folders\",\"list\":[" + string.Join(",", list) + "]}");
    }
    // A folder gets its icon the way Windows' own "Change icon" does it: one line in a hidden desktop.ini. Other lines in that file stay.
    static void Dress(string folder, string icon)
    {
        if (!MyFolders().Any(d => d.FullName == folder)) return;
        string look = Look(folder), ini = Ini(folder);
        if (look == "other" || (look == "" && icon == "")) return;
        var info = new DirectoryInfo(folder);
        var lines = File.Exists(ini) ? File.ReadAllLines(ini, Encoding.Default).Where(l => !IsIcon(l)).ToList() : new List<string>();
        int at = lines.FindIndex(l => l.Trim().Equals("[.ShellClassInfo]", StringComparison.OrdinalIgnoreCase));
        if (icon != "")
        {
            if (at < 0) { lines.Insert(0, "[.ShellClassInfo]"); at = 0; }
            lines.Insert(at + 1, "IconResource=" + icon + ",0");
        }
        if (lines.All(l => l.Trim() == "" || l.Trim().StartsWith("[")))
        {
            if (File.Exists(ini)) File.SetAttributes(ini, FileAttributes.Normal);
            File.Delete(ini);
            info.Attributes &= ~FileAttributes.ReadOnly;
        }
        else
        {
            // Finished next to it and swapped in, so Explorer never reads a half-written one and remembers "no icon".
            string made = ini + ".new";
            File.WriteAllLines(made, lines, Encoding.Unicode);
            File.SetAttributes(made, FileAttributes.Hidden | FileAttributes.System);
            if (File.Exists(ini)) File.SetAttributes(ini, FileAttributes.Hidden);
            if (!MoveFileEx(made, ini, 1)) { int error = Marshal.GetLastWin32Error(); File.Delete(made); throw new System.ComponentModel.Win32Exception(error); }
        }
        Nudge(folder, icon);
    }
    // Explorer keeps the icon it showed last. Taking the folder's mark away and giving it back makes it read desktop.ini again.
    static void Nudge(string folder, string icon)
    {
        var info = new DirectoryInfo(folder);
        info.Attributes &= ~FileAttributes.ReadOnly;
        SHChangeNotify(0x800, 0x1005, folder, IntPtr.Zero);
        if (icon != "")
        {
            info.Attributes |= FileAttributes.ReadOnly; // Explorer only reads desktop.ini in folders with this mark; files inside stay writable
            // The call behind Windows' own "Change icon" button, which also clears what Explorer remembers.
            var set = new FOLDERSETTINGS { size = Marshal.SizeOf(typeof(FOLDERSETTINGS)), mask = 0x10, icon = icon };
            SHGetSetFolderCustomSettings(ref set, folder, 2);
            SHChangeNotify(0x800, 0x1005, folder, IntPtr.Zero);
        }
        SHChangeNotify(0x2000, 0x1005, folder, IntPtr.Zero);
    }
    static bool nudged; // done once at the start, for a folder that got stuck
    // ---- app shortcuts. Only the line that names the icon changes. The shortcut as it was is kept, and its logo is always taken from there.
    static string Mine { get { return Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory); } }
    static string Shared { get { return Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory); } }
    static string SharedIcons { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "CoolBar", "icons"); } }
    static bool IsOurs(string link) { string at = Path.GetDirectoryName(link); return link.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase) && (at == Mine || at == Shared) && File.Exists(link); }
    static object OpenLink(string file) { object link = Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("00021401-0000-0000-C000-000000000046"))); ((System.Runtime.InteropServices.ComTypes.IPersistFile)link).Load(file, 0); return link; }
    static string IconOf(string file, out int index) { object link = OpenLink(file); var s = new StringBuilder(1024); ((IShellLink)link).GetIconLocation(s, s.Capacity, out index); Marshal.FinalReleaseComObject(link); return s.ToString(); }
    static void SaveIcon(string file, string icon, int index)
    {
        object link = OpenLink(file);
        try { ((IShellLink)link).SetIconLocation(icon, index); ((System.Runtime.InteropServices.ComTypes.IPersistFile)link).Save(file, true); }
        finally { Marshal.FinalReleaseComObject(link); }
    }
    static void SetIcon(string file, string icon, int index)
    {
        try
        {
#if TEST
            throw new UnauthorizedAccessException();
#endif
#pragma warning disable 162
            SaveIcon(file, icon, index);
        }
        catch (UnauthorizedAccessException)
        {
            // An installer made this shortcut, and only administrators may write to it. The folder is yours though, so a changed copy can take its place.
            string copy = file + ".new";
            try
            {
                File.Copy(file, copy, true);
                File.SetAttributes(copy, FileAttributes.Normal);
                SaveIcon(copy, icon, index);
                if (!MoveFileEx(copy, file, 1)) throw new System.ComponentModel.Win32Exception();
            }
            finally { File.Delete(copy); }
        }
        SHChangeNotify(0x2000, 0x1005, file, IntPtr.Zero);
    }
    // Our icon files are called app-(style)-(which shortcut).ico
    static System.Text.RegularExpressions.Match Worn(string link)
    {
        int index;
        string icon = Environment.ExpandEnvironmentVariables(IconOf(link, out index)), at = icon == "" ? "" : Path.GetDirectoryName(icon);
        return System.Text.RegularExpressions.Regex.Match(at.Equals(Own("icons"), StringComparison.OrdinalIgnoreCase) || at.Equals(SharedIcons, StringComparison.OrdinalIgnoreCase) ? Path.GetFileName(icon) : "", "^app-([a-z]+)-([0-9a-f]{12})\\.ico$");
    }
    static string Kept(string id) { return Path.Combine(Own("shortcuts"), id + ".lnk"); }
    static void Shortcuts()
    {
        var list = new List<string>();
        foreach (string root in new[] { Mine, Shared })
            if (root != "" && Directory.Exists(root))
                foreach (string f in Directory.GetFiles(root, "*.lnk"))
                    Try("shortcut", () => list.Add("{\"path\":" + Q(f) + ",\"look\":" + Q(Worn(f).Groups[1].Value) + ",\"shared\":" + (root == Shared ? "true" : "false") + "}"));
        Say("{\"type\":\"shortcuts\",\"list\":[" + string.Join(",", list) + "]}");
    }
    static void Logo(string link)
    {
        if (!IsOurs(link)) return;
        string id = Worn(link).Groups[2].Value;
        if (id == "") using (var sha = System.Security.Cryptography.SHA1.Create()) id = string.Concat(sha.ComputeHash(File.ReadAllBytes(link)).Take(6).Select(b => b.ToString("x2")));
        if (!File.Exists(Kept(id)))
        {
            Directory.CreateDirectory(Own("shortcuts"));
            File.Copy(link, Kept(id));
            File.SetAttributes(Kept(id), FileAttributes.Normal);
            if (Worn(link).Success) SetIcon(Kept(id), "", 0); // the kept one is lost: the icon of the app itself is the best guess
        }
        Say("{\"type\":\"logo\",\"path\":" + Q(link) + ",\"id\":" + Q(id) + ",\"png\":\"" + Icon(Kept(id), 256) + "\"}");
    }
    static readonly List<string> waiting = new List<string>(); // changes to shortcuts of all users, for one question to the administrator
    static void DressApp(string link, string icon)
    {
        if (!IsOurs(link)) return;
        int index = 0;
        if (icon == "") // back to how it was
        {
            string id = Worn(link).Groups[2].Value;
            if (id == "") return;
            if (File.Exists(Kept(id))) icon = IconOf(Kept(id), out index);
        }
        if (Path.GetDirectoryName(link) == Shared) lock (waiting) waiting.Add(link + "\t" + icon + "\t" + index);
        else SetIcon(link, icon, index);
    }
    static void Elevated(string arguments)
    {
        try { using (var p = Process.Start(new ProcessStartInfo(Assembly.GetExecutingAssembly().Location, arguments) { UseShellExecute = true, Verb = "runas", WindowStyle = ProcessWindowStyle.Hidden })) p.WaitForExit(); }
        catch (System.ComponentModel.Win32Exception e) { if (e.NativeErrorCode != 1223) throw; } // 1223: the answer was no
    }
    static void RunShared()
    {
        string file = Own("shared.txt");
        lock (waiting) { if (waiting.Count == 0) return; File.WriteAllLines(file, waiting); waiting.Clear(); }
        Elevated("shared \"" + file + "\"");
        File.Delete(file);
        Shortcuts();
    }
    // Runs as administrator. Touches nothing but shortcuts on the shared desktop.
    static void ChangeShared(string file)
    {
        foreach (string line in File.ReadAllLines(file))
        {
            var part = line.Split('\t');
            if (part.Length != 3 || !IsOurs(part[0]) || Path.GetDirectoryName(part[0]) != Shared) continue;
            string icon = part[1], name = icon == "" ? "" : Path.GetFileName(icon);
            if (System.Text.RegularExpressions.Regex.IsMatch(name, "^app-[a-z]+-[0-9a-f]{12}\\.ico$")) // where every user of this PC can see it
            {
                Directory.CreateDirectory(SharedIcons);
                File.Copy(icon, Path.Combine(SharedIcons, name), true);
                icon = Path.Combine(SharedIcons, name);
            }
            try { SetIcon(part[0], icon, int.Parse(part[2])); } catch (Exception) { }
        }
    }
    const string ARROWS = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Icons", EMPTY = "%windir%\\System32\\shell32.dll,-50";
    static bool ArrowsHidden { get { using (var key = Registry.LocalMachine.OpenSubKey(ARROWS)) return key != null && EMPTY.Equals(key.GetValue("29", "", RegistryValueOptions.DoNotExpandEnvironmentNames)); } }
    static void Arrows() { Say("{\"type\":\"arrows\",\"on\":" + (ArrowsHidden ? "false" : "true") + "}"); }
    static void SetArrows(bool show)
    {
        using (var key = Registry.LocalMachine.CreateSubKey(ARROWS))
            if (!show) key.SetValue("29", EMPTY, RegistryValueKind.ExpandString);
            else if (ArrowsHidden) key.DeleteValue("29");
    }

    // For the uninstaller: folders, icon size and grid as they were.
    static void Undo()
    {
        foreach (var d in MyFolders()) try { Dress(d.FullName, ""); } catch (Exception) { }
        foreach (string root in new[] { Mine, Shared }) if (root != "" && Directory.Exists(root)) foreach (string f in Directory.GetFiles(root, "*.lnk")) try { DressApp(f, ""); } catch (Exception) { }
        bool shared = waiting.Count > 0;
        if (shared || ArrowsHidden) try { File.WriteAllLines(Own("shared.txt"), waiting); Elevated("undo-shared \"" + Own("shared.txt") + "\""); File.Delete(Own("shared.txt")); } catch (Exception) { }
        try
        {
            var n = File.ReadAllText(Own("icons.txt")).Split(' ').Select(int.Parse).ToArray();
            var view = DesktopView();
            view.SetViewModeAndIconSize(n[1], n[2]);
            view.SetCurrentFolderFlags(ARRANGE | SNAP, (uint)n[0]);
            File.Delete(Own("icons.txt"));
        }
        catch (Exception) { }
        // If the administrator said no, the shared shortcuts still need these.
        if (!Directory.Exists(Shared) || !Directory.GetFiles(Shared, "*.lnk").Any(f => { try { return Worn(f).Success; } catch (Exception) { return false; } })) foreach (string d in new[] { "icons", "shortcuts" }) try { Directory.Delete(Own(d), true); } catch (Exception) { }
    }

    // ---- microphone, camera and battery
    static string lastSensors = "";
    static bool InUse(string what)
    {
        const string root = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\";
        foreach (string place in new[] { root + what, root + what + "\\NonPackaged" })
            using (var key = Registry.CurrentUser.OpenSubKey(place))
                if (key != null)
                    foreach (string name in key.GetSubKeyNames())
                        using (var app = key.OpenSubKey(name))
                        {
                            object start = app.GetValue("LastUsedTimeStart"), stop = app.GetValue("LastUsedTimeStop");
                            if (start is long && stop is long && (long)start > 0 && (long)stop == 0) return true;
                        }
        return false;
    }
    static void ReportSensors()
    {
        string json = "{\"type\":\"sensors\",\"mic\":" + (InUse("microphone") ? "true" : "false") + ",\"camera\":" + (InUse("webcam") ? "true" : "false") + ",\"battery\":" + ((System.Windows.Forms.SystemInformation.PowerStatus.BatteryChargeStatus & System.Windows.Forms.BatteryChargeStatus.NoSystemBattery) == 0 ? "true" : "false") + ",\"saver\":" + (Saver ? "true" : "false") + "}";
        if (json != lastSensors) Say(lastSensors = json);
    }

    // ---- clipboard: says that it changed, never what is in it
    static uint lastClip;
    static uint secret1, secret2;
    static void Clip()
    {
        uint n = GetClipboardSequenceNumber();
        if (n == lastClip) return;
        bool first = lastClip == 0;
        lastClip = n;
        // Password managers mark what they copy with these, so that nobody keeps it.
        bool secret = IsClipboardFormatAvailable(secret1) || IsClipboardFormatAvailable(secret2);
        if (!first) Say("{\"type\":\"clipboard\",\"secret\":" + (secret ? "true" : "false") + "}");
    }

    // The usual version call answers "Windows 8" to programs like this one.
    static int Build { get { int n; using (var k = Registry.LocalMachine.OpenSubKey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion")) return k != null && int.TryParse(k.GetValue("CurrentBuildNumber") as string, out n) ? n : 0; } }

    // Icons are drawn one after another on a thread of their own: a few hundred at once would stall the machine.
    static readonly Queue<string> wanted = new Queue<string>();
    static bool drawing;
    static void Draw(string item)
    {
        lock (wanted) { wanted.Enqueue(item); if (drawing) return; drawing = true; }
        Background("icons", () =>
        {
            while (true)
            {
                string next;
                lock (wanted) { if (wanted.Count == 0) { drawing = false; return; } next = wanted.Dequeue(); }
                string png = "";
                try { png = Icon(next, 48); } catch (Exception) { } // no icon: the notch shows a letter
                Say("{\"type\":\"icon\",\"key\":" + Q(next) + ",\"png\":\"" + png + "\"}");
            }
        });
    }

    static void Background(string what, Action run)
    {
        var t = new Thread(() => Try(what, run)) { IsBackground = true };
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
    }

    static void Do(string[] c)
    {
        Func<int, string> arg = i => c.Length > i ? c[i] : "";
        Func<int, IntPtr> window = i => (IntPtr)long.Parse(arg(i));
        switch (c[0])
        {
            case "hide": Hide(int.Parse(arg(1))); break;
            case "restore": Restore(); break;
            case "folders": Background("folders", Folders); break;
            case "grid": Background("grid", () => { lock (gridGate) Grid(arg(1)); }); break;
            case "dress": Dress(arg(1), arg(2)); break;
            case "shortcuts": Background("shortcuts", Shortcuts); break;
            case "logo": Background("logo", () => Logo(arg(1))); break;
            case "dressApp": Try("icon of " + Path.GetFileName(arg(1)), () => DressApp(arg(1), arg(2))); break;
            case "shared": Background("shared", RunShared); break;
            case "arrows": Background("arrows", () => { if (arg(1) != "") Elevated("arrows " + (arg(1) == "1" ? "1" : "0")); Arrows(); }); break;
            case "small": Background("small", () => { lock (gridGate) { var view = DesktopView(); Remember(view); view.SetViewModeAndIconSize(1, 32); } }); break;
            case "undress": foreach (var d in MyFolders()) Try("undress", () => Dress(d.FullName, "")); break;
            case "activate": Activate(window(1)); break;
            case "minimise": ShowWindowAsync(window(1), 6); break;
            case "close": PostMessage(window(1), 0x10, IntPtr.Zero, IntPtr.Zero); break; // asks, like the X button, so unsaved work still gets its question
            case "launch": Process.Start(new ProcessStartInfo("explorer.exe", "\"" + arg(1).Replace("\"", "") + "\"") { UseShellExecute = true }); break;
            case "apps": Background("apps", Apps); break;
            case "icon": Draw(arg(1)); break;
            case "snip": Press(0x5B, 0x10, (byte)'S'); break; // Win+Shift+S, the Windows snipping tool
            case "peek": peek = arg(1) == "1"; if (peek) foreach (var h in Taskbars()) ShowWindow(h, 5); break;
            case "quick": Press(0x5B, (byte)'A'); break; // Win+A, the quick settings of Windows
            case "notifications": Press(0x5B, (byte)(Build >= 22000 ? 'N' : 'A')); break;
            case "lock": LockWorkStation(); break;
            case "sleep": Background("sleep", () => SetSuspendState(false, false, false)); break;
            case "restart": Restore(); Process.Start("shutdown.exe", "/r /t 0"); break;
            case "shutdown": Restore(); Process.Start("shutdown.exe", "/s /t 0"); break;
            case "wall": Wall((IntPtr)long.Parse(arg(1)), int.Parse(arg(2)), int.Parse(arg(3))); break;
            case "unwall": Unwall(); break;
            case "refresh": lastWindows = lastSensors = ""; break;
        }
    }

    [STAThread]
    static int Main(string[] args)
    {
        try { SetProcessDpiAwarenessContext((IntPtr)(-4)); } catch (EntryPointNotFoundException) { SetProcessDPIAware(); } // real pixels on every screen
        output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        if (args.Length == 1 && args[0] == "restore") { Restore(); return 0; }
        if (args.Length == 1 && args[0] == "undo") { Undo(); return 0; }
        if (args.Length == 2 && args[0] == "arrows") { SetArrows(args[1] == "1"); return 0; }
        if (args.Length == 2 && args[0] == "shared") { ChangeShared(args[1]); return 0; }
        if (args.Length == 2 && args[0] == "undo-shared") { ChangeShared(args[1]); SetArrows(true); try { Directory.Delete(SharedIcons, true); } catch (Exception) { } return 0; }
        if (args.Length != 1 || !uint.TryParse(args[0], out appPid)) return 2;
        Try("power", WatchPower);
        secret1 = RegisterClipboardFormat("ExcludeClipboardContentFromMonitorProcessing");
        secret2 = RegisterClipboardFormat("Clipboard Viewer Ignore");
        var commands = new Queue<string>();
        bool ended = false;
        var wake = new AutoResetEvent(false);
        var reader = new Thread(() =>
        {
            var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
            string line;
            try { while ((line = input.ReadLine()) != null) { lock (commands) commands.Enqueue(line); wake.Set(); } } catch (IOException) { }
            ended = true;
            wake.Set();
        }) { IsBackground = true };
        reader.Start();
        Process app = null;
        try { app = Process.GetProcessById((int)appPid); } catch (ArgumentException) { ended = true; }
        AppDomain.CurrentDomain.ProcessExit += (s, e) => { if (shellHidden) Restore(); };
        for (int tick = 0; !ended && !app.HasExited; tick++)
        {
            while (true)
            {
                string line;
                lock (commands) { if (commands.Count == 0) break; line = commands.Dequeue(); }
                Try(line.Split('\t')[0], () => Do(line.Split('\t')));
            }
            if (shellHidden && tick % 4 == 0) Try("keep", KeepHidden);
            Try("windows", Windows);
            Try("clipboard", Clip);
            if (tick % 4 == 0) { Try("sensors", ReportSensors); Try("walls", KeepWalls); }
            wake.WaitOne(300);
        }
        if (shellHidden || File.Exists(StateFile)) Restore();
        return 0;
    }
}
