# CreatorPilot AI Studio - local engine setup (Windows)
# Works with an NVIDIA GPU (CUDA), an Intel GPU (XPU) and the CPU.
#
# Run this once in PowerShell after you install Python 3.11 or 3.12 (64-bit) from python.org:
#   powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\Programs\CreatorPilot AI Studio\engine\setup-windows.ps1"
# or from a source checkout:
#   powershell -ExecutionPolicy Bypass -File engine\setup-windows.ps1
# For a specific Python interpreter:
#   powershell -ExecutionPolicy Bypass -File engine\setup-windows.ps1 -Python "C:\Path\To\python.exe"
# For a specific backend:
#   powershell -ExecutionPolicy Bypass -File engine\setup-windows.ps1 -Backend CPU
#
# What it does:
#   1. Installs PyTorch for the selected backend:
#        Auto  - CUDA when an NVIDIA GPU is found, CPU otherwise
#        CUDA  - NVIDIA GPU wheel (cu128)
#        XPU   - Intel GPU wheel (Arc / Core Ultra). Falls back to the CPU when XPU is not available.
#        CPU   - CPU wheel. Works on every computer.
#   2. Installs diffusers, transformers, accelerate, safetensors and Pillow.
#   3. Runs the engine self-check (worker.py --hello) and stops if the check does not pass.
# It does not download any model. Models are installed in CreatorPilot -> Models.
param(
  [string]$Python = "python",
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

function Invoke-Step {
  param([string]$Label, [string[]]$Arguments)
  & $Python @Arguments 2>&1 | ForEach-Object { Write-Host "$_" }
  if ($LASTEXITCODE -ne 0) {
    throw "$Label failed (pip exit code $LASTEXITCODE). Read the messages above. Use Python 3.11 or 3.12 (64-bit) from python.org, then run this script again."
  }
}

Write-Host "Using Python: $Python"
& $Python --version 2>&1 | ForEach-Object { Write-Host "$_" }
if ($LASTEXITCODE -ne 0) {
  throw "Python was not found. Install Python 3.11 or 3.12 (64-bit) from python.org and tick 'Add python.exe to PATH'."
}
$pythonPath = (& $Python -c "import sys; print(sys.executable)" 2>&1 | Select-Object -Last 1)
Write-Host "Python path: $pythonPath"

# Find the graphics cards so Auto can pick the right PyTorch wheel.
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

# Read the torch version that is installed now, if any. A CUDA build also runs on the CPU,
# but the matching wheel is smaller and faster to install.
$torchNow = ""
$torchProbe = & $Python -c "import torch; print(torch.__version__)" 2>&1
if ($LASTEXITCODE -eq 0) {
  $torchNow = ("$($torchProbe | Select-Object -Last 1)").Trim()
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

Write-Host "Installing engine packages ..."
Invoke-Step -Label "Engine package install" -Arguments @("-m", "pip", "install", "-r", (Join-Path $engineDir "requirements.txt"))

Write-Host "Running the engine self-check ..."
$selfCheck = & $Python (Join-Path $engineDir "worker.py") --hello 2>&1
$selfCheck | ForEach-Object { Write-Host "$_" }
if ($LASTEXITCODE -ne 0) {
  throw "The engine self-check failed (exit code $LASTEXITCODE)."
}
$selfCheckText = ($selfCheck -join "`n")
if ($selfCheckText -notmatch '"ok"\s*:\s*true') {
  throw "The engine self-check did not pass. The JSON line above shows the reason. If it says PyTorch or a package is missing, run this script again with -Python `"$pythonPath`" and read the messages from pip."
}

$actual = ""
if ($selfCheckText -match '"backend"\s*:\s*"([^"]+)"') { $actual = $Matches[1] }
$deviceName = ""
if ($selfCheckText -match '"gpu"\s*:\s*"([^"]+)"') { $deviceName = $Matches[1] }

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
Write-Host "If the app still reports that the engine is not available, close it, set the CP_PYTHON environment variable to this path, and start the app again."
Write-Host "Then open Models and click Install next to SDXL Base 1.0."
