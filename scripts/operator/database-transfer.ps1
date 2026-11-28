[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateSet('Prepare','Rehearse','Status','Preflight','Capture','ValidateArchive','Restore','Verify','CutoverReady','PostCutover',
        'RecoveryTest','RecoveryPrepare','RecoveryValidateArchive','RecoveryTargetCheck','RecoveryRestore','RecoveryVerify','RecoveryStatus')]
    [string]$Stage,
    [ValidatePattern('^[a-f0-9]{32}$')][string]$RunId,
    [switch]$ExecuteApproved,
    [switch]$TargetComputeConfirmed
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$script:PgBinPath = 'C:\Program Files\PostgreSQL\18\bin'
$script:ClusterRunning = $false
$script:ProductionWriteApproved = $false
$script:AllowRemote = $false
$script:RecoveryOnly = $false
$script:RestoreActive = $false
$script:CredentialCa = $null
$script:CredentialCaHash = $null
$script:Endpoints = @{
    Source = [pscustomobject]@{ Kind='Production'; Server='ep-jolly-cell-ai0scrqk.c-4.us-east-1.aws.neon.tech'; Port=5432
        Database='neondb'; Role='neondb_owner'; Project='lively-river-79160353'; Branch='br-little-rain-ai75ru7x' }
    Target = [pscustomobject]@{ Kind='Production'; Server='ep-super-shape-bh0l79ak.c-10.eu-central-1.aws.neon.tech'; Port=5432
        Database='neondb'; Role='neondb_owner'; Project='rough-firefly-02785039'; Branch='br-sweet-sea-bhqkvhpm' }
}

$lock = $null
$lease = $null
$exitCode = 0
try {
    $common = (& git -C $PSScriptRoot rev-parse --path-format=absolute --git-common-dir 2>$null)
    if ($LASTEXITCODE -ne 0 -or -not $common) { throw 'OPS03_REPOSITORY_REQUIRED' }
    $support = Join-Path (Split-Path -Parent $common) 'node_modules/.cache/ops01-worktree/scripts/operator'
    $pins = @{
        'database-release-core.ps1'='a4d215ebb196d1ba0b11ed90231a70bf44feab811b10ad380b24349f883a4f87'
        'database-release-isolation.ps1'='23e4b60194a4a6a1b1cdff937c12d2f653954911caae9224d851074da32674e0'
        'database-release-inventory.sql'='b48359c04c86a09f6bf41075c21a5bc26e17065ef77c0cbaeb23eccaabe29103'
    }
    foreach ($name in $pins.Keys) {
        $file = Join-Path $support $name
        if (-not (Test-Path -LiteralPath $file -PathType Leaf) -or
            (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $pins[$name]) {
            throw 'OPS03_PINNED_OPS01_HELPERS_UNAVAILABLE'
        }
    }
    . (Join-Path $support 'database-release-core.ps1')
    . (Join-Path $support 'database-release-isolation.ps1')
    . (Join-Path $PSScriptRoot 'database-transfer-core.ps1')

    if ($Stage.StartsWith('Recovery',[StringComparison]::OrdinalIgnoreCase)) {
        . (Join-Path $PSScriptRoot 'database-transfer-recovery.ps1')
        Invoke-HistoricalRecovery
        return
    }
    if ($TargetComputeConfirmed) { throw 'OPS03_COMPUTE_FLAG_RECOVERY_ONLY' }

    if ($Stage -eq 'Prepare') {
        if ($ExecuteApproved -or $RunId) { throw 'OPS03_PREPARE_ACCEPTS_NO_EXECUTION_PARAMETERS' }
        Assert-OperatorExecution
        $credentials = Read-TransferCredentials
        foreach ($key in @('SOURCE_DATABASE_OWNER_URL','TARGET_DATABASE_OWNER_URL','TARGET_DATABASE_APP_URL')) {
            $identity = $credentials[$key].Identity
            Write-Output ("{0} host={1} database={2} role={3} direct=true tls=verify-full channel_binding=require validated_offline=true" -f
                $key,$identity.Server,$identity.Database,$identity.Role)
        }
        Write-Output 'OPS03 credential and CA permissions validated. Zero database connections.'
        return
    }

    $liveStage = $Stage -notin @('Status','Rehearse')
    if ($liveStage -and -not $ExecuteApproved) { throw 'OPS03_SEPARATE_EXECUTION_APPROVAL_REQUIRED' }
    if ($liveStage) { Assert-OperatorExecution }
    if (-not $RunId) {
        if ($Stage -ne 'Rehearse') { throw 'OPS03_RUN_ID_REQUIRED_REUSE_SUCCESSFUL_REHEARSAL_ID' }
        $RunId = [guid]::NewGuid().ToString('N')
    }

    $script:RunKey = $RunId
    $base = Open-PrivateDirectory (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) '3dkid-prod-migration-runs')
    $script:RunDirectory = Join-Path $base $RunId
    if ($Stage -eq 'Rehearse') { $script:RunDirectory = Open-PrivateDirectory $script:RunDirectory -MustBeNew }
    elseif (-not [IO.Directory]::Exists($script:RunDirectory)) { throw 'OPS03_RUN_NOT_FOUND' }
    else { $script:RunDirectory = Open-PrivateDirectory $script:RunDirectory }
    $lock = [IO.File]::Open((Join-Path $script:RunDirectory 'run.lock'),'OpenOrCreate','ReadWrite','None')
    $script:Journal = Join-Path $script:RunDirectory 'transfer-report.json'
    if ($Stage -eq 'Rehearse') {
        $script:State = [ordered]@{ version=1; runId=$RunId; rehearsal='Started'; preflight=$null; backup=$null
            archiveValidation=$null; restore='NotStarted'; verified=$null; cutoverReady=$null; postCutover=$null }
        Save-Transfer
        . (Join-Path $PSScriptRoot 'database-transfer-rehearsal.ps1')
        $script:State.rehearsal = 'Passed'
        Save-Transfer
        Write-Output "OPS03 rehearsal PASS. Run ID $RunId"
        return
    }
    $script:State = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($script:Journal))
    if ($script:State.version -ne 1 -or $script:State.runId -cne $RunId) { throw 'OPS03_RUN_JOURNAL_MISMATCH' }
    if ($Stage -eq 'Status') {
        [pscustomobject]@{ runId=$RunId; rehearsal=$script:State.rehearsal; preflight=[bool]$script:State.preflight
            backup=[bool]$script:State.backup; archiveValidation=[bool]$script:State.archiveValidation
            restore=$script:State.restore; verified=[bool]$script:State.verified
            cutoverReady=[bool]$script:State.cutoverReady; postCutover=[bool]$script:State.postCutover } | ConvertTo-Json
        return
    }

    if ($script:State.rehearsal -cne 'Passed') { throw 'OPS03_LOCAL_REHEARSAL_REQUIRED' }
    $lease = [IO.File]::Open((Join-Path $base 'production-transfer.lock'),'OpenOrCreate','ReadWrite','None')
    Assert-NoOtherRestore $base
    Assert-PgTools
    if ($Stage -eq 'ValidateArchive') {
        Invoke-ArchiveValidation
        Write-Output "OPS03 archive restoration PASS. Run ID $RunId"
        return
    }
    $credentials = Read-TransferCredentials
    $script:AllowRemote = $true
    Invoke-TransferStage $Stage $credentials
    Write-Output "OPS03 $Stage PASS. Run ID $RunId"
} catch {
    $matched = [regex]::Match($_.Exception.Message, '^OPS0[13]_[A-Z0-9_]+$')
    $code = if ($matched.Success) { $matched.Value } else { 'OPS03_OPERATION_FAILED_CHECK_ACCESS_OR_JOURNAL' }
    [Console]::Error.WriteLine($code)
    if (($Stage -eq 'Rehearse' -or $Stage.StartsWith('Recovery')) -and -not $matched.Success) {
        [Console]::Error.WriteLine(('{0} at {1}:{2}' -f $_.Exception.GetType().Name,
            [IO.Path]::GetFileName($_.InvocationInfo.ScriptName),$_.InvocationInfo.ScriptLineNumber))
    }
    $exitCode = 1
} finally {
    if ($lease) { $lease.Dispose() }
    if ($lock) { $lock.Dispose() }
    if ($script:ClusterRunning) {
        try { Stop-IsolatedCluster } catch {
            [Console]::Error.WriteLine('OPS03_ISOLATED_CLUSTER_STOP_FAILED')
            $exitCode = 1
        }
    }
    if (Get-Variable credentials -ErrorAction SilentlyContinue) {
        foreach ($connection in $credentials.Values) { $connection.Secret.Dispose() }
    }
    if ($exitCode) { exit $exitCode }
}
