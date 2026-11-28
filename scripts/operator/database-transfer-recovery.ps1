# Historical recovery is limited to the explicitly authorized OPS-01 archive.
$script:Historical = [ordered]@{
    run='bd0893795f584d37a7b24522f1ce2c27'
    file='backup-1c6a8bac56354bbc8af072dced4ca1be.dump'
    sha='b6bf8d1824c99e863f5bd0cb71456d8cbe8f4d8d7acb4e4bfa4c4cab0a55eb82'
    checkpoint='2026-11-27T15:13:16.745806Z'
    created='2026-11-27T15:13:46.1506871Z'
    completed='2026-11-27T15:14:03.5238084Z'
    length=118969
    migration='64a946df5ff64ff25a2af3ab840c41ec99507f45be5f48faac63a619dacd8187'
    rehearsal='8d6eaf6f17ae4faabe7baa1cc77b8836'
}

function Assert-HistoricalReceipt($Journal) {
    if ($Journal.runId -cne $script:Historical.run -or $Journal.backup.file -cne $script:Historical.file -or
        $Journal.backup.sha256 -cne $script:Historical.sha -or $Journal.backup.checkpointUtc -cne $script:Historical.checkpoint -or
        $Journal.migrationHash -cne $script:Historical.migration -or
        $Journal.target.Server -cne $script:Endpoints.Source.Server -or
        $Journal.restore.backupHash -cne $script:Historical.sha -or $Journal.restore.data -cne 'MATCH' -or
        $Journal.restore.schema -cne 'MATCH' -or $Journal.restore.objectOwnershipAndAcl -cne 'MATCH' -or
        $Journal.rehearsal.result -cne 'PASS' -or $Journal.finalState -cne 'DATABASE READY FOR APPLICATION DEPLOYMENT') {
        throw 'OPS03_HISTORICAL_RECEIPT_MISMATCH'
    }
}

function Get-HistoricalArchive([string]$LocalAppData) {
    $directory = Assert-LocalPath (Join-Path $LocalAppData ('3dkid-db-releases/' + $script:Historical.run))
    $path = Join-Path $directory $script:Historical.file
    $receipt = Join-Path $directory 'release-report.json'
    foreach ($item in @($directory,$path,$receipt)) { Assert-PrivateCredentialPath $item }
    $journal = ConvertFrom-Json ([IO.File]::ReadAllText($receipt))
    Assert-HistoricalReceipt $journal
    $file = Get-Item -LiteralPath $path
    if ($file.Length -ne $script:Historical.length -or $file.CreationTimeUtc.ToString('o') -cne $script:Historical.created -or
        $file.LastWriteTimeUtc.ToString('o') -cne $script:Historical.completed -or (Get-Sha256 $path) -cne $script:Historical.sha) {
        throw 'OPS03_HISTORICAL_ARCHIVE_BYTES_OR_METADATA_MISMATCH'
    }
    $toc = Invoke-Client pg_restore @('--list',$path)
    if ($toc -notmatch '(?im)^;\s*Format: CUSTOM' -or $toc -notmatch '(?m)^;\s*Dumped from database version: 18\.' -or
        @($toc -split '\r?\n' | Where-Object { $_ -match '^\d+;.+ TABLE DATA ' }).Count -ne 22 -or
        $toc -match '(?m)^\d+;.+ EXTENSION ') { throw 'OPS03_HISTORICAL_ARCHIVE_SCOPE_MISMATCH' }
    [pscustomobject]@{ path=$path; evidence=$journal.backup }
}

function Assert-RecoveryContractParity($Archive, $Target) {
    foreach ($field in @('database','owner','encoding','collation','ctype')) {
        if ($Archive.$field -cne $Target.$field) { throw 'OPS03_RECOVERY_TARGET_DATABASE_IDENTITY_OR_LOCALE_DIFFERS' }
    }
    foreach ($field in @('databaseAcl','databaseSettings')) {
        if ((Get-SnapshotSignature @($Archive.$field | Sort-Object)) -cne
            (Get-SnapshotSignature @($Target.$field | Sort-Object))) {
            throw 'OPS03_RECOVERY_TARGET_DATABASE_ACL_OR_SETTINGS_DIFFER'
        }
    }
}

function Get-PublicDefaultsSql {
    @'
SELECT coalesce(jsonb_agg(jsonb_build_array(d.defaclobjtype::text,
  (SELECT coalesce(jsonb_agg(jsonb_build_array(pg_get_userbyid(a.grantor),
      CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,a.privilege_type,a.is_grantable)
      ORDER BY pg_get_userbyid(a.grantor),a.grantee=0,pg_get_userbyid(a.grantee),a.privilege_type,a.is_grantable),'[]'::jsonb)
   FROM aclexplode(d.defaclacl) a)) ORDER BY d.defaclobjtype),'[]'::jsonb)
FROM pg_default_acl d WHERE d.defaclnamespace=to_regnamespace('public')
  AND d.defaclrole=to_regrole('cloud_admin') AND d.defaclobjtype IN ('r','S')
'@
}

function Assert-HistoricalDefaults([string]$Defaults) {
    $items = ConvertFrom-Json -InputObject $Defaults
    if (@($items).Count -ne 2 -or $items[0][0] -cne 'S' -or $items[1][0] -cne 'r' -or
        -not $items[0][1] -or -not $items[1][1]) { throw 'OPS03_RECOVERY_EXPECTED_PLATFORM_DEFAULT_ACLS_REQUIRED' }
}

function Get-ExpectedTargetPlatformDefaults([string]$ArchiveDefaults) {
    Assert-HistoricalDefaults $ArchiveDefaults
    $items = ConvertFrom-Json -InputObject $ArchiveDefaults
    $targetTableGrants = @()
    $removed = @()
    foreach ($grant in $items[1][1]) {
        if ($grant[0] -ceq 'cloud_admin' -and $grant[1] -ceq 'neon_superuser' -and $grant[3] -eq $true -and
            $grant[2] -cin @('REFERENCES','TRIGGER')) { $removed += $grant[2] }
        else { $targetTableGrants += ,$grant }
    }
    if ($removed.Count -ne 2 -or 'REFERENCES' -cnotin $removed -or 'TRIGGER' -cnotin $removed) {
        throw 'OPS03_RECOVERY_PLATFORM_ACL_PROVISIONING_DELTA_UNRECOGNIZED'
    }
    ConvertTo-Json -InputObject @($items[0],@('r',$targetTableGrants)) -Depth 8 -Compress
}

function Get-HistoricalSchemaFingerprint($Connection) {
    $sql = Invoke-Client pg_dump @('--schema-only','--lock-wait-timeout=5s') $Connection.Identity $Connection.Secret
    $lines = $sql -split '\r?\n'
    $platform = '^ALTER DEFAULT PRIVILEGES FOR ROLE cloud_admin IN SCHEMA public GRANT (?:ALL ON (?:SEQUENCES|TABLES)|[A-Z, ]+ ON TABLES) TO neon_superuser WITH GRANT OPTION;$'
    if (@($lines -cmatch $platform).Count -ne 2) { throw 'OPS03_RECOVERY_SCHEMA_PLATFORM_ACL_STATEMENTS_UNRECOGNIZED' }
    $normalized = ($lines | Where-Object { $_ -cnotmatch $platform -and
        $_ -notmatch '^\\(?:un)?restrict [A-Za-z0-9]+$|^-- Dumped (?:from database|by pg_dump) version ' }) -join "`n"
    Get-StringSha256 $normalized
}

function Select-HistoricalRestoreToc([string]$Toc) {
    $platform = '^\d+;\s+\d+\s+\d+\s+DEFAULT ACL public DEFAULT PRIVILEGES FOR (SEQUENCES|TABLES) cloud_admin\s*$'
    $lines = $Toc -split '\r?\n'
    $matches = @($lines | Where-Object { $_ -cmatch $platform })
    if ($matches.Count -ne 2 -or -not ($matches -cmatch 'FOR SEQUENCES ') -or -not ($matches -cmatch 'FOR TABLES ')) {
        throw 'OPS03_RECOVERY_PLATFORM_ACL_TOC_MISMATCH'
    }
    ($lines | Where-Object { $_ -cnotmatch $platform }) -join "`n"
}

function Assert-HistoricalTargetContract($Connection, $Legacy) {
    $summary = (Get-DataEvidence $Connection.Identity $Connection.Secret -Mode Summary).Summary
    Assert-RecoveryContractParity $Legacy $summary
    $contract = Get-DatabaseContract $Connection
    if (@($contract.extensions).Count -ne 1 -or $contract.extensions[0][0] -cne 'plpgsql' -or
        $contract.extensions[0][1] -cne '1.0' -or $contract.extensions[0][2] -cne 'pg_catalog') {
        throw 'OPS03_RECOVERY_TARGET_PLATFORM_EXTENSION_DIFFERS'
    }
}

function Get-TargetEmptyDiagnostics($Connection) {
    $diagnosticSql = @'
SELECT json_build_object(
 'extraSchemas',(SELECT coalesce(json_agg(json_build_array(nspname,pg_get_userbyid(nspowner)) ORDER BY nspname),'[]')
   FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('public','information_schema')),
 'publicDependents',(SELECT coalesce(json_agg(json_build_object('type',o.type,'identity',o.identity,'dependency',d.deptype)
   ORDER BY o.type,o.identity),'[]') FROM pg_depend d CROSS JOIN LATERAL pg_identify_object(d.classid,d.objid,d.objsubid) o
   WHERE d.refclassid='pg_namespace'::regclass AND d.refobjid=to_regnamespace('public')),
 'largeObjects',(SELECT count(*) FROM pg_largeobject_metadata),
 'eventTriggers',(SELECT count(*) FROM pg_event_trigger),
 'publications',(SELECT count(*) FROM pg_publication),
 'subscriptions',(SELECT count(*) FROM pg_subscription),
 'foreignServers',(SELECT count(*) FROM pg_foreign_server),
 'extraExtensions',(SELECT coalesce(json_agg(extname ORDER BY extname),'[]') FROM pg_extension WHERE extname<>'plpgsql'),
 'preparedTransactions',(SELECT count(*) FROM pg_prepared_xacts WHERE database=current_database()),
 'otherClientSessions',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database()
   AND backend_type='client backend' AND pid<>pg_backend_pid()))::text;
'@
    ConvertFrom-Json (Invoke-PgSql $Connection.Identity $Connection.Secret $diagnosticSql)
}

function Assert-HistoricalSchemaChanges($Before, $After) {
    Assert-ExistingData $Before $After @()
    $added = @($After.Tables | Where-Object { $_.name -cnotin @($Before.Tables.name) })
    if ($added.Count -ne 3 -or @($added | Where-Object {
        $_.schema -cne 'public' -or $_.name -cnotin @('CustomerCart','CustomerCartImport','CustomerCartPurchase') -or $_.rows -ne 0
    }).Count -ne 0 -or @($After.Sequences).Count -ne @($Before.Sequences).Count) {
        throw 'OPS03_RECOVERY_UNEXPECTED_DATA_OR_NEW_OBJECTS'
    }
}

function Invoke-PrivatePrismaDiff($Connection) {
    if (-not $script:ClusterRunning -or $script:AllowRemote -or $Connection.Identity.Kind -cne 'Isolated' -or
        $Connection.Identity.Server -cne '127.0.0.1' -or $Connection.Identity.Port -ne $script:ClusterPort -or
        $Connection.Identity.Role -cne $script:ClusterOwner -or $Connection.Identity.Database -cnotmatch '^ops01_restore_[a-f0-9]{32}$') {
        throw 'OPS03_RECOVERY_LOCAL_PRISMA_TARGET_REQUIRED'
    }
    $root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
    $preload = (Join-Path $root 'scripts/development/no-dotenv.cjs').Replace('\','/')
    $cli = Join-Path $root 'node_modules/prisma/build/index.js'
    $info = & $script:Ops01Client psql @('-X')
    $info.FileName = (Get-Command node -CommandType Application).Source
    $info.WorkingDirectory = $root
    $info.Arguments = '--require "' + $preload + '" "' + $cli + '" migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code'
    $info.EnvironmentVariables.Clear()
    foreach ($name in @('SystemRoot','WINDIR','PATH','PATHEXT','TEMP','TMP','USERPROFILE','LOCALAPPDATA')) {
        $value = [Environment]::GetEnvironmentVariable($name)
        if ($value) { $info.EnvironmentVariables[$name] = $value }
    }
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Connection.Secret)
    try {
        $password = [uri]::EscapeDataString([Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr))
        $info.EnvironmentVariables['DATABASE_URL'] = 'postgresql://{0}:{1}@127.0.0.1:{2}/{3}?connect_timeout=5' -f
            $Connection.Identity.Role,$password,$Connection.Identity.Port,$Connection.Identity.Database
        $process = [Diagnostics.Process]::Start($info)
    } finally {
        $password = $null
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
        $info.EnvironmentVariables.Remove('DATABASE_URL')
    }
    try {
        $output = $process.StandardOutput.ReadToEndAsync()
        $errors = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit(60000) -or $process.ExitCode -notin @(0,2)) {
            throw 'OPS03_PRIVATE_PRISMA_DIFF_FAILED'
        }
        if ($process.ExitCode -eq 2) { throw 'OPS03_PRIVATE_PRISMA_SCHEMA_DRIFT_REQUIRES_REVIEW' }
    } finally {
        if (-not $process.HasExited) { $process.Kill() }
        $process.Dispose()
    }
}

function New-ReconstructedArchive($Historical) {
    $run = $script:RunDirectory
    $attempt = Open-PrivateDirectory (Join-Path $run ('reconstruct-' + [guid]::NewGuid().ToString('N'))) -MustBeNew
    $copied = Join-Path $attempt $Historical.evidence.file
    try {
        $script:RunDirectory = $attempt
        [IO.File]::Copy($Historical.path,$copied,$false)
        $restored = New-RestoredDatabase $Historical.evidence
        $db = Get-IsolatedTarget $restored.database
        $connection = [pscustomobject]@{ Identity=$db; Secret=$script:LocalSecret }
        $release = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../docs/release'))
        $migration = Join-Path $release 'ux-09-10-customer-cart.sql'
        if ((Get-Sha256 $migration) -cne $script:Historical.migration) { throw 'OPS03_RECOVERY_MIGRATION_HASH_MISMATCH' }
        [void](Invoke-Client psql @('-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate',
            '-f',(Join-Path $release 'ux-09-10-customer-cart-preflight.sql')) $db $script:LocalSecret)
        $ownerSql = "SET ROLE neondb_owner;" + [Environment]::NewLine + "SET ux0910.reviewed_execution='customer-cart-reviewed';"
        $guard = Join-Path $attempt 'reviewed-cart-session.sql'
        [IO.File]::WriteAllText($guard,$ownerSql)
        [void](Invoke-Client psql @('-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate',
            '-f',$guard,'-f',$migration) $db $script:LocalSecret -Write)
        Assert-ReleaseSchema $connection
        $archive = Save-TransferArchive $connection $attempt
        Assert-HistoricalSchemaChanges $Historical.evidence.evidence $archive.evidence
        Invoke-PrivatePrismaDiff $connection
        $aggregates = ConvertFrom-Json (Invoke-PgSql $db $script:LocalSecret @'
SELECT json_build_object(
 'orders',(SELECT count(*) FROM public."Order"),
 'customers',(SELECT count(*) FROM public."User" WHERE role='CUSTOMER'),
 'ordersWithInvoice',(SELECT count(*) FROM public."Order" WHERE "paymentInvoiceId" IS NOT NULL),
 'ordersWithTracking',(SELECT count(*) FROM public."Order" WHERE "novaPoshtaTtn" IS NOT NULL),
 'queuedOutbox',(SELECT count(*) FROM public."OrderNotification" WHERE state IN ('PENDING','SENDING','UNKNOWN','RETRY')),
 'favorites',(SELECT count(*) FROM public."CustomerFavorite"),
 'sessions',(SELECT count(*) FROM public."Session"),
 'siteSettings',(SELECT count(*) FROM public."SiteContent"),
 'faviconSettings',(SELECT count(*) FROM public."SiteContent" WHERE key ILIKE '%favicon%'),
 'outbox',(SELECT count(*) FROM public."OrderNotification"))::text;
'@)
        [IO.File]::Move((Join-Path $attempt $archive.file),(Join-Path $run $archive.file))
        [pscustomobject]@{ archive=$archive; historicalSummary=$Historical.evidence.evidence.Summary
            initialRestore=$restored; prisma='MATCH'; aggregates=$aggregates }
    } finally {
        $script:RunDirectory = $run
        Stop-IsolatedCluster
        if ([IO.File]::Exists($copied)) { [IO.File]::Delete($copied) }
    }
}

function Assert-RecoveryStage([string]$Name, $State, [bool]$Compute) {
    if ($Name -eq 'RecoveryStatus' -or $Name -eq 'RecoveryPrepare') { return }
    if (-not $State.backup) { throw 'OPS03_RECOVERY_RECONSTRUCTION_REQUIRED' }
    if ($Name -eq 'RecoveryValidateArchive') { return }
    if (-not $State.archiveValidation -or
        $State.archiveValidation.backupHash -cne $State.backup.sha256 -or
        $State.archiveValidation.PSObject.Properties.Name -cnotcontains 'historicalApplicationSchema') { throw 'OPS03_RECOVERY_PRIVATE_RESTORE_REQUIRED' }
    Assert-HistoricalDefaults $State.archiveValidation.historicalDefaults
    if (-not $Compute) { throw 'OPS03_RECOVERY_CURRENT_TARGET_COMPUTE_CONFIRMATION_REQUIRED' }
    if ($Name -eq 'RecoveryVerify') {
        if ($State.restore -notin @('Started','Restored','Verified')) { throw 'OPS03_RECOVERY_VERIFY_REQUIRES_RESTORE_ATTEMPT' }
    } elseif ($State.restore -cne 'NotStarted') { throw 'OPS03_RECOVERY_RESTORE_ALREADY_ATTEMPTED_USE_VERIFY' }
    if ($Name -eq 'RecoveryRestore' -and (-not $State.preflight -or
        $State.preflight.archiveSha256 -cne $State.backup.sha256)) { throw 'OPS03_RECOVERY_TARGET_PREFLIGHT_REQUIRED' }
}

function Invoke-HistoricalRecovery {
    if ($Stage -eq 'RecoveryTest') {
        if ($RunId -or $ExecuteApproved -or $TargetComputeConfirmed) { throw 'OPS03_RECOVERY_TEST_LOCAL_ONLY' }
        . (Join-Path $PSScriptRoot 'database-transfer-recovery-test.ps1')
        return
    }
    Assert-OperatorExecution
    if (-not $RunId) { throw 'OPS03_RUN_ID_REQUIRED' }
    if ($Stage -ne 'RecoveryStatus' -and -not $ExecuteApproved) { throw 'OPS03_SEPARATE_EXECUTION_APPROVAL_REQUIRED' }
    $script:RecoveryOnly = $true
    $script:RunKey = $RunId
    $local = [Environment]::GetFolderPath('LocalApplicationData')
    $base = Open-PrivateDirectory (Join-Path $local '3dkid-prod-migration-runs')
    $script:RunDirectory = Join-Path $base $RunId
    if ($Stage -ne 'RecoveryPrepare' -and -not [IO.Directory]::Exists($script:RunDirectory)) { throw 'OPS03_RUN_NOT_FOUND' }
    $script:RunDirectory = Open-PrivateDirectory $script:RunDirectory
    $script:Journal = Join-Path $script:RunDirectory 'transfer-report.json'
    $runLock = [IO.File]::Open((Join-Path $script:RunDirectory 'run.lock'),'OpenOrCreate','ReadWrite','None')
    $transferLock = $null
    $targetCredentials = $null
    try {
        if ([IO.File]::Exists($script:Journal)) {
            $script:State = ConvertFrom-Json ([IO.File]::ReadAllText($script:Journal))
            if ($script:State.PSObject.Properties.Name -cnotcontains 'recoveryMode' -or
                $script:State.recoveryMode -cne 'HistoricalOnly' -or $script:State.runId -cne $RunId -or
                $script:State.historicalArchiveSha256 -cne $script:Historical.sha) { throw 'OPS03_RECOVERY_JOURNAL_MISMATCH' }
        } elseif ($Stage -eq 'RecoveryPrepare') {
            $rehearsalPath = Join-Path $base ($script:Historical.rehearsal + '/transfer-report.json')
            $rehearsal = ConvertFrom-Json ([IO.File]::ReadAllText($rehearsalPath))
            if ($rehearsal.runId -cne $script:Historical.rehearsal -or $rehearsal.rehearsal -cne 'Passed') {
                throw 'OPS03_LOCAL_REHEARSAL_REQUIRED'
            }
            $script:State = [pscustomobject][ordered]@{
                version=1; recoveryMode='HistoricalOnly'; runId=$RunId; authorizedUtc=[DateTime]::UtcNow.ToString('o')
                authorization='OPS-03B operator approval: SOURCE quota reached; historical recovery accepted; Frankfurt restore only'
                historicalArchiveSha256=$script:Historical.sha; originalCheckpoint=$script:Historical.checkpoint; rehearsal=$script:Historical.rehearsal
                sourceHost=$script:Endpoints.Source.Server; targetHost=$script:Endpoints.Target.Server
                migrationSha256=$script:Historical.migration; backup=$null; historicalSummary=$null; completedLocal=$null
                archiveValidation=$null; preflight=$null; restore='NotStarted'; verified=$null; targetEmptyDiagnostics=$null
            }
            Save-Transfer
        } else { throw 'OPS03_RECOVERY_JOURNAL_MISSING' }
        Assert-RecoveryStage $Stage $script:State ([bool]$TargetComputeConfirmed)
        if ($Stage -eq 'RecoveryStatus') {
            [pscustomobject]@{ runId=$RunId; mode=$script:State.recoveryMode; checkpoint=$script:State.originalCheckpoint
                rebuilt=[bool]$script:State.backup; independentRestore=[bool]$script:State.archiveValidation
                targetPreflight=[bool]$script:State.preflight; restore=$script:State.restore
                verified=[bool]$script:State.verified } | ConvertTo-Json -Compress
            return
        }
        Assert-PgTools
        if ($Stage -eq 'RecoveryPrepare') {
            if (-not $script:State.backup) {
                $proof = Get-HistoricalArchive $local
                $script:State.historicalSummary = $proof.evidence.evidence.Summary
                Save-Transfer
                Write-Output 'OPS03 historical archive and OPS-01 receipt verified.'
                $rebuilt = New-ReconstructedArchive $proof
                $script:State.historicalSummary = $rebuilt.historicalSummary
                $script:State.completedLocal = $rebuilt
                $script:State.backup = $rebuilt.archive
                Save-Transfer
            }
        } elseif ($Stage -eq 'RecoveryValidateArchive') {
            if (-not $script:State.archiveValidation -or
                $script:State.archiveValidation.PSObject.Properties.Name -cnotcontains 'historicalApplicationSchema') {
                $archive = Confirm-TransferArchive $script:State.backup
                $script:State.archiveValidation = Test-PrivateArchiveRestore $archive $script:State.backup -RecordHistoricalDefaults
                Save-Transfer
            }
        } else {
            $transferLock = [IO.File]::Open((Join-Path $base 'production-transfer.lock'),'OpenOrCreate','ReadWrite','None')
            Assert-NoOtherRestore $base
            $targetCredentials = Read-TransferCredentials -TargetOnly
            $script:AllowRemote = $true
            $target = $targetCredentials.TARGET_DATABASE_OWNER_URL
            $app = $targetCredentials.TARGET_DATABASE_APP_URL
            $backup = $script:State.backup
            $archivedDefaults = $script:State.archiveValidation.historicalDefaults
            $defaults = Get-ExpectedTargetPlatformDefaults $archivedDefaults
            [void](Confirm-TransferArchive $backup)
            switch ($Stage) {
                'RecoveryTargetCheck' {
                    $identity = Get-TransferIdentity $target -Fenced
                    [void](Get-TransferIdentity $app)
                    try { [void](Invoke-PgSql $target.Identity $target.Secret (Assert-EmptyTransferTarget $target -HistoricalDefaults $defaults)) }
                    catch {
                        if ($_.Exception.Message -notmatch '_SQLSTATE_OT102$') { throw }
                        $diagnostics = Get-TargetEmptyDiagnostics $target
                        $defaultsSql = Get-PublicDefaultsSql
                        $actualDefaults = (Invoke-PgSql $target.Identity $target.Secret "SELECT ($defaultsSql)::text;").Trim()
                        $diagnostics | Add-Member -NotePropertyName archivedPlatformDefaults -NotePropertyValue (ConvertFrom-Json -InputObject $archivedDefaults)
                        $diagnostics | Add-Member -NotePropertyName targetPlatformDefaults -NotePropertyValue (ConvertFrom-Json -InputObject $actualDefaults)
                        $script:State | Add-Member -Force -NotePropertyName targetEmptyDiagnostics -NotePropertyValue $diagnostics
                        Save-Transfer
                        Write-Output ($diagnostics | ConvertTo-Json -Depth 8 -Compress)
                        throw 'OPS03_RECOVERY_TARGET_NOT_EMPTY_OR_NOT_EXCLUSIVE'
                    }
                    Assert-HistoricalTargetContract $target $script:State.historicalSummary
                    $script:State.preflight = [pscustomobject]@{
                        utc=[DateTime]::UtcNow.ToString('o'); archiveSha256=$backup.sha256; identity=$identity
                        host=$target.Identity.Server; project=$target.Identity.Project; branch=$target.Identity.Branch
                        targetComputeAttested=$true; productionBinding='Virginia operator-confirmed during OPS-03B' }
                    Save-Transfer
                }
                'RecoveryRestore' {
                    [void](Get-TransferIdentity $target -Fenced)
                    [void](Invoke-PgSql $target.Identity $target.Secret (Assert-EmptyTransferTarget $target -HistoricalDefaults $defaults))
                    Assert-HistoricalTargetContract $target $script:State.historicalSummary
                    $script:State.restore = 'Started'
                    Save-Transfer
                    Restore-TransferArchive $target $backup -HistoricalDefaults $defaults
                    $script:State.restore = 'Restored'
                    Save-Transfer
                }
                'RecoveryVerify' {
                    [void](Get-TransferIdentity $target -Fenced)
                    $verification = Confirm-TransferData $target $backup $script:State.historicalSummary $script:State.archiveValidation.historicalApplicationSchema
                    $defaultsSql = Get-PublicDefaultsSql
                    $actualDefaults = (Invoke-PgSql $target.Identity $target.Secret "SELECT (($defaultsSql) = $(Quote-Sql $defaults)::jsonb)::text;").Trim()
                    if ($actualDefaults -cne 'true') { throw 'OPS03_RECOVERY_TARGET_PLATFORM_ACL_DRIFT' }
                    $verification | Add-Member -NotePropertyName platformDefaults -NotePropertyValue 'Expected Frankfurt provisioning verified'
                    Confirm-TargetApp $app
                    $script:State.verified = $verification
                    $script:State.restore = 'Verified'
                    Save-Transfer
                }
            }
        }
        Write-Output "OPS03 $Stage PASS. Run ID $RunId"
    } finally {
        if ($targetCredentials) {
            foreach ($connection in $targetCredentials.Values) { $connection.Secret.Dispose() }
        }
        if ($transferLock) { $transferLock.Dispose() }
        $runLock.Dispose()
    }
}
