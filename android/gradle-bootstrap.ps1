$ErrorActionPreference = "Stop"
$GradleVersion = "8.13"
$InstallRoot = Join-Path $env:USERPROFILE ".gradle\wrapper\dists\hypersynced"
$GradleHome = Join-Path $InstallRoot "gradle-$GradleVersion"
$GradleExe = Join-Path $GradleHome "bin\gradle.bat"

if (-not (Test-Path $GradleExe)) {
    New-Item -ItemType Directory -Force -Path $InstallRoot | Out-Null
    $ZipPath = Join-Path $InstallRoot "gradle-$GradleVersion-bin.zip"
    $DownloadUrl = "https://services.gradle.org/distributions/gradle-$GradleVersion-bin.zip"
    Write-Host "Downloading Gradle $GradleVersion for HyperSynced Android..."
    Invoke-WebRequest -Uri $DownloadUrl -OutFile $ZipPath
    Expand-Archive -Path $ZipPath -DestinationPath $InstallRoot -Force
    Remove-Item $ZipPath -Force
}

& $GradleExe @args
exit $LASTEXITCODE
