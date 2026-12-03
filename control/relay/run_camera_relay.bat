@echo off
cd /d "%~dp0.."
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" backend\run_core.py %*
) else (
  python backend\run_core.py %*
)
pause
