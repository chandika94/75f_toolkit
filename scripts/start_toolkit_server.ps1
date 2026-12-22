$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$base = 'http://127.0.0.1:8000'
$manifestUrl = "$base/pwa/tools-ccu_logs_comparison.webmanifest"
$pageUrl = "$base/tools/ccu_logs_comparison.html"

function Invoke-ToolkitRequest {
    $request = [System.Net.WebRequest]::Create($manifestUrl)
    $request.Proxy = $null
    $request.Timeout = 3000
    $request.ReadWriteTimeout = 3000
    $response = $request.GetResponse()
    try {
        $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
        try {
            return @{ Content = $reader.ReadToEnd() }
        } finally {
            $reader.Dispose()
        }
    } finally {
        $response.Dispose()
    }
}

function Test-ToolkitServer {
    param([switch]$Starting)
    try {
        $response = Invoke-ToolkitRequest
    } catch [System.Net.WebException] {
        if ($_.Exception.Status -eq [System.Net.WebExceptionStatus]::ConnectFailure) {
            return $false
        }
        if ($_.Exception.Status -eq [System.Net.WebExceptionStatus]::Timeout) {
            if ($Starting) { return $false }
            throw 'Port 8000 is not responding within 3 seconds. Close the existing Python server window and retry; do not start a second server on the same port.'
        }
        if ($_.Exception.Status -in @(
            [System.Net.WebExceptionStatus]::ConnectionClosed,
            [System.Net.WebExceptionStatus]::ReceiveFailure,
            [System.Net.WebExceptionStatus]::SendFailure,
            [System.Net.WebExceptionStatus]::KeepAliveFailure
        )) {
            throw "A server on port 8000 closed the connection before it could be verified. Close its server window if appropriate, then retry. To identify the listener, run: Get-NetTCPConnection -LocalPort 8000 -State Listen | Select-Object LocalAddress, OwningProcess. No process was stopped. Details: $($_.Exception.Message)"
        }
        throw "Cannot verify the server on port 8000: $($_.Exception.Message)"
    }
    $content = $response.Content
    if ($content -is [byte[]]) {
        $content = [System.Text.Encoding]::UTF8.GetString($content)
    }
    $manifest = $content | ConvertFrom-Json
    if ($manifest.start_url -ne '../tools/ccu_logs_comparison.html') {
        throw 'Port 8000 is already serving another site. Stop that server before starting the toolkit.'
    }
    return $true
}

function Get-ToolkitListener {
    $listeners = @(Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction Stop)
    if ($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne '127.0.0.1') {
        throw 'Cannot safely identify a single localhost listener on port 8000. Stop the server manually.'
    }
    $listenerId = [int]$listeners[0].OwningProcess
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$listenerId" -ErrorAction Stop
    if (-not $process -or $process.Name -notin @('python.exe', 'pythonw.exe') -or
        $process.CommandLine -notmatch '(?i)(?:^|\s)-m\s+http\.server(?:\s|$)' -or
        $process.CommandLine -notmatch '(?:^|\s)8000(?:\s|$)') {
        throw "The process listening on port 8000 (PID $listenerId) is not a recognizable Python http.server. Stop it manually if appropriate."
    }
    return $process
}

function Stop-ToolkitServer {
    $process = Get-ToolkitListener
    if (-not (Test-ToolkitServer)) {
        throw 'The toolkit server is no longer responding. No process was stopped.'
    }
    $current = Get-ToolkitListener
    if ($process.ProcessId -ne $current.ProcessId -or $process.CreationDate -ne $current.CreationDate -or
        $process.CommandLine -ne $current.CommandLine) {
        throw 'The listener on port 8000 changed while verifying it. No process was stopped.'
    }
    Stop-Process -Id $current.ProcessId -ErrorAction Stop
    for ($attempt = 0; $attempt -lt 25; $attempt++) {
        try {
            $listener = @(Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction Stop)
        } catch {
            if ($_.FullyQualifiedErrorId -notlike 'CmdletizationQuery_NotFound*') { throw }
            $listener = @()
        }
        if ($listener.Count -eq 0) {
            Write-Host "Toolkit server stopped (PID $($current.ProcessId)); port 8000 is free."
            return
        }
        Start-Sleep -Milliseconds 200
    }
    throw 'The server was asked to stop, but port 8000 is still occupied. Check the listener manually.'
}

try {
    if (Test-ToolkitServer) {
        Write-Host "Toolkit server is already running at $base"
        do {
            $choice = (Read-Host 'Stop the existing toolkit server? [y/N]').Trim()
            if ($choice -notmatch '^(?i:y|yes|n|no)?$') {
                Write-Host 'Enter Y to stop the server, or N to keep it running and open the toolkit.'
            }
        } while ($choice -notmatch '^(?i:y|yes|n|no)?$')
        if ($choice -match '^(?i:y|yes)$') {
            Stop-ToolkitServer
            [void](Read-Host 'Press Enter to close this window')
        } else {
            Write-Host 'Keeping the existing toolkit server running.'
            Start-Process $pageUrl
        }
        exit 0
    }

    $python = Get-Command py.exe -ErrorAction SilentlyContinue
    if (-not $python) {
        throw 'Python 3 launcher (py.exe) is missing. Install Python 3 with the Windows launcher enabled.'
    }
    & $python.Source -3 --version
    if ($LASTEXITCODE -ne 0) {
        throw 'Python 3 is unavailable. Install Python 3; Python 2 cannot run http.server.'
    }

    $server = Start-Process -FilePath $python.Source `
        -ArgumentList '-3', '-m', 'http.server', '8000', '--bind', '127.0.0.1' `
        -WorkingDirectory $root -PassThru
    try {
        $ready = $false
        for ($attempt = 0; $attempt -lt 5; $attempt++) {
            if ($server.HasExited) {
                throw "Python server exited with code $($server.ExitCode). Check the error above."
            }
            if (Test-ToolkitServer -Starting) {
                $ready = $true
                break
            }
            Start-Sleep -Milliseconds 200
        }
        if (-not $ready) {
            throw 'The toolkit server did not become ready on port 8000.'
        }
        Write-Host "Toolkit is ready at $base. The Python server is running in a separate window."
        Write-Host 'Close the Python server window to stop it. This launcher has finished.'
        Start-Process $pageUrl
    } catch {
        if (-not $server.HasExited) {
            Stop-Process -Id $server.Id
        }
        throw
    }
} catch {
    Write-Error $_
    exit 1
}
