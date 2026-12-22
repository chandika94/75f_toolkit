const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const { test } = require('node:test');
const root = path.join(__dirname, '..');
const script = path.join(root, 'scripts', 'start_toolkit_server.ps1').replace(/'/g, "''");

function run(setup, port = 8000) {
  const source = fs.readFileSync(script, 'utf8').replace(/8000/g, String(port));
  const main = source.indexOf('\ntry {');
  const command = `$PSScriptRoot = '${path.join(root, 'scripts').replace(/'/g, "''")}'; ` +
    source.slice(0, main) + '\nfunction Read-Host { return "n" }\n' + setup + '\n' + source.slice(main);
  return spawnSync('powershell.exe', ['-NoProfile', '-Command', command],
    { cwd: path.join(root, 'tests'), encoding: 'utf8', timeout: 20000 });
}

test('Windows launcher resolves its script relative to itself and reports failures', () => {
  const batch = fs.readFileSync(path.join(root, 'start_toolkit.bat'), 'utf8');
  assert.ok(batch.includes('%~dp0scripts\\start_toolkit_server.ps1'));
  assert.match(batch, /if errorlevel 1 pause/);
});

test('localhost checks bypass proxies and use bounded network timeouts', () => {
  const source = fs.readFileSync(script, 'utf8');
  assert.match(source, /\$request\.Proxy = \$null/);
  assert.match(source, /\$request\.Timeout = 3000/);
  assert.match(source, /\$request\.ReadWriteTimeout = 3000/);
});

test('an unresponsive existing server is reported without launching a second server', { skip: process.platform !== 'win32' }, () => {
  const result = run(`
    function Invoke-ToolkitRequest {
      throw [System.Net.WebException]::new('Timed out', [System.Net.WebExceptionStatus]::Timeout)
    }
    function Start-Process { throw 'must not start another server' }
  `);
  assert.equal(result.status, 1);
  assert.match(result.stderr.replace(/\s+/g, ' '), /Port 8000 is not responding within 3 seconds/);
});

test('a server that closes connections is reported without stopping or starting a process', { skip: process.platform !== 'win32' }, () => {
  for (const status of ['ConnectionClosed', 'ReceiveFailure', 'SendFailure', 'KeepAliveFailure']) {
    const result = run(`
      function Invoke-ToolkitRequest {
        throw [System.Net.WebException]::new('Connection closed', [System.Net.WebExceptionStatus]::${status})
      }
      function Start-Process { throw 'must not start another server' }
      function Stop-Process { throw 'must not stop an unverified server' }
    `);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr.replace(/\s+/g, ' '), /server on port 8000 closed the connection before it could be verified/);
    assert.match(result.stderr.replace(/\s+/g, ' '), /Get-NetTCPConnection -LocalPort 8000 -State Listen/);
    assert.match(result.stderr.replace(/\s+/g, ' '), /No process was stopped/);
  }
});

test('transient startup timeouts are retried before opening the browser', { skip: process.platform !== 'win32' }, () => {
  const result = run(`
    $script:requests = 0
    function Invoke-ToolkitRequest {
      $script:requests++
      if ($script:requests -eq 1) {
        throw [System.Net.WebException]::new('Refused', [System.Net.WebExceptionStatus]::ConnectFailure)
      }
      if ($script:requests -eq 2) {
        throw [System.Net.WebException]::new('Timed out', [System.Net.WebExceptionStatus]::Timeout)
      }
      return @{Content='{"start_url":"../tools/ccu_logs_comparison.html"}'}
    }
    function Start-Process {
      param($FilePath, $ArgumentList, $WorkingDirectory, [switch]$PassThru)
      if ($PassThru) { return [pscustomobject]@{HasExited=$false;Id=123} }
      Write-Host "OPEN:$FilePath"
    }
  `);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Toolkit is ready/);
  assert.match(result.stdout, /OPEN:http:/);
});

test('launcher reuses a verified existing server and opens the tool', { skip: process.platform !== 'win32' }, () => {
  const result = run(`
    function Invoke-ToolkitRequest { return @{Content='{"start_url":"../tools/ccu_logs_comparison.html"}'} }
    function Start-Process { param($FilePath) Write-Host "OPEN:$FilePath" }
  `);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /already running/);
  assert.match(result.stdout, /Keeping the existing toolkit server running/);
  assert.match(result.stdout, /OPEN:http:\/\/127\.0\.0\.1:8000\/tools\/ccu_logs_comparison\.html/);
});

test('launcher stops the verified listener only after confirmation', { skip: process.platform !== 'win32' }, () => {
  const result = run(`
    $script:stopped = $false
    function Invoke-ToolkitRequest { return @{Content='{"start_url":"../tools/ccu_logs_comparison.html"}'} }
    function Read-Host { param($Prompt) Write-Host "PROMPT:$Prompt"; return 'y' }
    function Get-NetTCPConnection {
      if (-not $script:stopped) { return [pscustomobject]@{LocalAddress='127.0.0.1';OwningProcess=321} }
    }
    function Get-CimInstance {
      return [pscustomobject]@{ProcessId=321;Name='python.exe';CommandLine='python.exe -m http.server 8000 --bind 127.0.0.1';CreationDate='original'}
    }
    function Stop-Process { param($Id) $script:stopped = $true; Write-Host "STOP:$Id" }
    function Start-Process { throw 'must not open browser or restart server' }
  `);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /STOP:321/);
  assert.match(result.stdout, /Toolkit server stopped.*port 8000 is free/);
  assert.match(result.stdout, /Press Enter to close this window/);
});

test('launcher refuses to stop unrelated or replaced listeners', { skip: process.platform !== 'win32' }, () => {
  for (const process of [
    `[pscustomobject]@{ProcessId=321;Name='other.exe';CommandLine='other.exe';CreationDate='original'}`,
    `[pscustomobject]@{ProcessId=321;Name='python.exe';CommandLine='python.exe unrelated.py 8000';CreationDate='original'}`,
    `[pscustomobject]@{ProcessId=321;Name='python.exe';CommandLine='python.exe -m http.server 8000';CreationDate=$script:checks}`
  ]) {
    const result = run(`
      $script:checks = 0
      function Invoke-ToolkitRequest { return @{Content='{"start_url":"../tools/ccu_logs_comparison.html"}'} }
      function Read-Host { return 'y' }
      function Get-NetTCPConnection { return [pscustomobject]@{LocalAddress='127.0.0.1';OwningProcess=321} }
      function Get-CimInstance { $script:checks++; return ${process} }
      function Stop-Process { throw 'must not stop unrelated process' }
      function Start-Process { throw 'must not start another server' }
    `);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr.replace(/\s+/g, ' '), /not a recognizable Python http\.server|listener on port 8000 changed/);
  }
});

test('launcher stops a real Python listener after confirmation', { skip: process.platform !== 'win32', timeout: 30000 }, async () => {
  const python = spawnSync('py.exe', ['-3', '-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' });
  assert.equal(python.status, 0, python.stderr);
  const port = await new Promise((resolve, reject) => {
    const socket = net.createServer();
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', () => {
      const selected = socket.address().port;
      socket.close(error => error ? reject(error) : resolve(selected));
    });
  });
  const server = spawn(python.stdout.trim(), ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], {
    cwd: root, stdio: 'ignore'
  });
  const request = () => new Promise(resolve => {
    const req = http.get(`http://127.0.0.1:${port}/pwa/tools-ccu_logs_comparison.webmanifest`, res => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => req.destroy());
  });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 30 && !ready; attempt++) {
      ready = await request();
      if (!ready) await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, 'test server must be ready');
    const result = run(`
      function Read-Host { return 'y' }
      function Start-Process { throw 'must not open browser or restart server' }
    `, port);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Toolkit server stopped.*port .* is free/);
    assert.equal(await request(), false);
  } finally {
    if (server.exitCode === null && server.signalCode === null) {
      try { server.kill(); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  }
});

test('launcher retries invalid responses before preserving the server', { skip: process.platform !== 'win32' }, () => {
  const result = run(`
    $script:answers = @('maybe', 'n')
    function Invoke-ToolkitRequest { return @{Content='{"start_url":"../tools/ccu_logs_comparison.html"}'} }
    function Read-Host { $answer=$script:answers[0]; $script:answers=@($script:answers | Select-Object -Skip 1); return $answer }
    function Stop-Process { throw 'must not stop the server' }
    function Start-Process { param($FilePath) Write-Host "OPEN:$FilePath" }
  `);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Enter Y to stop/);
  assert.match(result.stdout, /Keeping the existing toolkit server running/);
  assert.match(result.stdout, /OPEN:http:/);
});

test('launcher starts Python 3 from the repo root and waits for readiness', { skip: process.platform !== 'win32' }, () => {
  const result = run(`
    $script:requests = 0
    function Invoke-ToolkitRequest {
      $script:requests++
      if ($script:requests -eq 1) {
        throw [System.Net.WebException]::new('Connection refused', [System.Net.WebExceptionStatus]::ConnectFailure)
      }
      return @{Content='{"start_url":"../tools/ccu_logs_comparison.html"}'}
    }
    function Start-Process {
      param($FilePath, $ArgumentList, $WorkingDirectory, [switch]$NoNewWindow, [switch]$PassThru)
      if ($PassThru) {
        Write-Host "SERVER:$($ArgumentList -join ' ') ROOT:$WorkingDirectory"
        $process = [pscustomobject]@{HasExited=$false;ExitCode=0;Id=123}
        $process | Add-Member -MemberType ScriptMethod -Name WaitForExit -Value {throw 'Launcher must not wait for server shutdown'}
        if ($NoNewWindow) { throw 'Server needs a separate window' }
        return $process
      }
      Write-Host "OPEN:$FilePath"
    }
  `);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /SERVER:-3 -m http.server 8000 --bind 127.0.0.1/);
  assert.ok(result.stdout.includes(`ROOT:${root}`));
  assert.match(result.stdout, /Toolkit is ready/);
  assert.match(result.stdout, /This launcher has finished/);
  assert.match(result.stdout, /OPEN:http:/);
});

test('launcher stops only its own server if startup fails', { skip: process.platform !== 'win32' }, () => {
  const result = run(`
    $script:requests = 0
    function Invoke-ToolkitRequest {
      $script:requests++
      if ($script:requests -eq 1) {
        throw [System.Net.WebException]::new('Connection refused', [System.Net.WebExceptionStatus]::ConnectFailure)
      }
      throw 'Readiness check failed'
    }
    function Start-Process {
      param($FilePath, $ArgumentList, $WorkingDirectory, [switch]$PassThru)
      if ($PassThru) { return [pscustomobject]@{HasExited=$false;Id=123} }
      throw 'must not open a browser before readiness'
    }
    function Stop-Process { param($Id) Write-Host "STOP:$Id" }
  `);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /STOP:123/);
  assert.match(result.stderr.replace(/\s+/g, ' '), /Readiness check failed/);
});

test('launcher accepts byte-array manifest responses from Windows PowerShell', { skip: process.platform !== 'win32' }, () => {
  const result = run(`
    function Invoke-ToolkitRequest {
      return @{Content=[System.Text.Encoding]::UTF8.GetBytes('{"start_url":"../tools/ccu_logs_comparison.html"}')}
    }
    function Start-Process { param($FilePath) Write-Host "OPEN:$FilePath" }
  `);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /already running/);
  assert.match(result.stdout, /OPEN:http:/);
});

test('launcher surfaces occupied ports instead of opening an unrelated site', { skip: process.platform !== 'win32' }, () => {
  const result = run(`
    function Invoke-ToolkitRequest { return @{Content='{"start_url":"other.html"}'} }
    function Start-Process { throw 'must not open a browser' }
  `);
  assert.equal(result.status, 1);
  assert.match(result.stderr.replace(/\s+/g, ' '), /Port 8000 is already serving another site/);
});

test('launcher reports missing Python 3 explicitly', { skip: process.platform !== 'win32' }, () => {
  const result = run(`
    function Invoke-ToolkitRequest {
      throw [System.Net.WebException]::new('Connection refused', [System.Net.WebExceptionStatus]::ConnectFailure)
    }
    function Get-Command { return $null }
  `);
  assert.equal(result.status, 1);
  assert.match(result.stderr.replace(/\s+/g, ' '), /Python 3 launcher.*missing/);
});
