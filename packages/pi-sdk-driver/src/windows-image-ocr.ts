import { spawn } from "node:child_process";
import { join } from "node:path";
import type { VisionImage } from "./vision-helper.js";

// Fixed program; image bytes travel on stdin, never through shell interpolation or disk.
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap,Windows.Foundation,ContentType=WindowsRuntime]
$taskMethod = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq ('IAsyncOperation' + [char]96 + '1') } | Select-Object -First 1
function Await($operation, $resultType) {
  $task = $taskMethod.MakeGenericMethod($resultType).Invoke($null, @($operation))
  $task.GetAwaiter().GetResult()
}
$memory = $null; $stream = $null; $bitmap = $null
try {
  $bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())
  $memory = [IO.MemoryStream]::new($bytes)
  $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memory)
  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $max = [Math]::Min(2560, [Windows.Media.Ocr.OcrEngine]::MaxImageDimension)
  $scale = [Math]::Min(1, [Math]::Min($max / [double][Math]::Max($decoder.PixelWidth, $decoder.PixelHeight), [Math]::Sqrt(4000000 / ([double]$decoder.PixelWidth * $decoder.PixelHeight))))
  $transform = [Windows.Graphics.Imaging.BitmapTransform]::new()
  $transform.ScaledWidth = [uint32][Math]::Max(1, [Math]::Floor($decoder.PixelWidth * $scale))
  $transform.ScaledHeight = [uint32][Math]::Max(1, [Math]::Floor($decoder.PixelHeight * $scale))
  $bitmap = Await ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Ignore, $transform, [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $languages = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages)
  $selected = @($languages | Where-Object { $_.LanguageTag -match '^ru' } | Select-Object -First 1) + @($languages | Where-Object { $_.LanguageTag -match '^en' } | Select-Object -First 1)
  if ($selected.Count -eq 0) { $selected = @($languages | Select-Object -First 1) }
  $results = @()
  foreach ($language in $selected) {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
    if ($null -eq $engine) { continue }
    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $text = (($result.Lines | Select-Object -First 80 | ForEach-Object { $_.Text }) -join [Environment]::NewLine).Trim()
    if ($text.Length -gt 1800) { $text = $text.Substring(0, 1800) + ' [truncated]' }
    if ($text) { $results += ($language.LanguageTag + ': ' + $text) }
  }
  [Console]::Write(($results -join [Environment]::NewLine))
} finally {
  if ($bitmap) { $bitmap.Dispose() }
  if ($stream) { $stream.Dispose() }
  if ($memory) { $memory.Dispose() }
}
`;

/** Optional OS OCR, bounded and short-lived. Missing language packs never block the VLM. */
export async function readWindowsImageText(
  image: VisionImage,
  signal?: AbortSignal,
): Promise<string> {
  signal?.throwIfAborted();
  if (process.platform !== "win32") return "";
  if (
    !image.data ||
    image.data.length > 14_000_000 ||
    !["image/png", "image/jpeg", "image/webp"].includes(image.mimeType)
  )
    return "";
  const requestSignal = AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]);
  return new Promise((resolve, reject) => {
    const child = spawn(
      join(
        process.env.SystemRoot ?? "C:/Windows",
        "System32/WindowsPowerShell/v1.0/powershell.exe",
      ),
      [
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(SCRIPT, "utf16le").toString("base64"),
      ],
      { windowsHide: true, signal: requestSignal, stdio: ["pipe", "pipe", "ignore"] },
    );
    let output = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (text: string) => {
      output += text;
      if (output.length > 8000) child.kill();
    });
    child.stdin.on("error", () => undefined);
    child.on("error", () => {
      if (signal?.aborted) reject(signal.reason);
      else resolve("");
    });
    child.on("close", (code) => {
      if (signal?.aborted) reject(signal.reason);
      else resolve(code === 0 && output.length <= 8000 ? output.trim().slice(0, 3600) : "");
    });
    child.stdin.end(image.data);
  });
}
