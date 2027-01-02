# Wrapper around the official Unity MCP command line client pinned to the
# package version in Packages/manifest.json (com.coplaydev.unity-mcp v10.3.0).
#
# Usage (from the project root):
#   .\Tools\unity-cli.ps1 status
#   .\Tools\unity-cli.ps1 --format json editor console --type error --count 20
#   .\Tools\unity-cli.ps1 editor tests --mode EditMode --async
#   .\Tools\unity-cli.ps1 build run --target webgl -o Builds/WebGL
#
# Global options (--host, --port, --timeout, --format, --instance, --verbose)
# go BEFORE the subcommand. The native exit code is returned unchanged.
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$CliArgs)

$ErrorActionPreference = 'Stop'
$pin = 'mcpforunityserver==10.3.0'
$uvx = Get-Command uvx -ErrorAction SilentlyContinue
if (-not $uvx) {
    [Console]::Error.WriteLine('unity-cli: uvx not found in PATH (install uv: https://docs.astral.sh/uv/).')
    exit 127
}

$oldPreference = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try {
    & $uvx.Source --from $pin unity-mcp @CliArgs
    $code = $LASTEXITCODE
} finally {
    $ErrorActionPreference = $oldPreference
}
if ($null -eq $code) { $code = 0 }
exit $code
