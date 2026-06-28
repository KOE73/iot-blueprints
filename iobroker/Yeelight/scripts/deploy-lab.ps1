$ErrorActionPreference = "Stop"

$adapterDir = Split-Path -Parent $PSScriptRoot
$labDir = "C:\iobroker.lab"
$adapterName = "yeelight-lan-direct"

if (-not (Test-Path -LiteralPath $labDir)) {
    throw "ioBroker lab directory was not found: $labDir"
}

Push-Location $adapterDir
try {
    $packageJson = Get-Content -Raw -LiteralPath "package.json" | ConvertFrom-Json
    $tgzName = "$($packageJson.name)-$($packageJson.version).tgz"
    Remove-Item -LiteralPath $tgzName -ErrorAction SilentlyContinue

    npm pack | Out-Host
    $tgz = Join-Path $adapterDir $tgzName
    if (-not (Test-Path -LiteralPath $tgz)) {
        throw "Package was not created: $tgz"
    }

    Push-Location $labDir
    try {
        .\iobroker.bat url $tgz $adapterName
        .\iobroker.bat upload $adapterName
        .\iobroker.bat restart "$adapterName.0"

        $labPackagePath = Join-Path $labDir "package.json"
        $labPackage = Get-Content -Raw -LiteralPath $labPackagePath | ConvertFrom-Json
        if ($labPackage.dependencies.PSObject.Properties.Name -contains $packageJson.name) {
            $labPackage.dependencies.PSObject.Properties.Remove($packageJson.name)
            $labPackage | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $labPackagePath -Encoding UTF8
        }
    }
    finally {
        Pop-Location
    }
}
finally {
    Remove-Item -Path (Join-Path $adapterDir "iobroker.yeelight-lan-direct-*.tgz") -ErrorAction SilentlyContinue
    Pop-Location
}
