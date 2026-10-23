#requires -Version 7.0
[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidateSet('install', 'uninstall')][string]$Phase,
  [Parameter(Mandatory)][string]$Installer,
  [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ExpectedInstallerSha256,
  [Parameter(Mandatory)][string]$AppDirectory,
  [Parameter(Mandatory)][string]$Output,
  [ValidateRange(30, 900)][int]$TimeoutSeconds = 300
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$script:Receipt = [ordered]@{
  schemaVersion = 1; phase = $Phase; workflowRun = $env:GITHUB_RUN_ID
  scope = 'actual-per-user-silent-nsis-lifecycle-with-owned-data-retention'
  passed = $false; installerUiSelectionVerified = $false; realModelRequests = 0
  humanApprovalRuns = 0; wslOrVmOperations = 0; processesKilled = 0
}
$canWriteOutput = $false
$productGuid = '994231d3-56c7-5379-ac0e-96c70eedf5e8'
$installKey = 'Software\' + $productGuid
$uninstallKey = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\' + $productGuid
$preferenceKey = 'Software\NCC\Tianpeng'
$views = @([Microsoft.Win32.RegistryView]::Registry64, [Microsoft.Win32.RegistryView]::Registry32)

function Require([bool]$Condition, [string]$Message) { if (-not $Condition) { throw $Message } }
function FullPath([string]$Path) {
  Require ([IO.Path]::IsPathRooted($Path) -and $Path -match '^[A-Za-z]:\\' -and $Path -notmatch '[\x00-\x1f"\x7f]') 'Use an ordinary absolute drive path'
  return [IO.Path]::GetFullPath($Path).TrimEnd('\')
}
function SamePath([string]$A, [string]$B) { return [string]::Equals((FullPath $A), (FullPath $B), [StringComparison]::OrdinalIgnoreCase) }
function Under([string]$Path, [string]$Root) { return $Path.StartsWith($Root.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase) }
function CheckParents([string]$Path) {
  $cursor = [IO.Path]::GetDirectoryName($Path)
  while ($cursor) {
    if ([IO.Directory]::Exists($cursor)) { $null = [NccInstallIdentity]::Get($cursor, $true) }
    else { Require (-not [IO.File]::Exists($cursor)) 'A parent is not a directory' }
    $parent = [IO.Directory]::GetParent($cursor)
    $cursor = if ($null -eq $parent) { $null } else { $parent.FullName }
  }
}
function Pin([string]$Path) {
  CheckParents $Path
  $id = [NccInstallIdentity]::Get($Path, $false)
  $item = Get-Item -LiteralPath $Path -Force
  return [ordered]@{ path = $Path; identity = $id; bytes = $item.Length; sha256 = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
}
function CheckPin($Value) {
  $actual = Pin $Value.path
  Require ($actual.identity -eq $Value.identity -and $actual.bytes -eq $Value.bytes -and $actual.sha256 -eq $Value.sha256) 'An owned file changed; retain the installation'
}
function WriteNewJson([string]$Path, $Value) {
  CheckParents $Path
  $bytes = [Text.UTF8Encoding]::new($false).GetBytes(($Value | ConvertTo-Json -Depth 16) + "`n")
  $stream = [IO.File]::Open($Path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
  try { $stream.Write($bytes, 0, $bytes.Length); $stream.Flush($true) } finally { $stream.Dispose() }
}
function ReadJson([string]$Path) {
  $pin = Pin $Path; Require ($pin.bytes -le 65536) 'Ownership receipt is too large'
  return Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json -AsHashtable
}
function ReadReg($Hive, $View, [string]$Path) {
  $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($Hive, $View)
  try {
    $key = $base.OpenSubKey($Path, $false)
    if ($null -eq $key) { return @{ exists = $false; data = @{} } }
    try {
      $data = @{}
      foreach ($name in @('InstallLocation', 'DisplayName', 'DisplayVersion', 'UninstallString', 'InstallMode')) {
        if ($key.GetValueNames() -contains $name) { $data[$name] = $key.GetValue($name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) }
      }
      return @{ exists = $true; data = $data }
    } finally { $key.Dispose() }
  } finally { $base.Dispose() }
}
function Registrations {
  foreach ($hive in @([Microsoft.Win32.RegistryHive]::CurrentUser, [Microsoft.Win32.RegistryHive]::LocalMachine)) {
    foreach ($view in $views) {
      @{ hive = $hive.ToString(); view = $view.ToString(); install = (ReadReg $hive $view $installKey); uninstall = (ReadReg $hive $view $uninstallKey) }
    }
  }
}
function NoProductProcesses {
  Require (@(Get-Process -Name Tianpeng -ErrorAction SilentlyContinue).Count -eq 0) 'A Tianpeng process exists; no installer/uninstaller will be invoked'
}
function OwnedRegistration {
  $records = @(Registrations)
  Require (@($records | Where-Object { $_.hive -eq 'LocalMachine' -and ($_.install.exists -or $_.uninstall.exists) }).Count -eq 0) 'Unexpected machine-wide registration'
  $owned = @($records | Where-Object { $_.hive -eq 'CurrentUser' -and ($_.install.exists -or $_.uninstall.exists) })
  Require ($owned.Count -ge 1) 'No per-user installation registration'
  $uninstaller = $null
  foreach ($record in $owned) {
    Require ($record.install.exists -and $record.uninstall.exists) 'Partial installation registration'
    Require (SamePath ([string]$record.install.data['InstallLocation']) $AppDirectory) 'InstallLocation is not the owned directory'
    Require ($record.uninstall.data['DisplayVersion'] -eq $expectedVersion) 'Unexpected installed version'
    Require ([string]$record.uninstall.data['DisplayName'] -match '^(天蓬巡迹|Tianpeng)(\s.*)?$') 'Unexpected installed product'
    $match = [regex]::Match([string]$record.uninstall.data['UninstallString'], '^"([^"]+)"\s+/currentuser\s*$')
    Require $match.Success 'Unexpected uninstall command; it will not be executed'
    $path = FullPath $match.Groups[1].Value
    Require ((SamePath ([IO.Path]::GetDirectoryName($path)) $AppDirectory) -and [IO.Path]::GetFileName($path) -match '^Uninstall .+\.exe$') 'Uninstaller is outside the owned installation'
    if ($null -ne $uninstaller) { Require (SamePath $path $uninstaller) 'Registry views disagree' }
    $uninstaller = $path
  }
  return @{ records = $records; uninstaller = $uninstaller }
}
function RunBounded([string]$Executable, [string]$Arguments, [scriptblock]$Postcondition) {
  $info = [Diagnostics.ProcessStartInfo]::new($Executable)
  $info.UseShellExecute = $false; $info.CreateNoWindow = $true; $info.Arguments = $Arguments
  $rootProcess = [Diagnostics.Process]::Start($info)
  Require ($null -ne $rootProcess) 'Process did not start'
  $null = $rootProcess.Handle
  $tracked = @{}; $tracked[$rootProcess.Id] = $rootProcess; $observed = @{}; $settled = 0
  $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
  try {
    while ([DateTime]::UtcNow -lt $deadline) {
      $snapshot = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name)
      do {
        $added = $false
        foreach ($entry in $snapshot) {
          $pidValue = [int]$entry.ProcessId
          if ($tracked.ContainsKey([int]$entry.ParentProcessId) -and -not $observed.ContainsKey($pidValue) -and -not $tracked.ContainsKey($pidValue)) {
            $observed[$pidValue] = [string]$entry.Name
            try { $child = [Diagnostics.Process]::GetProcessById($pidValue); $null = $child.Handle; $tracked[$pidValue] = $child; $added = $true } catch { }
          }
        }
        Require ($tracked.Count -le 64) 'Unexpected process fan-out; outcome is unknown'
      } while ($added)
      $alive = @($tracked.Values | Where-Object { -not $_.HasExited })
      $script:Receipt.processObservation = @{ rootPid = $rootProcess.Id; observedDescendants = $observed.Count; liveTrackedProcesses = $alive.Count }
      if ($rootProcess.HasExited -and $alive.Count -eq 0 -and (& $Postcondition)) { $settled++ } else { $settled = 0 }
      if ($settled -ge 2) {
        Require ($rootProcess.ExitCode -eq 0) 'Native installer/uninstaller returned a failure'
        $script:Receipt.processObservation.parentExitCode = $rootProcess.ExitCode
        $script:Receipt.processObservation.observedProcessExitCodes = @($tracked.Values | ForEach-Object {
          $processName = if ($_.Id -eq $rootProcess.Id) { [IO.Path]::GetFileName($Executable) } else { $observed[$_.Id] }
          @{ pid = $_.Id; name = $processName; exitCode = $_.ExitCode }
        })
        return
      }
      Start-Sleep -Milliseconds 250
    }
    throw [TimeoutException]::new('Bounded wait expired; processes and installation retained, no kill or retry')
  } finally { foreach ($process in $tracked.Values) { $process.Dispose() } }
}

try {
  Require ($IsWindows -and $env:GITHUB_ACTIONS -eq 'true' -and $env:RUNNER_OS -eq 'Windows' -and $env:RUNNER_ENVIRONMENT -eq 'github-hosted') 'Only an ephemeral GitHub-hosted Windows runner is allowed'
  if (-not ('NccInstallIdentity' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;
public static class NccInstallIdentity {
  [StructLayout(LayoutKind.Sequential)] struct Info { public uint attr, c1,c2,a1,a2,w1,w2,volume,sizeHigh,sizeLow,links,indexHigh,indexLow; }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern SafeFileHandle CreateFileW(string p,uint a,uint s,IntPtr x,uint d,uint f,IntPtr t);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetFileInformationByHandle(SafeFileHandle h,out Info i);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern uint GetFinalPathNameByHandleW(SafeFileHandle h,StringBuilder b,uint n,uint f);
  public static string Get(string path,bool directory) {
    using (var h=CreateFileW(path,0,7,IntPtr.Zero,3,0x02200000,IntPtr.Zero)) {
      if(h.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
      Info i;if(!GetFileInformationByHandle(h,out i)) throw new Win32Exception(Marshal.GetLastWin32Error());
      if((i.attr&0x400)!=0 || ((i.attr&0x10)!=0)!=directory || (!directory && i.links!=1)) throw new InvalidOperationException("Alias or unexpected file type refused");
      var b=new StringBuilder(32768);uint n=GetFinalPathNameByHandleW(h,b,32768,0);
      if(n==0 || n>=32768) throw new Win32Exception(Marshal.GetLastWin32Error());
      var actual=b.ToString();if(actual.StartsWith(@"\\?\")) actual=actual.Substring(4);
      if(!String.Equals(actual.TrimEnd('\\'),path.TrimEnd('\\'),StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Path alias refused");
      return i.volume.ToString("x8")+":"+i.indexHigh.ToString("x8")+i.indexLow.ToString("x8");
    }
  }
}
'@
  }
  $AppDirectory = FullPath $AppDirectory; $Installer = FullPath $Installer; $Output = FullPath $Output
  $installerName = [regex]::Match([IO.Path]::GetFileName($Installer), '^Tianpeng-(\d+\.\d+\.\d+-desktop\.\d+)-win-x64-development\.exe$')
  Require $installerName.Success 'Expected the fixed-pin Windows development installer filename'
  $expectedVersion = $installerName.Groups[1].Value
  $runRoot = FullPath $env:RUNNER_TEMP
  Require ((Under $AppDirectory $runRoot) -and (Under $Output $runRoot) -and -not (Under $Output $AppDirectory)) 'Installation and receipts require isolated RUNNER_TEMP paths'
  CheckParents $AppDirectory; CheckParents $Installer; CheckParents $Output
  Require (-not (Test-Path -LiteralPath $Output)) 'Never overwrite an existing verification receipt'
  $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Output)); CheckParents $Output; $canWriteOutput = $true
  $statePath = $AppDirectory + '.ncc-native-owner.json'
  $installerPin = Pin $Installer
  Require ($installerPin.sha256 -eq $ExpectedInstallerSha256.ToLowerInvariant()) 'Installer digest differs from the fixed release pin'
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $roaming = FullPath ([Environment]::GetFolderPath('ApplicationData'))
  $script:Receipt.installer = $installerPin; $script:Receipt.appDirectory = $AppDirectory
  $script:Receipt.expectedVersion = $expectedVersion
  $script:Receipt.userOnlyRequested = $true
  $script:Receipt.runnerIsAdministrator = ([Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  NoProductProcesses
  if ($Phase -eq 'install') {
    Require (-not (Test-Path -LiteralPath $statePath)) 'Installation slot already has an owner record'
    foreach ($record in @(Registrations)) { Require (-not $record.install.exists -and -not $record.uninstall.exists) 'Existing product registration; installation refused' }
    foreach ($view in $views) { Require (-not (ReadReg ([Microsoft.Win32.RegistryHive]::CurrentUser) $view $preferenceKey).exists) 'Existing product preference; installation refused' }
    foreach ($name in @('天蓬巡迹', 'Tianpeng', 'tianpeng-desktop')) { Require (-not (Test-Path -LiteralPath (Join-Path $roaming $name))) 'Existing product user data; installation refused' }
    foreach ($folder in @([Environment]::GetFolderPath('DesktopDirectory'), [Environment]::GetFolderPath('Programs'))) { Require (-not (Test-Path -LiteralPath (Join-Path $folder '天蓬巡迹.lnk'))) 'Existing product shortcut; installation refused' }
    if (Test-Path -LiteralPath $AppDirectory) { $null = [NccInstallIdentity]::Get($AppDirectory,$true); Require (@(Get-ChildItem -LiteralPath $AppDirectory -Force).Count -eq 0) 'Installation directory is not empty' }
    else { $null = [IO.Directory]::CreateDirectory($AppDirectory) }
    $directoryId = [NccInstallIdentity]::Get($AppDirectory,$true)
    $nonce = [Guid]::NewGuid().ToString('N')
    $productData = Join-Path $roaming '天蓬巡迹'; $unrelatedData = Join-Path $roaming ('ncc-native-unrelated-' + $nonce)
    foreach ($path in @($productData,$unrelatedData)) { CheckParents $path; Require (-not (Test-Path -LiteralPath $path)) 'Sentinel directory collision'; $null = [IO.Directory]::CreateDirectory($path) }
    $sentinels = @()
    foreach ($path in @((Join-Path $productData 'native-uninstall-retention.txt'),(Join-Path $unrelatedData 'unrelated-retention.txt'))) {
      [IO.File]::WriteAllText($path, 'Native installation fixture ' + $nonce, [Text.UTF8Encoding]::new($false)); $sentinels += ,(Pin $path)
    }
    $script:Receipt.command = @{ operation = 'install'; arguments = '/S /currentuser /D=<owned directory>'; directoryArgumentLast = $true }
    # NSIS requires an unquoted /D= path as the final argument, even with spaces.
    RunBounded $Installer ('/S /currentuser /D=' + $AppDirectory) { [IO.File]::Exists((Join-Path $AppDirectory 'Tianpeng.exe')) -and [IO.File]::Exists((Join-Path $AppDirectory 'resources\app.asar')) }
    NoProductProcesses; Require ([NccInstallIdentity]::Get($AppDirectory,$true) -eq $directoryId) 'Installation directory identity changed'
    $registration = OwnedRegistration
    $files = @((Pin (Join-Path $AppDirectory 'Tianpeng.exe')),(Pin (Join-Path $AppDirectory 'resources\app.asar')),(Pin $registration.uninstaller))
    foreach ($pin in $sentinels) { CheckPin $pin }
    $state = @{ schemaVersion = 1; status = 'installed'; run = $env:GITHUB_RUN_ID; sid = $sid; nonce = $nonce; appDirectory = $AppDirectory; directoryId = $directoryId; installer = $installerPin; files = $files; sentinels = $sentinels; productData = $productData; unrelatedData = $unrelatedData; installReceipt = $Output }
    WriteNewJson $statePath $state
    $script:Receipt.ownershipState = Pin $statePath; $script:Receipt.registration = $registration.records
    $preference = ReadReg ([Microsoft.Win32.RegistryHive]::CurrentUser) ([Microsoft.Win32.RegistryView]::Registry64) $preferenceKey
    $script:Receipt.silentRuntimeModeValue = $preference.data['InstallMode']
    $script:Receipt.actualInstallerExecuted = $true; $script:Receipt.productAndUnrelatedSentinelsPreserved = $true
  } else {
    $state = ReadJson $statePath
    Require ($state.schemaVersion -eq 1 -and $state.status -eq 'installed' -and $state.run -eq $env:GITHUB_RUN_ID -and $state.sid -eq $sid -and (SamePath $state.appDirectory $AppDirectory)) 'Ownership record does not match this runner/install slot'
    Require ([NccInstallIdentity]::Get($AppDirectory,$true) -eq $state.directoryId) 'Installation directory was replaced'
    $installReceiptPath = FullPath $state.installReceipt; Require (Under $installReceiptPath $runRoot) 'Install receipt is outside this runner'
    $installed = ReadJson $installReceiptPath; Require ($installed.passed -eq $true -and $installed.phase -eq 'install') 'Successful install receipt is required'
    CheckPin $installed.ownershipState; CheckPin $state.installer
    Require ($state.installer.sha256 -eq $installerPin.sha256) 'Install/uninstall installer pin differs'
    foreach ($pin in $state.files) { CheckPin $pin }
    Require ((SamePath $state.productData (Join-Path $roaming '天蓬巡迹')) -and (SamePath $state.unrelatedData (Join-Path $roaming ('ncc-native-unrelated-' + $state.nonce)))) 'Sentinel scope changed'
    foreach ($pin in $state.sentinels) { Require ((Under $pin.path $state.productData) -or (Under $pin.path $state.unrelatedData)) 'Sentinel is outside its owned scope'; CheckPin $pin }
    $registration = OwnedRegistration
    Require (SamePath $registration.uninstaller $state.files[2].path) 'Registered uninstaller changed'
    $script:Receipt.command = @{ operation = 'ordinary-uninstall'; arguments = '/S /currentuser'; keepAppDataOverride = $false; deleteAppDataOverride = $false }
    RunBounded $registration.uninstaller '/S /currentuser' {
      (-not (Test-Path -LiteralPath $AppDirectory)) -and (@((Registrations) | Where-Object { $_.install.exists -or $_.uninstall.exists }).Count -eq 0)
    }
    foreach ($pin in $state.sentinels) { CheckPin $pin }
    NoProductProcesses
    $script:Receipt.actualUninstallerExecuted = $true; $script:Receipt.appDirectoryRemoved = $true
    $script:Receipt.productDataRetained = $true; $script:Receipt.unrelatedDataRetained = $true
    $script:Receipt.sentinelsRetainedForEphemeralRunner = $true; $script:Receipt.registrationAbsent = $true
  }
  $script:Receipt.passed = $true
} catch {
  $script:Receipt.failure = $_.Exception.Message
  $script:Receipt.outcome = 'failed-or-unknown-retained-without-kill-or-retry'
} finally {
  $script:Receipt.recordedAt = [DateTime]::UtcNow.ToString('o')
  if ($canWriteOutput) { WriteNewJson $Output $script:Receipt }
  $script:Receipt | ConvertTo-Json -Depth 16
}
if (-not $script:Receipt.passed) { exit 1 }
