@echo off
cd /d "%~dp0"
python serve_demo.py --launch
if errorlevel 1 pause
