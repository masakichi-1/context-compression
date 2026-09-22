# Shared by run_*.ps1. Reads the OpenAI key and checks that what was pasted really is a key.
function Test-KeyLooksRight([string]$k) {
    return ($k.Length -ge 40 -and $k.StartsWith("sk-") -and ($k -notmatch "\s"))
}

function Explain-KeyProblem([string]$k) {
    if ($k.Length -lt 40) { Write-Host "  - It is only $($k.Length) character(s) long; a key is about 100-170." }
    if (-not $k.StartsWith("sk-")) { Write-Host "  - It does not start with 'sk-'. You probably pasted something else (for example the command line you just ran)." }
    if ($k -match "\s") { Write-Host "  - It contains spaces, so it is not a single key." }
}

function Read-OpenAIKey {
    Write-Host ""
    Write-Host "BEFORE you press Enter below: copy the KEY (the text that starts with sk-proj-) to the clipboard."
    Write-Host "Then paste with a RIGHT-CLICK (or Shift+Insert)."
    $sec = Read-Host "OpenAI API key (nothing will be shown), then press Enter" -AsSecureString
    $key = [System.Net.NetworkCredential]::new("", $sec).Password.Trim()

    if (-not (Test-KeyLooksRight $key)) {
        Write-Host ""
        Write-Host "That does not look like an OpenAI key:"
        Explain-KeyProblem $key
        Write-Host "Copy the key (it starts with sk-), then try once more with a VISIBLE prompt (the key will be shown on screen)."
        $key = (Read-Host "Paste the key here, then press Enter").Trim()
    }
    if (-not (Test-KeyLooksRight $key)) {
        Write-Host ""
        Write-Host "Still not a key:"
        Explain-KeyProblem $key
        Write-Host "Stopping without contacting OpenAI. Copy the key first, then run the script again."
        return $null
    }
    Write-Host "Key received ($($key.Length) characters, starts with sk-)."
    return $key
}
