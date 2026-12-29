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

$ErrorActionPreference = "Stop"
$engineDir = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Using Python: $Python"
& $Python --version
if ($LASTEXITCODE -ne 0) {
  throw "Python was not found. Install Python 3.11 or 3.12 (64-bit) from python.org and tick 'Add python.exe to PATH'."
}

Write-Host "Installing PyTorch with CUDA from $CudaIndex ..."
& $Python -m pip install --upgrade torch --index-url $CudaIndex
if ($LASTEXITCODE -ne 0) { throw "PyTorch install failed." }

Write-Host "Installing engine packages ..."
& $Python -m pip install -r (Join-Path $engineDir "requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "Engine package install failed." }

Write-Host "Running the engine self-check ..."
& $Python (Join-Path $engineDir "worker.py") --hello
if ($LASTEXITCODE -ne 0) { throw "The engine self-check failed." }

Write-Host ""
Write-Host "Done. Restart CreatorPilot AI Studio, open Models and click Install next to SDXL Base 1.0."
