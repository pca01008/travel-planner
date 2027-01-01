param(
    [Parameter(Mandatory=$true)][ValidateSet('Connect', 'Token')][string]$Mode,
    [Parameter(Mandatory=$true)][ValidatePattern('^[a-z0-9]+(?:-[a-z0-9]+)*$')][string]$TripId,
    [Parameter(Mandatory=$true)][ValidatePattern('^https://[a-z0-9-]+\.supabase\.co$')][string]$ProjectUrl,
    [Parameter(Mandatory=$true)][ValidatePattern('^sb_publishable_[\w-]+$')][string]$PublicKey,
    [Parameter(Mandatory=$true)][string]$Email
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$VerbosePreference = 'SilentlyContinue'
$DebugPreference = 'SilentlyContinue'
$InformationPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# Return the access token only to the parent CLI's redirected stdout.
if ($Mode -eq 'Token' -and -not [Console]::IsOutputRedirected) { exit 17 }
if ($Mode -eq 'Connect' -and [Console]::IsInputRedirected) { exit 17 }

try {
    $profileDirectory = [Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
    if (-not $profileDirectory) { exit 16 }
    $directory = Join-Path $profileDirectory ('WestboundTrip\' + $TripId)
    $credentialPath = Join-Path $directory 'editor.credential.xml'
} catch { exit 16 }

if ($Mode -eq 'Connect') {
    try {
        $password = Read-Host 'Trip editor password' -AsSecureString
        if (-not $password -or $password.Length -eq 0) { exit 13 }
        $credential = [Management.Automation.PSCredential]::new($Email, $password)
    } catch { exit 17 }
} else {
    try {
        if (-not (Test-Path -LiteralPath $credentialPath -PathType Leaf -ErrorAction Stop)) { exit 11 }
        $credential = Import-Clixml -LiteralPath $credentialPath -ErrorAction Stop
        if ($credential -isnot [Management.Automation.PSCredential] -or $credential.UserName -cne $Email) { exit 12 }
    } catch {
        if ($_.CategoryInfo.Category -eq 'ObjectNotFound') { exit 11 }
        exit 12
    }
}

$requestHeaders = @{ apikey = $PublicKey }
$requestOptions = @{
    Method = 'Post'
    Headers = $requestHeaders
    ContentType = 'application/json; charset=utf-8'
    TimeoutSec = 8
    MaximumRedirection = 0
    UseBasicParsing = $true
}
try {
    $loginBody = @{
        email = $Email
        password = $credential.GetNetworkCredential().Password
    } | ConvertTo-Json -Compress
    $login = Invoke-RestMethod -Uri ($ProjectUrl + '/auth/v1/token?grant_type=password') -Body $loginBody @requestOptions
} catch {
    $status = [int]$_.Exception.Response.StatusCode
    if ($status -eq 429) { exit 18 }
    if ($status -in 400, 401, 403, 422) {
        # Only classify known codes. Never forward an Auth response or a token.
        $authCode = $null
        try {
            $details = $_.ErrorDetails.Message | ConvertFrom-Json -ErrorAction Stop
            $authCode = $details.code
            if (-not $authCode) { $authCode = $details.error_code }
        } catch { }
        if ($authCode -eq 'over_request_rate_limit') { exit 18 }
        if ($authCode -in 'captcha_failed', 'insufficient_aal', 'reauthentication_needed') { exit 19 }
        if ($authCode -eq 'email_not_confirmed') { exit 20 }
        if ($authCode -eq 'invalid_credentials') { exit 21 }
        exit 13
    }
    exit 15
} finally {
    $loginBody = $null
}
if (-not $login.access_token) { exit 13 }

$requestHeaders.Authorization = 'Bearer ' + $login.access_token
try {
    $editorBody = @{ p_trip_id = $TripId } | ConvertTo-Json -Compress
    $editor = Invoke-RestMethod -Uri ($ProjectUrl + '/rest/v1/rpc/is_trip_editor') -Body $editorBody @requestOptions
} catch {
    $status = [int]$_.Exception.Response.StatusCode
    if ($status -eq 429) { exit 18 }
    if ($status -eq 401) { exit 13 }
    if ($status -eq 403) { exit 14 }
    exit 15
}
if ($editor -isnot [bool] -or -not $editor) { exit 14 }

if ($Mode -eq 'Token') {
    [Console]::Out.WriteLine([string]$login.access_token)
    exit 0
}

$tempFile = $null
try {
    [IO.Directory]::CreateDirectory($directory) | Out-Null
    $tempFile = Join-Path $directory ([Guid]::NewGuid().ToString('N') + '.tmp')
    Export-Clixml -LiteralPath $tempFile -InputObject $credential
    if ([IO.File]::Exists($credentialPath)) {
        [IO.File]::Replace($tempFile, $credentialPath, [NullString]::Value)
    } else {
        [IO.File]::Move($tempFile, $credentialPath)
    }
} catch {
    exit 16
} finally {
    if ($tempFile -and [IO.File]::Exists($tempFile)) {
        try { [IO.File]::Delete($tempFile) } catch { }
    }
}
exit 0
