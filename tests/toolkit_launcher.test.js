const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const { describe, test } = require('node:test');
const root = path.join(__dirname, '..');
const script = path.join(root, 'scripts', 'start_toolkit_server.ps1');
const windows = { skip: process.platform !== 'win32' };
const quote = value => value.replace(/'/g, "''");

// By default nothing real is listed, stopped, started or opened. Tests opt in to real behaviour.
const SAFE = `
  $script:stopped = @()
  function Get-Listeners { return $script:servers | Where-Object { $_.ProcessId -notin $script:stopped } }
  function Get-ServerKind { param($Base) $live = $script:servers | Where-Object { $_.Base -eq $Base -and $_.ProcessId -notin $script:stopped }; if ($live -and $script:kinds[$Base]) { return $script:kinds[$Base] } return 'Toolkit' }
  function Test-PortFree { param($Port) return -not ($script:servers | Where-Object { $_.Port -eq $Port -and $_.ProcessId -notin $script:stopped }) }
  function Stop-Process { param($Id) $script:stopped += $Id; Write-Host "STOP:$Id" }
  function Start-Process {
    param($FilePath, $ArgumentList, $WorkingDirectory, [switch]$PassThru)
    if ($PassThru) { Write-Host "SERVER:$($ArgumentList -join ' ') ROOT:$WorkingDirectory"; return [pscustomobject]@{HasExited=$false;ExitCode=0;Id=999} }
    Write-Host "OPEN:$FilePath"
  }
  $script:servers = @()
  $script:kinds = @{}
  $script:answers = @()
  function Read-Host {
    param($Prompt)
    Write-Host "PROMPT:$Prompt"
    if (-not $script:answers.Count) { throw 'unexpected prompt' }
    $answer = $script:answers[0]; $script:answers = @($script:answers | Select-Object -Skip 1); return $answer
  }
  function Server($Port, $Id, $CanStop = $true) {
    [pscustomobject]@{Port=$Port;Base="http://127.0.0.1:$Port";ProcessId=$Id;Name='python.exe';CommandLine='x';Started='s';CanStop=$CanStop}
  }
`;

function run(setup, { safe = true, port = 8000 } = {}) {
  const source = fs.readFileSync(script, 'utf8').replace(/8000/g, String(port));
  const main = source.indexOf('\ntry {');
  assert.ok(main > 0);
  const command = `$PSScriptRoot = '${quote(path.join(root, 'scripts'))}'; ` +
    source.slice(0, main) + (safe ? SAFE : '') + setup + '\n' + source.slice(main);
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-Command', '-'], { cwd: path.join(root, 'tests'), timeout: 60000 });
    let out = '';
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { out += text; });
    child.on('error', reject);
    child.on('close', status => resolve({ status, out: out.replace(/\s+/g, ' ') }));
    child.stdin.end(`& {\n${command}\n}\n\nexit $LASTEXITCODE\n`);
  });
}

// Each case starts PowerShell, so a few run at a time.
describe('toolkit launcher', { concurrency: 3 }, () => {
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

test('with nothing running it starts on the first port from the repo root without prompting', windows, async () => {
  const { status, out } = await run('');
  assert.equal(status, 0, out);
  assert.match(out, /SERVER:-3 -m http\.server 8000 --bind 127\.0\.0\.1/);
  assert.ok(out.includes(`ROOT:${root}`));
  assert.match(out, /OPEN:http:\/\/127\.0\.0\.1:8000\/tools\/ccu_logs_comparison\.html/);
  assert.doesNotMatch(out, /PROMPT|per port/);
});

test('keeping an unrelated server starts the toolkit on the next free port', windows, async () => {
  const { status, out } = await run(`
    $script:servers = @((Server 8000 11), (Server 8001 12 $false))
    $script:kinds = @{'http://127.0.0.1:8000'='Other';'http://127.0.0.1:8001'='NoResponse'}
    $script:answers = @('maybe', 'n')
  `);
  assert.equal(status, 0, out);
  assert.match(out, /Port 8000 - another folder or site - python\.exe, PID 11/);
  assert.match(out, /Port 8001 - not responding/);
  assert.match(out, /Enter Y or N/);
  assert.match(out, /Port 8001 belongs to .* left running/);
  assert.doesNotMatch(out, /STOP:|PROMPT:[^?]*8001/);
  assert.match(out, /SERVER:-3 -m http\.server 8002/);
  assert.match(out, /saved on port 8000 do not appear here/);
});

test('stopping an unrelated server reuses its port; each server is asked about separately', windows, async () => {
  const { status, out } = await run(`
    $script:servers = @((Server 8000 11), (Server 9100 12))
    $script:kinds = @{'http://127.0.0.1:8000'='Other';'http://127.0.0.1:9100'='Other'}
    $script:answers = @('y', '')
  `);
  assert.equal(status, 0, out);
  assert.match(out, /STOP:11/);
  assert.doesNotMatch(out, /STOP:12/);
  assert.match(out, /SERVER:-3 -m http\.server 8000/);
});

test('a kept toolkit server is opened instead of starting a second one', windows, async () => {
  const { status, out } = await run(`$script:servers = @((Server 8003 11)); $script:answers = @('')`);
  assert.equal(status, 0, out);
  assert.match(out, /OPEN:http:\/\/127\.0\.0\.1:8003\//);
  assert.doesNotMatch(out, /SERVER:|STOP:/);
});

test('a stopped toolkit server is restarted only if wanted', windows, async () => {
  const { status, out } = await run(`$script:servers = @((Server 8000 11)); $script:answers = @('y', 'n')`);
  assert.equal(status, 0, out);
  assert.match(out, /STOP:11/);
  assert.match(out, /Start the toolkit again/);
  assert.doesNotMatch(out, /SERVER:|OPEN:/);
});

test('a server replaced while waiting for the answer is never stopped', windows, async () => {
  const { status, out } = await run(`
    $script:lists = 0
    $script:servers = @((Server 8000 11))
    function Get-Listeners { $script:lists++; $s = Server 8000 11; $s.Started = $script:lists; return $s }
    function Test-PortFree { param($Port) return $Port -ne 8000 }
    $script:kinds = @{'http://127.0.0.1:8000'='Other'}
    $script:answers = @('y')
  `);
  assert.equal(status, 0, out);
  assert.match(out, /changed while waiting/);
  assert.doesNotMatch(out, /STOP:/);
  assert.match(out, /SERVER:-3 -m http\.server 8001/);
});

test('failed startup stops only its own server; full port range and missing Python are explained', windows, async () => {
  const [failed, full, missing] = await Promise.all([
    run(`function Get-ServerKind { return 'Other' }`),
    run('function Test-PortFree { return $false }'),
    run('function Get-Command { return $null }')
  ]);
  assert.equal(failed.status, 1);
  assert.match(failed.out, /STOP:999/);
  assert.match(failed.out, /did not become ready on port 8000/);
  assert.doesNotMatch(failed.out, /OPEN:/);
  assert.equal(full.status, 1);
  assert.match(full.out, /Ports 8000 to 8020 are all in use/);
  assert.equal(missing.status, 1);
  assert.match(missing.out, /Python 3 launcher.*missing/);
});

test('server kinds: toolkit manifest, byte content, other content, HTTP errors and no response', windows, async () => {
  const { out } = await run(`
    $toolkit = '{"start_url":"../tools/ccu_logs_comparison.html"}'
    function Invoke-ToolkitRequest { param($Base) switch ($Base) {
      'a' { @{Content=$toolkit} } 'b' { @{Content=[System.Text.Encoding]::UTF8.GetBytes($toolkit)} } 'c' { @{Content='<html>'} }
      'd' { throw [System.Net.WebException]::new('404', [System.Net.WebExceptionStatus]::ProtocolError) }
      'e' { throw [System.Net.WebException]::new('t', [System.Net.WebExceptionStatus]::Timeout) } } }
    Write-Host ('KINDS:' + ((@('a','b','c','d','e') | ForEach-Object { Get-ServerKind $_ }) -join ','))
    function Get-Listeners { }
    function Start-ToolkitServer { }
  `, { safe: false });
  assert.match(out, /KINDS:Toolkit,Toolkit,Other,Other,NoResponse/);
});

test('real servers: keep one and start beside it, then stop exactly that one', { ...windows, timeout: 90000 }, async () => {
  const python = spawnSync('py.exe', ['-3', '-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' });
  assert.equal(python.status, 0, python.stderr);
  const port = await new Promise((resolve, reject) => {
    const socket = net.createServer();
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', () => { const { port } = socket.address(); socket.close(() => resolve(port)); });
  });
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-'));
  const other = spawn(python.stdout.trim(), ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: folder, stdio: 'ignore' });
  const status = url => new Promise(resolve => {
    const req = http.get(url, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', () => resolve(0));
    req.setTimeout(1000, () => req.destroy());
  });
  // Real listing and stopping, but limited to the server created here: the developer's own servers are out of reach.
  const guard = answer => `
    $realList = \${function:Get-Listeners}
    function Get-Listeners { & $realList | Where-Object { $_.ProcessId -eq ${other.pid} } }
    function Read-Host { param($Prompt) if ($Prompt -notmatch 'port ${port}\\?') { throw 'wrong prompt' } return '${answer}' }
    function Stop-Process { param($Id) if ($Id -ne ${other.pid} -and $Id -ne $script:own) { throw 'must not stop this process' } Microsoft.PowerShell.Management\\Stop-Process -Id $Id }
    function Start-Process {
      param($FilePath, $ArgumentList, $WorkingDirectory, [switch]$PassThru)
      if (-not $PassThru) { Write-Host "OPEN:$FilePath"; return }
      $started = Microsoft.PowerShell.Management\\Start-Process -FilePath '${quote(python.stdout.trim())}' -ArgumentList ($ArgumentList | Select-Object -Skip 1) -WorkingDirectory $WorkingDirectory -WindowStyle Hidden -PassThru
      $script:own = $started.Id
      Write-Host "OWN:$($started.Id)."
      return $started
    }`;
  const own = [];
  const launch = async answer => {
    const result = await run(guard(answer), { safe: false, port });
    const pid = result.out.match(/OWN:(\d+)/)?.[1];
    if (pid) own.push(Number(pid));
    return result;
  };
  try {
    for (let i = 0; i < 50 && !await status(`http://127.0.0.1:${port}/`); i++) await new Promise(r => setTimeout(r, 100));
    const kept = await launch('n');
    assert.equal(kept.status, 0, kept.out);
    assert.match(kept.out, new RegExp(`Port ${port} - another folder or site`));
    const opened = kept.out.match(/OPEN:(http:\/\/127\.0\.0\.1:(\d+)\/\S+)/);
    assert.ok(opened, kept.out);
    assert.notEqual(Number(opened[2]), port);
    assert.equal(await status(opened[1]), 200);
    assert.equal(await status(`http://127.0.0.1:${port}/`), 200, 'the kept server is untouched');
    const stopped = await launch('y');
    assert.equal(stopped.status, 0, stopped.out);
    assert.match(stopped.out, new RegExp(`Stopped the server on port ${port}`));
    assert.match(stopped.out, new RegExp(`OPEN:http://127\\.0\\.0\\.1:${port}/`));
    assert.equal(await status(opened[1]), 200, 'only the chosen server is stopped');
  } finally {
    for (const pid of own) try { process.kill(pid); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    if (other.exitCode === null && other.signalCode === null) other.kill();
    await new Promise(r => setTimeout(r, 300));
    fs.rmdirSync(folder);
  }
});
});
