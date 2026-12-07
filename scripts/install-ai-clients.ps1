# Registers the toSprite MCP server + skill for Claude Code, Claude Desktop and Codex.
# Reads MCP_API_KEY from ..\.env at run time (no secret is stored in this script).
# Usage (PowerShell):  powershell -ExecutionPolicy Bypass -File scripts\install-ai-clients.ps1
$ErrorActionPreference = 'Stop'
$root     = Split-Path -Parent $PSScriptRoot
$envFile  = Join-Path $root '.env'
$url      = 'https://sprite.cloudish.cloud/mcp'
$skillSrc = Join-Path $root 'skills\tosprite'

$line = Get-Content $envFile -Encoding UTF8 | Where-Object { $_ -match '^MCP_API_KEY=' } | Select-Object -First 1
$key  = ($line -replace '^MCP_API_KEY=', '').Trim().Trim('"', "'")
if (-not $key) { throw "MCP_API_KEY not found in $envFile" }

# 1) Codex: config.toml already uses bearer_token_env_var = "TOSPRITE_API_KEY"
[Environment]::SetEnvironmentVariable('TOSPRITE_API_KEY', $key, 'User')
Write-Host '[Codex] TOSPRITE_API_KEY user env var set (restart Codex)'

# 2) Claude Code: skill + user-scope HTTP MCP
$claudeSkills = Join-Path $env:USERPROFILE '.claude\skills'
New-Item -ItemType Directory -Force $claudeSkills | Out-Null
Copy-Item $skillSrc -Destination $claudeSkills -Recurse -Force
Write-Host "[Claude Code] skill copied to $claudeSkills\tosprite"
if (Get-Command claude -ErrorAction SilentlyContinue) {
    $ErrorActionPreference = 'Continue'
    try { & claude mcp remove tosprite --scope user *> $null } catch {}
    & claude mcp add --transport http --scope user tosprite $url --header "Authorization: Bearer $key"
    $ErrorActionPreference = 'Stop'
    Write-Host '[Claude Code] MCP "tosprite" registered (user scope)'
} else {
    Write-Warning '[Claude Code] claude CLI not found in PATH - MCP registration skipped'
}

# 3) Claude Desktop: stdio bridge via mcp-remote (Desktop config has no HTTP header field)
$dirs = @(Join-Path $env:APPDATA 'Claude')
$pk = Join-Path $env:LOCALAPPDATA 'Packages'
if (Test-Path $pk) {
    $dirs += Get-ChildItem $pk -Directory -Filter 'Claude_*' -ErrorAction SilentlyContinue |
        ForEach-Object { Join-Path $_.FullName 'LocalCache\Roaming\Claude' }
}
$done = $false
foreach ($dir in $dirs) {
    if (-not (Test-Path $dir)) { continue }
    $cfgPath = Join-Path $dir 'claude_desktop_config.json'
    $cfg = $null
    if (Test-Path $cfgPath) {
        Copy-Item $cfgPath "$cfgPath.bak" -Force
        $raw = Get-Content $cfgPath -Raw -Encoding UTF8
        if ($raw -and $raw.Trim()) { $cfg = $raw | ConvertFrom-Json }
    }
    if (-not $cfg) { $cfg = [pscustomobject]@{} }
    if (-not $cfg.PSObject.Properties['mcpServers']) {
        $cfg | Add-Member -NotePropertyName mcpServers -NotePropertyValue ([pscustomobject]@{})
    }
    $server = [pscustomobject]@{
        command = 'cmd'
        args    = @('/c', 'npx', '-y', 'mcp-remote', $url, '--header', 'Authorization:${TOSPRITE_AUTH}')
        env     = [pscustomobject]@{ TOSPRITE_AUTH = "Bearer $key" }
    }
    $cfg.mcpServers | Add-Member -NotePropertyName tosprite -NotePropertyValue $server -Force
    [IO.File]::WriteAllText($cfgPath, ($cfg | ConvertTo-Json -Depth 20), (New-Object Text.UTF8Encoding $false))
    Write-Host "[Claude Desktop] tosprite added to $cfgPath (backup: .bak)"
    $done = $true
}
if (-not $done) { Write-Warning '[Claude Desktop] config folder not found - skipped' }

Write-Host 'Done. Fully quit and restart Claude Desktop / Claude Code / Codex.'
