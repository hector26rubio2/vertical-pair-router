param([switch]$RunProviders)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$cases = @(
 @{edges='AB CB DC'; min=1; max=1; expected='A,C'; prompt='Edges A>B, C>B, D>C. List direct callers of B.'},
 @{edges='AB CB DC ED DF'; min=2; max=2; expected='D'; prompt='Edges A>B, C>B, D>C, E>D, D>F. List callers at exactly two hops from B using shortest distances.'},
 @{edges='AB CB DC ED CD FE GF GB'; min=3; max=8; expected='E,F'; prompt='Edges A>B, C>B, D>C, E>D, C>D, F>E, G>F, G>B. List all callers at shortest distance three or greater from B.'}
)
$trialRoot = New-Item -ItemType Directory (Join-Path ([IO.Path]::GetTempPath()) ('vpr-callers-'+[guid]::NewGuid()))
$index = New-Item -ItemType Directory -Force (Join-Path $trialRoot '.vpr/graphify/graphify-out')
$emptyDir = New-Item -ItemType Directory (Join-Path $trialRoot 'empty')
$cli = Join-Path $root 'packages/cli/dist/bin.js'
foreach ($case in $cases) {
  $graph = @{nodes=@('A','B','C','D','E','F','G') | ForEach-Object {@{id=$_;label=$_}}
    edges=$case.edges.Split(' ') | ForEach-Object {@{source=[string]$_[0];target=[string]$_[1];relation='calls'}}}
  $graph | ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8NoBOM (Join-Path $index 'graph.json')
  $result = node $cli tools callers --project $trialRoot --symbol B --depth $case.max | ConvertFrom-Json
  $actual = ($result.callers | Where-Object distance -ge $case.min | Sort-Object id | ForEach-Object id) -join ','
  if ($LASTEXITCODE -ne 0 -or $actual -ne $case.expected) { throw "Failed local query: $actual" }
  [pscustomobject]@{route='local';answer=$actual;tokens=$result.inferenceTokens}
}
if (!$RunProviders) {return}
$cache = @{}
foreach ($route in 'gpt-6.1-terra','gpt-6.2-sol','gpt-6.2-astra','gpt-6.1-terra+gpt-6.2-astra','gpt-6.2-astra+gpt-6.2-sol') {
  $pair=$route.Split('+')
  for ($i=0; $i -lt $cases.Count; $i++) {
    $case=$cases[$i]
    $prompt=$case.prompt+' X>Y means X calls Y. Answer only sorted comma-separated letters. No tools.'
    $firstTokens=0
    if ($pair.Length -gt 1) {
      $first=$cache["$($pair[0])/$i"]
      $prompt=$case.prompt+" X>Y means X calls Y. Check the candidate answer $($first.answer) and return only sorted comma-separated letters. No tools."
      $firstTokens=$first.tokens
    }
    $raw=$prompt | codex --no-daemon -a never exec --ignore-user-config --ephemeral --skip-git-repo-check -s read-only -C $emptyDir.FullName -m $pair[-1] -c 'model_reasoning_effort="low"' --json -
    $raw | Set-Content (Join-Path $trialRoot "$route-$i.jsonl")
    if ($LASTEXITCODE -ne 0) {throw "Provider failed. Receipts at $trialRoot"}
    $events=$raw | ConvertFrom-Json
    $u=($events | Where-Object type -eq 'turn.completed').usage
    if ($null -eq $u.input_tokens -or $null -eq $u.output_tokens) {throw 'Missing usage'}
    $answer=(@($events | Where-Object {$_.type -eq 'item.completed' -and $_.item.type -eq 'agent_message'})[-1]).item.text
    $row=[pscustomobject]@{route=$route;case=$i+1;answer=$answer;accepted=($answer.Replace(' ','') -ceq $case.expected);tokens=($firstTokens+$u.input_tokens+$u.output_tokens)}
    $cache["$route/$i"]=$row
    $row
  }
}
