# Run once from the original trusted Git workspace as the current user.
param([switch]$CodeResume, [switch]$AutoDev, [switch]$AutoIntegration, [switch]$Showcase, [ValidatePattern('^[0-9a-f]{12}$')][string]$Target)
if ($Showcase -and ($CodeResume -or $AutoDev -or $AutoIntegration)) { throw 'Choose Showcase or a development mode.' }
if (($CodeResume -and ($AutoDev -or $AutoIntegration)) -or ($AutoDev -and $AutoIntegration)) { throw 'Choose just one development mode.' }
$ErrorActionPreference = 'Stop'
$node = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$null = Get-Command codex -CommandType Application -ErrorAction Stop
$repo = git rev-parse --show-toplevel
if ($LASTEXITCODE -ne 0 -or !$repo) { throw 'Open the trusted Git repository first.' }
$repo = (Resolve-Path -LiteralPath $repo).Path
$local = Join-Path $env:USERPROFILE '.patrol-agent\patrol-agent.mjs'
$desktop = [Environment]::GetFolderPath('Desktop')
$label = 'Codex - ' + (Split-Path $repo -Leaf) + ' - Patrol.lnk'
$path = Join-Path $desktop $label
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($path)
$argsText = '"' + $local + '" open codex'
if ((Test-Path -LiteralPath $path) -and ($link.WorkingDirectory -ne $repo -or $link.TargetPath -ne $node -or $link.Arguments -ne $argsText)) {
  throw 'Shortcut name already taken. No change made.'
}
& $node --use-system-ca -e 'process.exit(Number(process.versions.node.split(String.fromCharCode(46))[0]) >= 22 ? 0 : 1)'
if ($LASTEXITCODE -ne 0) { throw 'Use Node.js 22.22.0 or later.' }
& $node (Join-Path $PSScriptRoot 'patrol-agent.mjs') enable
if ($LASTEXITCODE -ne 0) { throw 'Check the Patrol TOML and permissions.' }
if ($AutoIntegration) {
  Write-Output 'For paired Alerts jobs only, the adapter exchanges validated filter values and version digests with the project Hub.'
  & $node $local allow-integration
  if ($LASTEXITCODE -ne 0) { throw 'Use only the trusted Alerts worktree with tracked api, web and scripts, and check for pending edits.' }
}
if ($Showcase) {
  if ($Target) { & $node $local allow-showcase $Target } else { & $node $local allow-showcase }
  if ($LASTEXITCODE -ne 0) { throw 'Check your trusted frontend, existing permissions and clean Git status. Select -Target <id> for multiple apps.' }
}
if ($AutoDev) {
  if ($Target) { & $node $local allow-dev $Target } else { & $node $local allow-dev }
  if ($LASTEXITCODE -ne 0) { throw 'Cannot enable autonomous development. Check the clean Git status and detected targets. If ambiguous, use -AutoDev -Target <id>.' }
}
if ($CodeResume) {
  & $node $local allow-code
  if ($LASTEXITCODE -ne 0) { throw 'Code resumption is not enabled.' }
}
$link.TargetPath = $node
$link.Arguments = $argsText
$link.WorkingDirectory = $repo
$link.Save()
Write-Output 'Ready. Reopen this worktree with the Codex - Patrol shortcut.'
