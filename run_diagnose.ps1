# Checks the key and the API connection with a tiny request (spends almost nothing).
# The printed report never contains the key. The key is forgotten when the script ends.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
. "$PSScriptRoot\get_key.ps1"
$env:PYTHONPATH = "src"

$key = Read-OpenAIKey
if (-not $key) { exit 1 }
$env:OPENAI_API_KEY = $key

try {
    python -m context_compression diagnose --model gpt-5.6-luna
}
finally {
    Remove-Item Env:OPENAI_API_KEY -ErrorAction SilentlyContinue
}
