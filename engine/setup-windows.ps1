# CreatorPilot AI Studio - local engine setup (Windows)
# Works with an NVIDIA GPU (CUDA), an Intel GPU (XPU) and the CPU.
#
# Run this once in PowerShell after you install Python 3.10, 3.11 or 3.12 (64-bit) from python.org:
#   powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\Programs\CreatorPilot AI Studio\engine\setup-windows.ps1"
# or from a source checkout:
#   powershell -ExecutionPolicy Bypass -File engine\setup-windows.ps1
# For a specific Python interpreter:
#   powershell -ExecutionPolicy Bypass -File engine\setup-windows.ps1 -Python "C:\Path\To\python.exe"
# For a specific backend:
#   powershell -ExecutionPolicy Bypass -File engine\setup-windows.ps1 -Backend CPU
#
# What it does:
#   1. Finds a compatible 64-bit Python (3.10, 3.11 or 3.12).
#   2. Creates a virtual environment inside the engine folder.
#   3. Installs PyTorch for the selected backend into that environment:
#        Auto  - CUDA when an NVIDIA GPU is found, CPU otherwise
#        CUDA  - NVIDIA GPU wheel (cu128)
#        XPU   - Intel GPU wheel (Arc / Core Ultra). Falls back to the CPU when XPU is not available.
#        CPU   - CPU wheel. Works on every computer.
#   4. Installs diffusers, transformers, accelerate, safetensors and Pillow.
#   5. Runs the engine self-check (worker.py --hello) and stops if the check does not pass.
#   6. Points CreatorPilot at the new environment (CP_PYTHON).
# It does not download any model. Models are installed in CreatorPilot -> Models.
param(
  [string]$Python = "",
  [ValidateSet("Auto", "CUDA", "XPU", "CPU")]
  [string]$Backend = "Auto",
  [string]$CudaIndex = "https://download.pytorch.org/whl/cu128",
  [string]$XpuIndex = "https://download.pytorch.org/whl/xpu",
  [string]$CpuIndex = "https://download.pytorch.org/whl/cpu"
)

# Windows PowerShell 5.1 turns any text that a native tool writes to stderr into a
# terminating error when $ErrorActionPreference is "Stop". pip writes its progress
# bars to stderr, so keep it "Continue" and check $LASTEXITCODE after each command.
$ErrorActionPreference = "Continue"
$engineDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$venvDir = Join-Path $engineDir ".venv"
$venvPython = Join-Path $venvDir "Scripts\python.exe"

function Test-Python {
  param([string]$Exe, [string[]]$Args = @())
  $out = & $Exe @Args -c "import sys, struct; print(sys.version_info.major, sys.version_info.minor, struct.calcsize('P') * 8)" 2>&1
  if ($LASTEXITCODE -ne 0) { return $null }
  $line = ($out | Select-Object -Last 1).ToString().Trim()
  $parts = $line.Split(" ", [System.StringSplitOptions]::RemoveEmptyEntries)
  if ($parts.Count -lt 3) { return $null }
  try {
    $maj = [int]$parts[0]
    $min = [int]$parts[1]
    $bits = [int]$parts[2]
  } catch {
    return $null
  }
  if ($bits -ne 64) { return $null }
  if ($maj -ne 3) { return $null }
  if ($min -lt 10 -or $min -gt 12) { return $null }
  return @{ Exe = $Exe; Args = $Args; Version = "$maj.$min" }
}

function Invoke-Step {
  param([string]$Label, [string[]]$Arguments)
  & $venvPython @Arguments 2>&1 | ForEach-Object { Write-Host "$_" }
  if ($LASTEXITCODE -ne 0) {
    throw "$Label failed (pip exit code $LASTEXITCODE). Read the messages above."
  }
}

# --- Find a compatible base Python -------------------------------------------
$basePython = $null
if ($Python) {
  $basePython = Test-Python -Exe $Python
  if (-not $basePython) {
    throw "Python '$Python' is not a compatible 64-bit Python 3.10, 3.11 or 3.12. Install one from python.org and run this script again."
  }
} else {
  $candidates = @(
    @{ Exe = "py"; Args = @("-3.12") },
    @{ Exe = "py"; Args = @("-3.11") },
    @{ Exe = "py"; Args = @("-3.10") },
    @{ Exe = "python"; Args = @() },
    @{ Exe = "python3"; Args = @() }
  )
  foreach ($c in $candidates) {
    $basePython = Test-Python -Exe $c.Exe -Args $c.Args
    if ($basePython) { break }
  }
}
if (-not $basePython) {
  throw "No compatible Python was found. Install Python 3.10, 3.11 or 3.12 (64-bit) from python.org, tick 'Add python.exe to PATH', then run this script again."
}
Write-Host "Using Python $($basePython.Version): $($basePython.Exe) $($basePython.Args -join ' ')"

# --- Create the virtual environment -------------------------------------------
if (-not (Test-Path $venvPython)) {
  Write-Host "Creating a virtual environment in $venvDir ..."
  & $basePython.Exe @($basePython.Args + @("-m", "venv", $venvDir)) 2>&1 | ForEach-Object { Write-Host "$_" }
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $venvPython)) {
    throw "Could not create the virtual environment. Run PowerShell as your normal user and check that $engineDir is writable."
  }
} else {
  Write-Host "Reusing the existing virtual environment in $venvDir"
}

Write-Host "Using Python: $venvPython"
& $venvPython --version 2>&1 | ForEach-Object { Write-Host "$_" }
$pythonPath = (& $venvPython -c "import sys; print(sys.executable)" 2>&1 | Select-Object -Last 1).ToString().Trim()
Write-Host "Python path: $pythonPath"

# --- Find the graphics cards --------------------------------------------------
$gpuNames = @()
try {
  $gpuNames = @(Get-CimInstance Win32_VideoController -ErrorAction Stop | ForEach-Object { "$($_.Name)" })
} catch {
  $gpuNames = @()
}
$hasNvidia = @($gpuNames | Where-Object { $_ -match 'NVIDIA' }).Count -gt 0
$intelName = @($gpuNames | Where-Object { $_ -match 'Intel' } | Select-Object -First 1)

$target = $Backend
if ($target -eq "Auto") {
  if ($hasNvidia) { $target = "CUDA" } else { $target = "CPU" }
}

$index = $CpuIndex
$suffix = '\+cpu'
$label = "CPU"
if ($target -eq "CUDA") {
  if (-not $hasNvidia) {
    Write-Host "Note: no NVIDIA GPU was found. PyTorch CUDA still installs, but the engine will use the CPU."
  }
  $index = $CudaIndex
  $suffix = '\+cu\d+'
  $label = "NVIDIA CUDA"
} elseif ($target -eq "XPU") {
  $index = $XpuIndex
  $suffix = '\+xpu'
  $label = "Intel XPU"
} elseif ($intelName) {
  Write-Host "Intel graphics found: $intelName"
  Write-Host "If this is an Intel Arc or Core Ultra GPU, run this script again with -Backend XPU for Intel GPU acceleration."
}

# --- Install or reuse PyTorch ------------------------------------------------
$torchNow = ""
$torchProbe = & $venvPython -c "import torch; print(torch.__version__)" 2>&1
if ($LASTEXITCODE -eq 0) {
  $torchNow = ($torchProbe | Select-Object -Last 1).ToString().Trim()
}

if ($torchNow -match $suffix) {
  Write-Host "PyTorch $torchNow is already installed for $label."
} else {
  if ($torchNow) {
    Write-Host "Installed PyTorch is $torchNow. Replacing it with the $label build."
  }
  Write-Host "Installing PyTorch for $label from $index ... (large download, this can take several minutes)"
  $torchArgs = @("-m", "pip", "install", "--upgrade")
  if ($torchNow) { $torchArgs += "--force-reinstall" }
  $torchArgs += @("torch", "--index-url", $index)
  Invoke-Step -Label "PyTorch install" -Arguments $torchArgs
}

# --- Install the engine packages ---------------------------------------------
Write-Host "Upgrading pip, setuptools and wheel ..."
Invoke-Step -Label "pip upgrade" -Arguments @("-m", "pip", "install", "--upgrade", "pip", "setuptools", "wheel")

Write-Host "Installing engine packages ..."
$reqFile = Join-Path $engineDir "requirements.txt"
if (Test-Path $reqFile) {
  Invoke-Step -Label "Engine package install" -Arguments @("-m", "pip", "install", "-r", $reqFile)
} else {
  Write-Host "requirements.txt was not found next to the script. Installing the engine packages directly."
  Invoke-Step -Label "Engine package install" -Arguments @("-m", "pip", "install", "diffusers", "transformers", "accelerate", "safetensors", "Pillow")
}

# --- Self-check ---------------------------------------------------------------
Write-Host "Running the engine self-check ..."
$selfCheck = & $venvPython (Join-Path $engineDir "worker.py") --hello 2>&1
$selfCheck | ForEach-Object { Write-Host "$_" }
if ($LASTEXITCODE -ne 0) {
  $text = ($selfCheck -join "`n")
  if ($text -match "DLL load failed") {
    Write-Host ""
    Write-Host "PyTorch could not load its DLLs. This usually means the Microsoft Visual C++ 2015-2022 Redistributable (x64) is missing."
    Write-Host "Install it with:  winget install -e --id Microsoft.VCRedist.2015+.x64"
    Write-Host "Then run this script again."
  }
  throw "The engine self-check failed (exit code $LASTEXITCODE)."
}
$selfCheckText = ($selfCheck -join "`n")
if ($selfCheckText -notmatch '"ok"\s*:\s*true') {
  throw "The engine self-check did not pass. The JSON line above shows the reason. If it says PyTorch or a package is missing, run this script again and read the messages from pip."
}

$actual = ""
if ($selfCheckText -match '"backend"\s*:\s*"([^"]+)"') { $actual = $Matches[1] }
$deviceName = ""
if ($selfCheckText -match '"gpu"\s*:\s*"([^"]+)"') { $deviceName = $Matches[1] }

# --- Point CreatorPilot at this environment -----------------------------------
$env:CP_PYTHON = $venvPython
try {
  & setx CP_PYTHON $venvPython | Out-Null
} catch {
  # setx is optional; the user can set CP_PYTHON manually.
}

Write-Host ""
Write-Host "Done."
Write-Host "CreatorPilot uses this Python when it starts: $pythonPath"
if ($actual) {
  Write-Host "Engine backend: $actual $deviceName".TrimEnd()
}
if ($actual -eq "cpu" -and $target -ne "CPU") {
  Write-Host "Note: no usable GPU was found for $label, so the engine will run on the CPU. CPU generation is slow and needs a lot of RAM. Use Draft quality and a small image size."
} elseif ($actual -eq "cpu") {
  Write-Host "Note: the engine runs on the CPU. CPU generation is slow and needs a lot of RAM. Use Draft quality and a small image size."
}
Write-Host "CP_PYTHON has been set to $venvPython"
Write-Host "If the app still reports that the engine is not available, close it, set CP_PYTHON to this path, and start the app again."
Write-Host "Then open Models and click Install next to SDXL Base 1.0."