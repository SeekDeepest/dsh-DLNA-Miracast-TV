param([string]$Action = 'open', [int]$Width = 1920, [int]$Height = 1080)

Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;

public static class ScreenCastNative {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, IntPtr extra);

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
  public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
    public short dmSpecVersion;
    public short dmDriverVersion;
    public short dmSize;
    public short dmDriverExtra;
    public int dmFields;
    public int dmPositionX;
    public int dmPositionY;
    public int dmDisplayOrientation;
    public int dmDisplayFixedOutput;
    public short dmColor;
    public short dmDuplex;
    public short dmYResolution;
    public short dmTTOption;
    public short dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
    public short dmLogPixels;
    public int dmBitsPerPel;
    public int dmPelsWidth;
    public int dmPelsHeight;
    public int dmDisplayFlags;
    public int dmDisplayFrequency;
    public int dmICMMethod;
    public int dmICMIntent;
    public int dmMediaType;
    public int dmDitherType;
    public int dmReserved1;
    public int dmReserved2;
    public int dmPanningWidth;
    public int dmPanningHeight;
  }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
  public struct DISPLAY_DEVICE {
    public int cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
    public int StateFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
  }

  [DllImport("user32.dll", CharSet = CharSet.Ansi)]
  public static extern bool EnumDisplayDevices(string device, uint index, ref DISPLAY_DEVICE info, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Ansi)]
  public static extern bool EnumDisplaySettings(string device, int modeNum, ref DEVMODE mode);
  [DllImport("user32.dll", CharSet = CharSet.Ansi)]
  public static extern int ChangeDisplaySettingsEx(string device, ref DEVMODE mode, IntPtr hwnd, uint flags, IntPtr param);

  const int ENUM_CURRENT_SETTINGS = -1;
  const uint DISPLAY_DEVICE_ATTACHED_TO_DESKTOP = 0x1;
  const uint DISPLAY_DEVICE_PRIMARY_DEVICE = 0x4;
  const int DM_POSITION = 0x20;
  const int DM_PELSWIDTH = 0x80000;
  const int DM_PELSHEIGHT = 0x100000;
  const uint CDS_UPDATEREGISTRY = 0x1;
  const int DISP_CHANGE_SUCCESSFUL = 0;

  public static string Foreground() {
    IntPtr h = GetForegroundWindow();
    StringBuilder title = new StringBuilder(512);
    StringBuilder cls = new StringBuilder(256);
    GetWindowText(h, title, 512);
    GetClassName(h, cls, 256);
    return cls.ToString() + "|" + title.ToString();
  }

  public static void Cast() {
    keybd_event(0x5B, 0, 0, IntPtr.Zero);
    System.Threading.Thread.Sleep(60);
    keybd_event(0x4B, 0, 0, IntPtr.Zero);
    System.Threading.Thread.Sleep(90);
    keybd_event(0x4B, 0, 2, IntPtr.Zero);
    System.Threading.Thread.Sleep(60);
    keybd_event(0x5B, 0, 2, IntPtr.Zero);
  }

  // The wireless sink is only driven in a mode it accepts; Samsung 1080p panels
  // go black when the desktop pushes the laptop's own 1440p at them.
  public static string FixSecondary(int width, int height) {
    string report = "";
    int primaryRight = 0;
    var devices = new System.Collections.Generic.List<string>();
    for (uint i = 0; ; i++) {
      DISPLAY_DEVICE info = new DISPLAY_DEVICE();
      info.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE));
      if (!EnumDisplayDevices(null, i, ref info, 0)) break;
      if ((info.StateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP) == 0) continue;
      devices.Add(info.DeviceName + ":" + ((info.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE) != 0 ? "primary" : "secondary"));
      if ((info.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE) != 0) {
        DEVMODE current = new DEVMODE();
        current.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
        if (EnumDisplaySettings(info.DeviceName, ENUM_CURRENT_SETTINGS, ref current)) {
          primaryRight = current.dmPositionX + current.dmPelsWidth;
        }
      }
    }
    if (devices.Count < 2) return "attached=" + string.Join(",", devices.ToArray()) + " no-secondary";
    for (uint i = 0; ; i++) {
      DISPLAY_DEVICE info = new DISPLAY_DEVICE();
      info.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE));
      if (!EnumDisplayDevices(null, i, ref info, 0)) break;
      if ((info.StateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP) == 0) continue;
      if ((info.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE) != 0) continue;
      DEVMODE mode = new DEVMODE();
      mode.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
      if (!EnumDisplaySettings(info.DeviceName, ENUM_CURRENT_SETTINGS, ref mode)) continue;
      int wasWidth = mode.dmPelsWidth;
      int wasHeight = mode.dmPelsHeight;
      int wasX = mode.dmPositionX;
      mode.dmFields |= DM_PELSWIDTH | DM_PELSHEIGHT;
      mode.dmPelsWidth = width;
      mode.dmPelsHeight = height;
      if (mode.dmPositionX < 0) {
        mode.dmPositionX = primaryRight;
        mode.dmPositionY = 0;
        mode.dmFields |= DM_POSITION;
      }
      int code = ChangeDisplaySettingsEx(info.DeviceName, ref mode, IntPtr.Zero, CDS_UPDATEREGISTRY, IntPtr.Zero);
      report = info.DeviceName + " from " + wasWidth + "x" + wasHeight + "@" + wasX
        + " to " + width + "x" + height + " code=" + code
        + " attached=" + string.Join(",", devices.ToArray());
      if (code == DISP_CHANGE_SUCCESSFUL) return "ok " + report;
      return "failed " + report;
    }
    return "attached=" + string.Join(",", devices.ToArray()) + " no-secondary";
  }
}
'@

switch ($Action) {
  'open' {
    [ScreenCastNative]::Cast()
    Start-Sleep -Milliseconds 900
    [ScreenCastNative]::Foreground()
  }
  'foreground' {
    [ScreenCastNative]::Foreground()
  }
  'session' {
    $monitors = (Get-CimInstance -Namespace root\wmi -ClassName WmiMonitorID -ErrorAction SilentlyContinue | Measure-Object).Count
    $p2pAdapter = Get-NetAdapter -ErrorAction SilentlyContinue |
      Where-Object { $_.InterfaceDescription -like '*Wi-Fi Direct*' } |
      Select-Object -First 1
    $p2p = $p2pAdapter.Status
    $p2pSpeed = $p2pAdapter.LinkSpeed
    if (-not $p2p) { $p2p = 'none' }
    if (-not $p2pSpeed) { $p2pSpeed = '' }
    $sinks = @(Get-CimInstance -Namespace root\wmi -ClassName WmiMonitorID -ErrorAction SilentlyContinue |
      ForEach-Object { $_.InstanceName })
    [pscustomobject]@{ monitors = $monitors; p2p = $p2p; p2pSpeed = $p2pSpeed; displays = $sinks } | ConvertTo-Json -Compress -Depth 3
  }
  'screens' {
    Add-Type -AssemblyName System.Windows.Forms
    $items = @([System.Windows.Forms.Screen]::AllScreens | ForEach-Object {
      [pscustomobject]@{
        name = $_.DeviceName
        x = $_.Bounds.X
        y = $_.Bounds.Y
        width = $_.Bounds.Width
        height = $_.Bounds.Height
        primary = $_.Primary
      }
    })
    [pscustomobject]@{ count = $items.Count; screens = $items } | ConvertTo-Json -Compress -Depth 4
  }
  'fixsecondary' {
    # Extend mode drives the TV at the sink's native mode; when that differs from
    # the laptop panel the TV stays black, so pin secondary to 1080p.
    [ScreenCastNative]::FixSecondary($Width, $Height)
  }
  default {
    Write-Error "unknown action: $Action"
    exit 2
  }
}