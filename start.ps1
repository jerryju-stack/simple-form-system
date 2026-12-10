$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $formNode = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($formNode) {
        & $formNode.Source server.ts
    } else {
        $bundledNode = Join-Path $env:USERPROFILE '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe'
        if (!(Test-Path -LiteralPath $bundledNode)) { throw 'Please install Node.js 24 or later.' }
        & $bundledNode server.ts
    }
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
