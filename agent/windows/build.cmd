@echo off
rem AutoHisob ish faolligi agenti — yig'ish. Windows'dagi .NET Framework 4 kompilyatori (qo'shimcha o'rnatish kerak emas).
rem Natija: frontend\public\downloads\AutoHisobMonitor.exe (saytdan yuklab olinadi).
setlocal
set FW=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319
set OUT=%~dp0..\..\frontend\public\downloads
if not exist "%OUT%" mkdir "%OUT%"
"%FW%\csc.exe" /nologo /target:winexe /optimize+ /platform:anycpu /win32icon:"%~dp0app.ico" ^
  /out:"%OUT%\AutoHisobMonitor.exe" ^
  /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll ^
  /r:"%FW%\WPF\UIAutomationClient.dll" /r:"%FW%\WPF\UIAutomationTypes.dll" /r:"%FW%\WPF\WindowsBase.dll" ^
  "%~dp0AutoHisobMonitor.cs"
if errorlevel 1 (echo XATO: yig'ish muvaffaqiyatsiz & exit /b 1)
echo OK: %OUT%\AutoHisobMonitor.exe
