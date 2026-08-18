# ai-review PowerShell 构建（无 bash 环境的等价实现）
# 1) junction link 编译依赖（checkout 只读，链接建在本包 node_modules）
# 2) tsc 编译 host (src → lib)
# 3) tsdown 打包 client (src/client → lib/client.js, ModuleLoader.load)
# 用法: pwsh -File scripts/build.ps1  （DSH_CHECKOUT 可选，默认探测本机路径）
param([string]$DSH_CHECKOUT = "")

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $root

if (-not $DSH_CHECKOUT) { $DSH_CHECKOUT = $env:DSH_CHECKOUT }
if (-not $DSH_CHECKOUT) { $DSH_CHECKOUT = "D:\DeepSeekHarness\deepseek-harness-master" }
if (-not (Test-Path (Join-Path $DSH_CHECKOUT "packages"))) { throw "cannot locate dsh checkout: $DSH_CHECKOUT" }

function Link([string]$name, [string]$target) {
  $link = Join-Path $root ("node_modules\" + $name)
  if (Test-Path $link) { Remove-Item $link -Recurse -Force }
  $parent = Split-Path $link -Parent
  New-Item -ItemType Directory -Path $parent -Force | Out-Null
  New-Item -ItemType Junction -Path $link -Target $target -Force | Out-Null
  Write-Output ("link: " + $name + " -> " + $target)
}

Write-Output "=== Linking build dependencies (checkout: $DSH_CHECKOUT) ==="
Link "cordis" (Join-Path $DSH_CHECKOUT "vendor\cordis")
Link "cosmokit" (Join-Path $DSH_CHECKOUT "vendor\cosmokit")
Link "schemastery" (Join-Path $DSH_CHECKOUT "vendor\schemastery")
Link "@deepseek-ai\dsh-tools" (Join-Path $DSH_CHECKOUT "packages\core\tools")
Link "@deepseek-ai\dsh-llm" (Join-Path $DSH_CHECKOUT "packages\llm\llm")
Link "@deepseek-ai\dsh-system-prompt" (Join-Path $DSH_CHECKOUT "packages\core\system-prompt")
Link "@types\node" (Join-Path $DSH_CHECKOUT "node_modules\@types\node")
Link "@deepseek-ai\dsh-client-ui-slots" (Join-Path $DSH_CHECKOUT "packages\client\ui-slots")
Link "@deepseek-ai\dsh-client-runtime" (Join-Path $DSH_CHECKOUT "packages\client\runtime")

# pnpm store 里的 react / @types/react / tsdown / typescript
$pnpm = Join-Path $DSH_CHECKOUT "node_modules\.pnpm"
$reactDir = Get-ChildItem $pnpm -Directory -Filter "react@*" | Select-Object -First 1
if ($reactDir) { Link "react" (Join-Path $reactDir.FullName "node_modules\react") }
$atReact = Get-ChildItem $pnpm -Directory -Filter "@types+react@*" | Select-Object -First 1
if ($atReact) { Link "@types\react" (Join-Path $atReact.FullName "node_modules\@types\react") }
$tsdownDir = Get-ChildItem $pnpm -Directory -Filter "tsdown@*" | Select-Object -First 1
if ($tsdownDir) { Link "tsdown" (Join-Path $tsdownDir.FullName "node_modules\tsdown") }
$tsDir = Get-ChildItem $pnpm -Directory -Filter "typescript@*" | Select-Object -First 1
if ($tsDir) { Link "typescript" (Join-Path $tsDir.FullName "node_modules\typescript") }

$std = Get-ChildItem $pnpm -Directory -Filter "@standard-schema+spec@*" | Select-Object -First 1
if ($std) { Link "@standard-schema\spec" (Join-Path $std.FullName "node_modules\@standard-schema\spec") }

Write-Output "=== Compiling host (tsc) ==="
$tsc = Join-Path $DSH_CHECKOUT "node_modules\.bin\tsc.cmd"
if (-not (Test-Path $tsc)) { $tsc = Join-Path $DSH_CHECKOUT "node_modules\typescript\bin\tsc" }
# tsconfig.host.json：只编译 src/index.ts（host），从源头避免 src/client 的 lib 副产物
& $tsc -p tsconfig.host.json
if ($LASTEXITCODE -ne 0) { throw "tsc failed: $LASTEXITCODE" }

Write-Output "=== Bundling client (tsdown) ==="
$tsdownCli = Join-Path $root "node_modules\tsdown\dist\run.mjs"
if (-not (Test-Path $tsdownCli)) { $tsdownCli = Join-Path $root "node_modules\tsdown\dist\cli.mjs" }
if (-not (Test-Path $tsdownCli)) { throw "tsdown cli not found" }
& node $tsdownCli
if ($LASTEXITCODE -ne 0) { throw "tsdown failed: $LASTEXITCODE" }

Write-Output "=== Build complete ==="
Get-ChildItem $root\lib -Recurse -File | Select-Object -ExpandProperty FullName
