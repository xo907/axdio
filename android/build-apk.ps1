# Builds Axdio for Android (an optimized release APK, signed with this machine's debug key so it installs
# straight onto your phone) and runs the unit tests. Uses the toolchain in E:\SaveX-toolchain.
# Usage:  powershell -ExecutionPolicy Bypass -File build-apk.ps1
$ErrorActionPreference = 'Stop'
$T = 'E:\SaveX-toolchain'
$env:JAVA_HOME = "$T\jdk17"
$env:ANDROID_HOME = "$T\sdk"
$env:GRADLE_USER_HOME = "$T\gradle-home"
$env:AXDIO_BUILD_DIR = "$T\build-axdio"

Push-Location $PSScriptRoot
try {
    & "$T\gradle-8.11.1\bin\gradle.bat" testReleaseUnitTest assembleRelease --project-cache-dir "$T\project-cache-axdio" --console=plain
    if ($LASTEXITCODE -ne 0) { throw "Build failed" }
    $apk = Get-ChildItem "$T\build-axdio\app\outputs\apk\release\*.apk" | Select-Object -First 1
    Copy-Item $apk.FullName "$PSScriptRoot\Axdio.apk" -Force
    "Built: $PSScriptRoot\Axdio.apk ($([math]::Round((Get-Item "$PSScriptRoot\Axdio.apk").Length / 1MB, 1)) MB)"
} finally {
    Pop-Location
}
