export function downloadOneClickPrintLauncher(target: "kds" | "billing"): void {
  const origin = window.location.origin;
  const url = `${origin}/${target}`;
  const filename =
    target === "kds" ? "ServeMyFood-KOT-Print.bat" : "ServeMyFood-Billing-Print.bat";
  const lines = [
    "@echo off",
    "setlocal",
    'set "CHROME="',
    'if exist "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" set "CHROME=C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined CHROME if exist "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" set "CHROME=C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined CHROME if exist "%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe" set "CHROME=%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe"',
    "if not defined CHROME (",
    "  echo Google Chrome was not found on this PC.",
    "  pause",
    "  exit /b 1",
    ")",
    `start "" "%CHROME%" --kiosk-printing --app=${url}`,
    "",
  ];
  const blob = new Blob([lines.join("\r\n")], { type: "application/x-bat" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
