# Small real-model check: 1 case, baseline only.
# The key is forgotten when the script ends.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
. "$PSScriptRoot\get_key.ps1"
$env:PYTHONPATH = "src"

$key = Read-OpenAIKey
if (-not $key) { exit 1 }
$env:OPENAI_API_KEY = $key

try {
    python -m context_compression run --model gpt-5.6-luna --arms baseline --cases CC-A1 --repeats 1 --workers 1 --max-total-tokens 30000 --out results\pilot
}
finally {
    Remove-Item Env:OPENAI_API_KEY -ErrorAction SilentlyContinue
}
