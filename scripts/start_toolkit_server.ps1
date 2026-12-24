$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$firstPort = 8000
$lastPort = $firstPort + 20

function Invoke-ToolkitRequest {
    param([string]$Base)
    $request = [System.Net.WebRequest]::Create("$Base/pwa/tools-ccu_logs_comparison.webmanifest")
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

# Returns Toolkit, Other or NoResponse.
function Get-ServerKind {
    param([string]$Base)
    try {
        $content = (Invoke-ToolkitRequest $Base).Content
    } catch [System.Net.WebException] {
        if ($_.Exception.Status -eq [System.Net.WebExceptionStatus]::ProtocolError) { return 'Other' }
        return 'NoResponse'
    }
    if ($content -is [byte[]]) {
        $content = [System.Text.Encoding]::UTF8.GetString($content)
    }
    try {
        if (($content | ConvertFrom-Json).start_url -eq '../tools/ccu_logs_comparison.html') { return 'Toolkit' }
    } catch { }
    return 'Other'
}

# Every Python http.server on this computer, plus anything else on the ports the toolkit may use.
function Get-Listeners {
    $processes = @{}
    Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object { $processes[[int]$_.ProcessId] = $_ }
    $seen = @{}
    foreach ($listener in @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Sort-Object LocalPort, LocalAddress)) {
        $process = $processes[[int]$listener.OwningProcess]
        $isPython = $process -and $process.Name -in @('python.exe', 'pythonw.exe') -and
            $process.CommandLine -match '(?i)(?:^|\s)-m\s+http\.server(?:\s|$)'
        $port = [int]$listener.LocalPort
        if (-not $isPython -and ($port -lt $firstPort -or $port -gt $lastPort)) { continue }
        $key = "$port/$($listener.OwningProcess)"
        if ($seen[$key]) { continue }
        $seen[$key] = $true
        $address = [string]$listener.LocalAddress
        $hostName = if ($address -in @('0.0.0.0', '::')) { '127.0.0.1' } elseif ($address.Contains(':')) { "[$address]" } else { $address }
        [pscustomobject]@{
            Port = $port
            Base = "http://${hostName}:$port"
            ProcessId = [int]$listener.OwningProcess
            Name = $process.Name
            CommandLine = $process.CommandLine
            Started = $process.CreationDate
            CanStop = [bool]$isPython
        }
    }
}

function Read-YesNo {
    param([string]$Question, [bool]$Default)
    $hint = if ($Default) { '[Y/n]' } else { '[y/N]' }
    while ($true) {
        $answer = ([string](Read-Host "$Question $hint")).Trim()
        if ($answer -eq '') { return $Default }
        if ($answer -match '^(?i:y|yes)$') { return $true }
        if ($answer -match '^(?i:n|no)$') { return $false }
        Write-Host 'Enter Y or N.'
    }
}

function Stop-LocalServer {
    param($Server)
    # The list may be old by the time the user answers: stop only the exact same process.
    $current = @(Get-Listeners | Where-Object { $_.Port -eq $Server.Port -and $_.ProcessId -eq $Server.ProcessId })
    if ($current.Count -ne 1 -or -not $current[0].CanStop -or $current[0].Started -ne $Server.Started -or
        $current[0].CommandLine -ne $Server.CommandLine) {
        Write-Host "The server on port $($Server.Port) changed while waiting for your answer. It was not stopped."
        return $false
    }
    try {
        Stop-Process -Id $Server.ProcessId -ErrorAction Stop
    } catch {
        Write-Host "Could not stop the server on port $($Server.Port): $($_.Exception.Message)"
        return $false
    }
    for ($attempt = 0; $attempt -lt 25; $attempt++) {
        if (Test-PortFree $Server.Port) {
            Write-Host "Stopped the server on port $($Server.Port) (PID $($Server.ProcessId))."
            return $true
        }
        Start-Sleep -Milliseconds 200
    }
    Write-Host "The server was asked to stop, but port $($Server.Port) is still in use."
    return $false
}

function Test-PortFree {
    param([int]$Port)
    # Python can share a port that is already in use on Windows, so check for listeners as well as binding.
    $used = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    if (@($used | Where-Object { $_.Port -eq $Port }).Count) { return $false }
    $socket = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
    $socket.ExclusiveAddressUse = $true
    try {
        $socket.Start()
        return $true
    } catch [System.Net.Sockets.SocketException] {
        return $false
    } finally {
        $socket.Stop()
    }
}

function Get-FreePort {
    for ($port = $firstPort; $port -le $lastPort; $port++) {
        if (Test-PortFree $port) { return $port }
    }
    throw "Ports $firstPort to $lastPort are all in use. Stop one of the servers and retry."
}

function Open-Toolkit {
    param([string]$Base)
    Start-Process "$Base/tools/ccu_logs_comparison.html"
}

function Start-ToolkitServer {
    $python = Get-Command py.exe -ErrorAction SilentlyContinue
    if (-not $python) {
        throw 'Python 3 launcher (py.exe) is missing. Install Python 3 with the Windows launcher enabled.'
    }
    & $python.Source -3 --version | Out-Host
    if ($LASTEXITCODE -ne 0) {
        throw 'Python 3 is unavailable. Install Python 3; Python 2 cannot run http.server.'
    }
    $port = Get-FreePort
    $base = "http://127.0.0.1:$port"
    $server = Start-Process -FilePath $python.Source `
        -ArgumentList '-3', '-m', 'http.server', "$port", '--bind', '127.0.0.1' `
        -WorkingDirectory $root -PassThru
    try {
        $kind = 'NoResponse'
        for ($attempt = 0; $attempt -lt 25 -and $kind -eq 'NoResponse'; $attempt++) {
            if ($server.HasExited) {
                throw "Python server exited with code $($server.ExitCode)."
            }
            $kind = Get-ServerKind $base
            if ($kind -eq 'NoResponse') { Start-Sleep -Milliseconds 200 }
        }
        if ($kind -ne 'Toolkit') {
            throw "The toolkit server did not become ready on port $port."
        }
    } catch {
        if (-not $server.HasExited) {
            Stop-Process -Id $server.Id
        }
        throw
    }
    Write-Host "Toolkit is ready at $base. The Python server is running in a separate window."
    if ($port -ne $firstPort) {
        Write-Host "Browsers save settings and tokens per port, so those saved on port $firstPort do not appear here."
    }
    Write-Host 'Close the Python server window to stop it. This launcher has finished.'
    Open-Toolkit $base
}

try {
    $servers = @(Get-Listeners)
    $keptToolkit = $null
    $stoppedToolkit = $false
    if ($servers.Count) {
        Write-Host 'Servers already running on this computer:'
        foreach ($server in $servers) {
            $kind = Get-ServerKind $server.Base
            $server | Add-Member -NotePropertyName Kind -NotePropertyValue $kind
            $label = switch ($kind) {
                'Toolkit' { '75F Toolkit' }
                'Other' { 'another folder or site' }
                default { 'not responding' }
            }
            Write-Host "  Port $($server.Port) - $label - $($server.Name), PID $($server.ProcessId), started $($server.Started)"
        }
        Write-Host ''
        foreach ($server in $servers) {
            if (-not $server.CanStop) {
                Write-Host "Port $($server.Port) belongs to $($server.Name), not a Python web server, so it is left running."
            } elseif (Read-YesNo "Stop the server on port $($server.Port)?" $false) {
                if (Stop-LocalServer $server) {
                    if ($server.Kind -eq 'Toolkit') { $stoppedToolkit = $true }
                    continue
                }
            }
            if ($server.Kind -eq 'Toolkit' -and -not $keptToolkit) { $keptToolkit = $server }
        }
    }

    if ($keptToolkit) {
        Write-Host "Opening the toolkit that is already running at $($keptToolkit.Base)."
        Open-Toolkit $keptToolkit.Base
    } elseif (-not $stoppedToolkit -or (Read-YesNo 'Start the toolkit again?' $true)) {
        Start-ToolkitServer
    }
} catch {
    Write-Host "Could not start the toolkit: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
