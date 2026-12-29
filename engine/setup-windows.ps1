# CreatorPilot AI Studio - local CUDA engine setup (Windows, NVIDIA GPU)
#
# Run this once in PowerShell after you install Python 3.11 or 3.12 (64-bit) from python.org:
#   powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\Programs\CreatorPilot AI Studio\engine\setup-windows.ps1"
# or from a source checkout:
#   powershell -ExecutionPolicy Bypass -File engine\setup-windows.ps1
#
# What it does:
#   1. Installs the CUDA build of PyTorch for Windows.
#   2. Installs diffusers, transformers, accelerate, safetensors and Pillow.
#   3. Runs the engine self-check (worker.py --hello) and prints the result.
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

Write-Host "Installing PyTorch with CUDA from $CudaIndex ... (large download, this can take several minutes)"
Invoke-Step -Label "PyTorch install" -Arguments @("-m", "pip", "install", "--upgrade", "torch", "--index-url", $CudaIndex)

Write-Host "Installing engine packages ..."
Invoke-Step -Label "Engine package install" -Arguments @("-m", "pip", "install", "-r", (Join-Path $engineDir "requirements.txt"))

Write-Host "Running the engine self-check ..."
Invoke-Step -Label "Engine self-check" -Arguments @((Join-Path $engineDir "worker.py"), "--hello")

Write-Host ""
Write-Host "Done. Restart CreatorPilot AI Studio, open Models and click Install next to SDXL Base 1.0."
