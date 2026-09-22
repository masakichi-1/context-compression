# Full real-model A/B: all 15 cases x 13 arms, 1 repeat (about 195 calls).
# The key is forgotten when the script ends.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
. "$PSScriptRoot\get_key.ps1"
$env:PYTHONPATH = "src"

$key = Read-OpenAIKey
if (-not $key) { exit 1 }
$env:OPENAI_API_KEY = $key

try {
    python -m context_compression run --model gpt-5.6-luna --repeats 1 --max-total-tokens 2500000 --out results
}
finally {
    Remove-Item Env:OPENAI_API_KEY -ErrorAction SilentlyContinue
}
