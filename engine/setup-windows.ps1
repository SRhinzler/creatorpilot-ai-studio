# CreatorPilot AI Studio - local CUDA engine setup (Windows, NVIDIA GPU)
#
# Run this once in PowerShell after you install Python 3.11 or 3.12 (64-bit) from python.org:
#   powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\Programs\CreatorPilot AI Studio\engine\setup-windows.ps1"
# or from a source checkout:
#   powershell -ExecutionPolicy Bypass -File engine\setup-windows.ps1
# For a specific Python interpreter:
#   powershell -ExecutionPolicy Bypass -File engine\setup-windows.ps1 -Python "C:\Path\To\python.exe"
#
# What it does:
#   1. Installs the CUDA build of PyTorch for Windows.
#   2. Installs diffusers, transformers, accelerate, safetensors and Pillow.
#   3. Runs the engine self-check (worker.py --hello) and stops if the check does not pass.
# It does not download any model. Models are installed in CreatorPilot -> Models.
param(
  [string]$Python = "python",
  [string]$CudaIndex = "https://download.pytorch.org/whl/cu128"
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

Write-Host "Installing PyTorch with CUDA from $CudaIndex ... (large download, this can take several minutes)"
Invoke-Step -Label "PyTorch install" -Arguments @("-m", "pip", "install", "--upgrade", "torch", "--index-url", $CudaIndex)

Write-Host "Installing engine packages ..."
Invoke-Step -Label "Engine package install" -Arguments @("-m", "pip", "install", "-r", (Join-Path $engineDir "requirements.txt"))

Write-Host "Running the engine self-check ..."
$selfCheck = & $Python (Join-Path $engineDir "worker.py") --hello 2>&1
$selfCheck | ForEach-Object { Write-Host "$_" }
if ($LASTEXITCODE -ne 0) {
  throw "The engine self-check failed (exit code $LASTEXITCODE)."
}
if (($selfCheck -join "`n") -notmatch '"ok"\s*:\s*true') {
  throw "The engine self-check did not pass. The JSON line above shows the reason. If it says PyTorch or a package is missing, run this script again with -Python `"$pythonPath`" and read the messages from pip."
}

Write-Host ""
Write-Host "Done."
Write-Host "CreatorPilot uses this Python when it starts: $pythonPath"
Write-Host "If the app still reports that the engine is not available, close it, set the CP_PYTHON environment variable to this path, and start the app again."
Write-Host "Then open Models and click Install next to SDXL Base 1.0."
