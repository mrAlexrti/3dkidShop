# The OPS-01 transport remains the sole launcher. No DSN or password is passed as an argument.
$script:Ops01Client = (Get-Command New-Client -CommandType Function).ScriptBlock

function New-PrivateRoots {
    if (-not $script:CredentialCa -or (Get-Sha256 $script:CredentialCa) -cne $script:CredentialCaHash) {
        throw 'OPS03_CA_BUNDLE_CHANGED_OR_MISSING'
    }
    $script:CredentialCa.Replace('\','/')
}

function New-Client([string]$Tool, [string[]]$Arguments, $Target, [Security.SecureString]$Password, [switch]$Write) {
    if ($Target -and $Target.Kind -ceq 'IsolatedApp') {
        if (-not $script:ClusterRunning -or $script:AllowRemote -or $Tool -cne 'psql' -or $Write -or
            $Target.Server -cne '127.0.0.1' -or $Target.Port -ne $script:ClusterPort -or
            $Target.Role -cne 'app_3dkid' -or $Target.Database -cnotmatch '^ops01_restore_[a-f0-9]{32}$') {
            throw 'OPS03_DISPOSABLE_APP_CONNECTION_REFUSED'
        }
        $info = & $script:Ops01Client $Tool $Arguments (Get-IsolatedTarget $Target.Database) $Password
        $info.Arguments = $info.Arguments.Replace('"-U" "' + $script:ClusterOwner + '"','"-U" "app_3dkid"')
        return $info
    }
    $remote = $Target -and $Target.Kind -ceq 'Production'
    if ($remote) {
        if (-not $script:AllowRemote -or -not $Password) { throw 'OPS03_REMOTE_CONNECTION_REFUSED' }
        $approved = @($script:Endpoints.Values | Where-Object {
            $_.Server -ceq $Target.Server -and $_.Database -ceq $Target.Database -and
            $_.Project -ceq $Target.Project -and $_.Branch -ceq $Target.Branch -and $_.Port -eq $Target.Port
        })
        if ($approved.Count -ne 1 -or $Target.Role -cnotin @('neondb_owner','app_3dkid')) { throw 'OPS03_ENDPOINT_REFUSED' }
        $isTarget = $Target.Server -ceq $script:Endpoints.Target.Server
        if ($script:RecoveryOnly -and -not $isTarget) { throw 'OPS03_RECOVERY_SOURCE_CONNECTION_REFUSED' }
        if (($Target.Role -ceq 'app_3dkid' -and (-not $isTarget -or $Tool -cne 'psql')) -or
            ($Write -and (-not $isTarget -or -not $script:RestoreActive -or $Target.Role -cne 'neondb_owner'))) {
            throw 'OPS03_REMOTE_WRITE_OR_ROLE_REFUSED'
        }
    }
    $info = & $script:Ops01Client $Tool $Arguments $Target $Password -Write:$Write
    if ($remote) {
        $info.EnvironmentVariables['PGCHANNELBINDING'] = 'require'
        $info.EnvironmentVariables['PGAPPNAME'] = '3dkid_ops03'
    }
    $info
}

function Assert-OperatorExecution {
    if ($env:OPS02_MODE -or $env:OPS02_DEPLOYMENT -or $env:VERCEL -or $env:VERCEL_ENV -or $env:npm_lifecycle_event -or
        $env:VERCEL_TARGET_ENV -or $env:OPS02_SANDBOX -or $env:NODE_ENV -in @('development','test')) {
        throw 'OPS03_OPERATOR_ONLY'
    }
    if (@(Get-ChildItem Env: | Where-Object { $_.Name -match '^(PG|SSLKEYLOGFILE$)' }).Count) {
        throw 'OPS03_CLEAR_INHERITED_POSTGRES_ENVIRONMENT'
    }
}

function Assert-PrivateCredentialPath([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { throw 'OPS03_CREDENTIAL_FILE_MISSING_OR_INACCESSIBLE' }
    $item = Get-Item -LiteralPath $Path
    $acl = Get-Acl -LiteralPath $item.FullName
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -cne $sid -or
        @($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]) | Where-Object {
            $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -notin @($sid,'S-1-5-18','S-1-5-32-544')
        }).Count) {
        throw 'OPS03_CREDENTIAL_ACL_NOT_PRIVATE'
    }
}

function Convert-TransferCredential([string]$Value, $Expected, [string]$Role, [string]$Ca) {
    # Do not use a URI parser that silently normalizes host, dot-segments, or routing syntax.
    $match = [regex]::Match($Value, '\Apostgres(?:ql)?://(?<role>[a-z0-9_]+):(?<secret>(?:%[A-Fa-f0-9]{2}|[A-Za-z0-9._~!$&''()*+,;=:\-])+)@(?<host>[a-z0-9.-]+)(?::5432)?/neondb(?:\?(?<query>[^?#\s]+))?\z')
    if (-not $match.Success -or $match.Groups['role'].Value -cne $Role -or
        $match.Groups['host'].Value -cne $Expected.Server) { throw 'OPS03_CREDENTIAL_URL_IDENTITY_MISMATCH' }
    $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    if ($match.Groups['query'].Success) {
        foreach ($option in $match.Groups['query'].Value.Split('&')) {
            $entry = $option.Split('=',2)
            if ($entry.Count -ne 2 -or -not $seen.Add($entry[0])) { throw 'OPS03_CREDENTIAL_QUERY_REJECTED' }
            switch -CaseSensitive ($entry[0]) {
                'sslmode' { if ($entry[1] -cnotin @('require','verify-full')) { throw 'OPS03_CREDENTIAL_TLS_UNSAFE' } }
                'channel_binding' { if ($entry[1] -cne 'require') { throw 'OPS03_CREDENTIAL_CHANNEL_BINDING_UNSAFE' } }
                'sslrootcert' {
                    if ([uri]::UnescapeDataString($entry[1]).Replace('\','/') -ine $Ca.Replace('\','/')) {
                        throw 'OPS03_CREDENTIAL_CA_OVERRIDE_REFUSED'
                    }
                }
                default { throw 'OPS03_CREDENTIAL_QUERY_REJECTED' }
            }
        }
    }
    $secret = [uri]::UnescapeDataString($match.Groups['secret'].Value)
    if (-not $secret -or $secret -match '[\x00-\x1f\x7f]') { throw 'OPS03_CREDENTIAL_SECRET_INVALID' }
    [pscustomobject]@{
        Identity=[pscustomobject]@{ Kind=$Expected.Kind; Server=$Expected.Server; Port=$Expected.Port; Database=$Expected.Database
            Role=$Role; Project=$Expected.Project; Branch=$Expected.Branch }
        Secret=(ConvertTo-SecureString $secret -AsPlainText -Force)
    }
}

function Read-TransferCredentials([switch]$TargetOnly) {
    try {
        $base = Assert-LocalPath (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) '3dkid-prod-migration')
        $file = Join-Path $base 'database.env'
        $ca = Join-Path $base 'cacert.pem'
        foreach ($path in @($base,$file,$ca)) { Assert-PrivateCredentialPath $path }
        if ((Get-Item -LiteralPath $file).Length -gt 32768 -or
            (Get-Item -LiteralPath $ca).Length -gt 4194304 -or
            [IO.File]::ReadAllText($ca) -notmatch '-----BEGIN CERTIFICATE-----') { throw 'OPS03_CREDENTIAL_OR_CA_FORMAT_INVALID' }
        $values = @{}
        foreach ($line in [IO.File]::ReadLines($file)) {
            if ($line -match '^\s*(?:#.*)?$') { continue }
            $match = [regex]::Match($line,'^\s*(SOURCE_DATABASE_OWNER_URL|TARGET_DATABASE_OWNER_URL|TARGET_DATABASE_APP_URL)\s*=\s*(.+?)\s*$')
            if (-not $match.Success -or $values.ContainsKey($match.Groups[1].Value)) { throw 'OPS03_CREDENTIAL_KEYS_INVALID_OR_DUPLICATE' }
            $value = $match.Groups[2].Value
            if ($value -match '^".*"$|^''.*''$') { $value = $value.Substring(1,$value.Length-2) }
            $values[$match.Groups[1].Value] = $value
        }
        if ($values.Count -ne 3) { throw 'OPS03_THREE_CREDENTIALS_REQUIRED' }
        $result = @{}
        try {
            if (-not $TargetOnly) {
                $result['SOURCE_DATABASE_OWNER_URL'] = Convert-TransferCredential $values.SOURCE_DATABASE_OWNER_URL $script:Endpoints.Source 'neondb_owner' $ca
            }
            $result['TARGET_DATABASE_OWNER_URL'] = Convert-TransferCredential $values.TARGET_DATABASE_OWNER_URL $script:Endpoints.Target 'neondb_owner' $ca
            $result['TARGET_DATABASE_APP_URL'] = Convert-TransferCredential $values.TARGET_DATABASE_APP_URL $script:Endpoints.Target 'app_3dkid' $ca
            $script:CredentialCa = $ca
            $script:CredentialCaHash = Get-Sha256 $ca
            $result
        } catch {
            foreach ($connection in $result.Values) { $connection.Secret.Dispose() }
            throw
        }
    } catch [UnauthorizedAccessException] { throw 'OPS03_CREDENTIAL_FILE_MISSING_OR_INACCESSIBLE' }
}

function Save-Transfer { Write-AtomicJson $script:Journal $script:State }

function Assert-PgTools {
    foreach ($tool in @('psql','pg_dump','pg_restore','initdb')) {
        if ((Invoke-Client $tool @('--version')) -notmatch '\(PostgreSQL\) 18(?:\.|$)') { throw 'OPS03_POSTGRES_18_TOOLS_REQUIRED' }
    }
}

function Assert-NoOtherRestore([string]$Root) {
    foreach ($other in Get-ChildItem -LiteralPath $Root -Directory) {
        if ($other.Name -ceq $script:RunKey -or $other.Name -cnotmatch '^[a-f0-9]{32}$') { continue }
        $file = Join-Path $other.FullName 'transfer-report.json'
        if (-not [IO.File]::Exists($file)) { throw 'OPS03_OTHER_RUN_JOURNAL_UNRESOLVED' }
        $state = ConvertFrom-Json ([IO.File]::ReadAllText($file))
        if ($state.restore -in @('Started','Restored','Verified')) { throw 'OPS03_USE_EXISTING_PRODUCTION_RESTORE_RUN' }
    }
}

function Confirm-Transfer([string]$Phrase) {
    if ((Read-Host "Type $Phrase to continue; see the OPS-03 runbook") -cne $Phrase) { throw 'OPS03_OPERATOR_ATTESTATION_REQUIRED' }
}

function Get-TransferIdentity($Connection, [switch]$Source, [switch]$Fenced) {
    $expected = $Connection.Identity
    $sql = @'
SELECT json_build_object('db',current_database(),'session',session_user,'role',current_user,
  'version',current_setting('server_version_num')::int,'readOnly',current_setting('transaction_read_only')='on',
  'owner',pg_get_userbyid(d.datdba),'ownerUsable',pg_has_role(current_user,d.datdba,'USAGE'),
  'backendTls',(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),
  'runtimeSafe',coalesce((SELECT NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
    AND r.oid<>d.datdba AND NOT EXISTS (SELECT FROM pg_auth_members m WHERE m.member=r.oid)
    AND NOT has_database_privilege(r.oid,d.oid,'CREATE')
    AND NOT EXISTS (SELECT FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
      AND has_schema_privilege(r.oid,n.oid,'CREATE'))
    FROM pg_roles r WHERE r.rolname='app_3dkid'),false),
  'runtimeLogin',(SELECT rolcanlogin FROM pg_roles WHERE rolname='app_3dkid'),
  'activeClients',(SELECT count(*) FROM pg_stat_activity WHERE datid=d.oid AND backend_type='client backend'
    AND pid<>pg_backend_pid()),
  'preparedTransactions',(SELECT count(*) FROM pg_prepared_xacts WHERE database=current_database()),
  'devMarker',to_regnamespace('ops02_guard') IS NOT NULL)::text
FROM pg_database d WHERE d.datname=current_database();
'@
    $result = ConvertFrom-Json (Invoke-PgSql $expected $Connection.Secret $sql)
    if ($result.db -cne $expected.Database -or $result.session -cne $expected.Role -or $result.role -cne $expected.Role) {
        throw 'OPS03_CONNECTED_DATABASE_OR_ROLE_MISMATCH'
    }
    if ($result.version -lt 180000 -or $result.version -ge 190000) { throw 'OPS03_POSTGRES_18_REQUIRED' }
    if (-not $result.readOnly -or -not $result.runtimeSafe -or ($expected.Role -cne 'app_3dkid' -and -not $result.ownerUsable)) {
        throw 'OPS03_READONLY_OWNER_OR_RUNTIME_ROLE_CHECK_FAILED'
    }
    if ($expected.Kind -ceq 'Production' -and ($result.owner -cne 'neondb_owner' -or $result.devMarker)) {
        throw 'OPS03_PRODUCTION_OWNER_OR_MARKER_MISMATCH'
    }
    if ((-not $Source -and $result.runtimeLogin -ne $true) -or
        ($Fenced -and ($result.activeClients -ne 0 -or $result.preparedTransactions -ne 0 -or ($Source -and $result.runtimeLogin -ne $false)))) {
        throw 'OPS03_WRITE_FENCE_OR_RUNTIME_LOGIN_CHECK_FAILED'
    }
    $result
}

function Get-DatabaseContract($Connection) {
    $sql = @'
SELECT json_build_object(
  'owner',pg_get_userbyid(d.datdba),'encoding',pg_encoding_to_char(d.encoding),'provider',d.datlocprovider,
  'collation',d.datcollate,'ctype',d.datctype,'locale',d.datlocale,'icuRules',d.daticurules,
  'collationVersion',d.datcollversion,
  'acl',(SELECT coalesce(json_agg(coalesce(r.rolname,'PUBLIC')||':'||a.privilege_type||':'||a.is_grantable
    ||':'||pg_get_userbyid(a.grantor) ORDER BY coalesce(r.rolname,'PUBLIC') COLLATE "C",a.privilege_type,
    a.is_grantable,pg_get_userbyid(a.grantor) COLLATE "C"),'[]') FROM aclexplode(coalesce(d.datacl,acldefault('d',d.datdba))) a
    LEFT JOIN pg_roles r ON r.oid=a.grantee),
  'settings',(SELECT coalesce(json_agg(json_build_array(coalesce(r.rolname,'database'),
    encode(sha256(convert_to((SELECT array_agg(v ORDER BY v COLLATE "C")::text FROM unnest(s.setconfig) v),'UTF8')),'hex'))
    ORDER BY coalesce(r.rolname,'database') COLLATE "C"),'[]')
    FROM pg_db_role_setting s LEFT JOIN pg_roles r ON r.oid=s.setrole
    WHERE s.setdatabase=d.oid OR (s.setdatabase=0 AND r.rolname IN ('app_3dkid','neondb_owner'))),
  'extensions',(SELECT coalesce(json_agg(json_build_array(e.extname,e.extversion,n.nspname,pg_get_userbyid(e.extowner)) ORDER BY e.extname COLLATE "C"),'[]')
    FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace),
  'unsupportedReplication', EXISTS(SELECT FROM pg_publication) OR EXISTS(SELECT FROM pg_replication_slots WHERE database=current_database()),
  'unsupportedStorage', EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','S') AND c.relpersistence='u')
)::text FROM pg_database d WHERE d.datname=current_database();
'@
    $contract = ConvertFrom-Json (Invoke-PgSql $Connection.Identity $Connection.Secret $sql)
    if ($contract.unsupportedReplication -or $contract.unsupportedStorage) { throw 'OPS03_REPLICATION_OR_UNLOGGED_OBJECT_REQUIRES_REVIEW' }
    $contract
}
function Assert-EmptyTransferTarget($Connection, [switch]$DropPublic, [string]$HistoricalDefaults = '') {
    $drop = if ($DropPublic) { 'DROP SCHEMA public RESTRICT;' } else { '' }
    $allowedDependent = ''
    $defaultCheck = ''
    if ($HistoricalDefaults) {
        if ($DropPublic) { throw 'OPS03_HISTORICAL_PUBLIC_SCHEMA_RECREATE_REFUSED' }
        $defaultsSql = Get-PublicDefaultsSql
        $allowedDependent = "AND NOT (classid='pg_default_acl'::regclass AND objid IN (SELECT oid FROM pg_default_acl WHERE defaclnamespace=to_regnamespace('public') AND defaclrole=to_regrole('cloud_admin') AND defaclobjtype IN ('r','S')))"
        $defaultCheck = "OR ($defaultsSql) IS DISTINCT FROM $(Quote-Sql $HistoricalDefaults)::jsonb"
    }
    $tag = '$ops03$'
    @"
DO $tag BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('3dkid-ops03-restore',0))
  THEN RAISE EXCEPTION USING ERRCODE='OT104',MESSAGE='Concurrent transfer refused'; END IF;
  IF current_database() <> $(Quote-Sql $Connection.Identity.Database) OR current_user <> $(Quote-Sql $Connection.Identity.Role)
    OR session_user <> current_user OR NOT pg_has_role(current_user,(SELECT datdba FROM pg_database WHERE datname=current_database()),'USAGE')
  THEN RAISE EXCEPTION USING ERRCODE='OT101',MESSAGE='Target identity refused'; END IF;
  IF EXISTS (SELECT FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('public','information_schema'))
     OR EXISTS (SELECT FROM pg_depend WHERE refclassid='pg_namespace'::regclass AND refobjid=to_regnamespace('public') $allowedDependent)
     $defaultCheck
     OR EXISTS (SELECT FROM pg_largeobject_metadata)
     OR EXISTS (SELECT FROM pg_event_trigger)
     OR EXISTS (SELECT FROM pg_publication)
     OR EXISTS (SELECT FROM pg_subscription)
     OR EXISTS (SELECT FROM pg_foreign_server)
     OR EXISTS (SELECT FROM pg_extension WHERE extname<>'plpgsql')
     OR EXISTS (SELECT FROM pg_prepared_xacts WHERE database=current_database())
     OR EXISTS (SELECT FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend' AND pid<>pg_backend_pid())
  THEN RAISE EXCEPTION USING ERRCODE='OT102',MESSAGE='Target not empty or not exclusive'; END IF;
END $tag;
$drop
"@
}

function Assert-ReleaseSchema($Connection) {
    foreach ($name in @('batch-1.9-customer-account-verify.sql','ux-09-10-customer-cart-verify.sql')) {
        $file = Join-Path (Join-Path $PSScriptRoot '../../docs/release') $name
        [void](Invoke-Client psql @('-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','-f',$file) $Connection.Identity $Connection.Secret)
    }
}

function Get-ContractSignature($Contract, [switch]$WithExtensions) {
    $fields = @('owner','encoding','provider','collation','ctype','locale','icuRules','collationVersion','acl','settings')
    if ($WithExtensions) { $fields += 'extensions' }
    Get-SnapshotSignature @($fields | ForEach-Object { $Contract.$_ })
}

function Confirm-CompatibleTarget($Target, $SourceContract) {
    $actual = Get-DatabaseContract $Target
    if ((Get-ContractSignature $actual) -cne (Get-ContractSignature $SourceContract)) {
        throw 'OPS03_DATABASE_LEVEL_CONTRACT_DIFFERS_REVIEW_ACL_SETTINGS_LOCALE'
    }
    $available = (Invoke-PgSql $Target.Identity $Target.Secret @'
SELECT coalesce(json_agg(json_build_array(name,version)),'[]')::text FROM pg_available_extension_versions;
'@) | ConvertFrom-Json
    foreach ($extension in $SourceContract.extensions) {
        if (-not @($available | Where-Object { $_[0] -ceq $extension[0] -and $_[1] -ceq $extension[1] }).Count) {
            throw 'OPS03_EXTENSION_VERSION_NOT_AVAILABLE'
        }
    }
}

function Save-TransferArchive($Connection, [string]$Directory) {
    $file = 'backup-' + [guid]::NewGuid().ToString('N') + '.dump'
    $path = Join-Path $Directory $file
    $partial = "$path.incomplete"
    $keeper = Open-ExportedSnapshot $Connection.Identity $Connection.Secret
    try {
        $evidence = Get-DataEvidence $Connection.Identity $Connection.Secret $keeper.Token
        $schema = Get-SchemaFingerprint $Connection.Identity $Connection.Secret $keeper.Token -WithAcl
        $schemaWithoutAcl = Get-SchemaFingerprint $Connection.Identity $Connection.Secret $keeper.Token
        [void](Invoke-Client pg_dump @('--format=custom','--lock-wait-timeout=5s',"--snapshot=$($keeper.Token)","--file=$partial") $Connection.Identity $Connection.Secret)
        $recheck = Get-DataEvidence $Connection.Identity $Connection.Secret $keeper.Token -Mode Sequences
        if ((Get-SnapshotSignature $evidence.Sequences) -cne (Get-SnapshotSignature $recheck.Sequences)) {
            throw 'OPS03_SEQUENCE_CHANGED_DURING_BACKUP'
        }
    } finally { Close-ExportedSnapshot $keeper }
    [IO.File]::Move($partial,$path)
    $backup = [pscustomobject]@{ file=$file; sha256=(Get-Sha256 $path); bytes=([IO.FileInfo]::new($path)).Length
        checkpointUtc=$keeper.Checkpoint; schemaAndAcl=$schema; schema=$schemaWithoutAcl; objectAcl=$schema
        evidence=$evidence; contract=(Get-DatabaseContract $Connection) }
    [void](Assert-Archive $backup)
    $backup
}

function Confirm-TransferArchive($Backup, [switch]$Fresh) {
    if (-not $Backup) { throw 'OPS03_CURRENT_CAPTURE_REQUIRED' }
    if ($Fresh) {
        $age = [DateTimeOffset]::UtcNow - [DateTimeOffset]::Parse($Backup.checkpointUtc,[cultureinfo]::InvariantCulture)
        if ($age.TotalHours -lt 0 -or $age.TotalHours -gt 4) { throw 'OPS03_CAPTURE_OUTSIDE_FOUR_HOUR_RESTORE_WINDOW' }
    }
    Assert-Archive $Backup
}

function Invoke-ArchiveValidation {
    if ($script:State.restore -cne 'NotStarted') { throw 'OPS03_RESTORE_ALREADY_ATTEMPTED_USE_VERIFY' }
    $backup = $script:State.backup
    $archive = Confirm-TransferArchive $backup -Fresh
    if ($script:State.archiveValidation -and $script:State.archiveValidation.backupHash -ceq $backup.sha256) { return }
    Confirm-Transfer "VALIDATE PRIVATE ARCHIVE $($script:RunKey)"
    $script:State.archiveValidation = Test-PrivateArchiveRestore $archive $backup
    Save-Transfer
}

function Test-PrivateArchiveRestore($Archive, $Backup, [switch]$RecordHistoricalDefaults) {
    $runDirectory = $script:RunDirectory
    $oldRunKey = $script:RunKey
    $validationDirectory = Open-PrivateDirectory (Join-Path $runDirectory ('validation-' + [guid]::NewGuid().ToString('N'))) -MustBeNew
    $copy = Join-Path $validationDirectory $backup.file
    try {
        [IO.File]::Copy($Archive.Path,$copy,$false)
        $script:RunDirectory = $validationDirectory
        $script:RunKey = [guid]::NewGuid().ToString('N')
        $proof = New-RestoredDatabase $backup
        if ($RecordHistoricalDefaults) {
            $restored = Get-IsolatedTarget $proof.database
            $defaultsSql = Get-PublicDefaultsSql
            $defaults = (Invoke-PgSql $restored $script:LocalSecret "SELECT ($defaultsSql)::text;").Trim()
            Assert-HistoricalDefaults $defaults
            $proof | Add-Member -NotePropertyName historicalDefaults -NotePropertyValue $defaults
            $proof | Add-Member -NotePropertyName historicalApplicationSchema -NotePropertyValue (Get-HistoricalSchemaFingerprint ([pscustomobject]@{ Identity=$restored; Secret=$script:LocalSecret }))
        }
    } finally {
        $script:RunDirectory = $runDirectory
        $script:RunKey = $oldRunKey
        Stop-IsolatedCluster
        if ([IO.File]::Exists($copy)) { [IO.File]::Delete($copy) }
    }
    $proof
}

function Restore-TransferArchive($Connection, $Backup, [string]$HistoricalDefaults = '') {
    $archive = Confirm-TransferArchive $Backup
    $data = Join-Path $script:RunDirectory ('restore-' + [guid]::NewGuid().ToString('N') + '.sql')
    $guard = "$data.begin"
    $commit = "$data.end"
    $tocFile = "$data.toc"
    try {
        # pg_restore renders the pinned archive offline. psql runs the empty-target
        # guard, the restore and COMMIT on one verified connection.
        $createsPublic = $archive.Toc -match '(?m)^\d+;\s+\d+\s+\d+\s+SCHEMA - public\s'
        $render = @("--file=$data")
        if ($HistoricalDefaults) {
            $toc = Select-HistoricalRestoreToc $archive.Toc
            [IO.File]::WriteAllText($tocFile,$toc,[Text.UTF8Encoding]::new($false))
            $render += "--use-list=$tocFile"
        }
        [void](Invoke-Client pg_restore ($render + @($archive.Path)))
        [IO.File]::WriteAllText($guard,"BEGIN; " + (Assert-EmptyTransferTarget $Connection -DropPublic:$createsPublic -HistoricalDefaults $HistoricalDefaults),[Text.UTF8Encoding]::new($false))
        [IO.File]::WriteAllText($commit,'COMMIT;',[Text.UTF8Encoding]::new($false))
        if ((Get-Sha256 $archive.Path) -cne $Backup.sha256) { throw 'OPS03_ARCHIVE_CHANGED_DURING_RESTORE_PREPARATION' }
        $script:RestoreActive = $true
        $script:ProductionWriteApproved = $true
        [void](Invoke-Client psql @('-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','-f',$guard,'-f',$data,'-f',$commit) $Connection.Identity $Connection.Secret -Write)
    } finally {
        $script:RestoreActive = $false
        $script:ProductionWriteApproved = $false
        foreach ($file in @($data,$commit,$guard,$tocFile)) { if ([IO.File]::Exists($file)) { [IO.File]::Delete($file) } }
    }
}

function Confirm-TransferData($Connection, $Backup, $HistoricalSummary = $null, [string]$HistoricalApplicationSchema = '') {
    $inventory = Get-DataEvidence $Connection.Identity $Connection.Secret
    if ((Get-SnapshotSignature $inventory.Tables) -cne (Get-SnapshotSignature $Backup.evidence.Tables) -or
        (Get-SnapshotSignature $inventory.Sequences) -cne (Get-SnapshotSignature $Backup.evidence.Sequences)) {
        throw 'OPS03_DATA_OR_SEQUENCE_MISMATCH'
    }
    if ($HistoricalSummary) {
        if (-not $HistoricalApplicationSchema -or (Get-HistoricalSchemaFingerprint $Connection) -cne $HistoricalApplicationSchema) {
            throw 'OPS03_RECOVERY_APPLICATION_SCHEMA_OWNERSHIP_OR_ACL_MISMATCH'
        }
        Assert-HistoricalTargetContract $Connection $HistoricalSummary
    } else {
        if ((Get-SchemaFingerprint $Connection.Identity $Connection.Secret -WithAcl) -cne $Backup.schemaAndAcl) {
            throw 'OPS03_SCHEMA_OWNERSHIP_OR_ACL_MISMATCH'
        }
        if ((Get-ContractSignature (Get-DatabaseContract $Connection) -WithExtensions) -cne
            (Get-ContractSignature $Backup.contract -WithExtensions)) { throw 'OPS03_RESTORED_DATABASE_CONTRACT_MISMATCH' }
    }
    Assert-ReleaseSchema $Connection
    [pscustomobject]@{ verifiedUtc=[DateTime]::UtcNow.ToString('o'); archiveSha256=$Backup.sha256
        schemaAndAcl='MATCH'; tables=@($inventory.Tables).Count; sequences=@($inventory.Sequences).Count
        data='MATCH'; databaseContract='MATCH'; releaseChecks='PASS' }
}

function Confirm-TargetApp($Connection) {
    [void](Get-TransferIdentity $Connection)
    $file = Join-Path $PSScriptRoot 'database-transfer-app.sql'
    [void](Invoke-Client psql @('-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','-f',$file) $Connection.Identity $Connection.Secret)
}

function Invoke-TransferStage([string]$Stage, $Credentials) {
    $source = $Credentials.SOURCE_DATABASE_OWNER_URL
    $target = $Credentials.TARGET_DATABASE_OWNER_URL
    $app = $Credentials.TARGET_DATABASE_APP_URL
    $backup = $script:State.backup
    switch ($Stage) {
        'Preflight' {
            if ($backup -or $script:State.restore -cne 'NotStarted') { throw 'OPS03_CAPTURE_EXISTS_USE_EXISTING_RUN' }
            Confirm-Transfer "VERIFY $($script:Endpoints.Source.Project) TO $($script:Endpoints.Target.Project)"
            $from = Get-TransferIdentity $source -Source
            $to = Get-TransferIdentity $target
            [void](Get-TransferIdentity $app)
            [void](Invoke-PgSql $target.Identity $target.Secret (Assert-EmptyTransferTarget $target))
            Assert-ReleaseSchema $source
            [void](Get-DataEvidence $source.Identity $source.Secret -Mode Summary)
            $contract = Get-DatabaseContract $source
            Confirm-CompatibleTarget $target $contract
            $script:State.preflight = [pscustomobject]@{ utc=[DateTime]::UtcNow.ToString('o'); source=$from; target=$to
                sourceHost=$source.Identity.Server; targetHost=$target.Identity.Server
                sourceProject=$source.Identity.Project; targetProject=$target.Identity.Project
                sourceBranch=$source.Identity.Branch; targetBranch=$target.Identity.Branch
                contract=$contract; schemaAndAcl=(Get-SchemaFingerprint $source.Identity $source.Secret -WithAcl) }
            Save-Transfer
        }
        'Capture' {
            if ($backup) { [void](Confirm-TransferArchive $backup); return }
            if (-not $script:State.preflight -or $script:State.restore -cne 'NotStarted') { throw 'OPS03_PREFLIGHT_REQUIRED' }
            Confirm-Transfer "CAPTURE FENCED SOURCE $($script:RunKey)"
            [void](Get-TransferIdentity $source -Source -Fenced)
            $captured = Save-TransferArchive $source $script:RunDirectory
            [void](Get-TransferIdentity $source -Source -Fenced)
            if ($captured.schemaAndAcl -cne $script:State.preflight.schemaAndAcl -or
                (Get-ContractSignature $captured.contract -WithExtensions) -cne
                (Get-ContractSignature $script:State.preflight.contract -WithExtensions)) { throw 'OPS03_SOURCE_DRIFT_AFTER_PREFLIGHT' }
            $script:State.backup = $captured
            Save-Transfer
        }
        'Restore' {
            if ($script:State.restore -cne 'NotStarted') { throw 'OPS03_RESTORE_ALREADY_ATTEMPTED_USE_VERIFY' }
            [void](Confirm-TransferArchive $backup -Fresh)
            if (-not $script:State.archiveValidation -or $script:State.archiveValidation.backupHash -cne $backup.sha256) {
                throw 'OPS03_PRIVATE_ARCHIVE_RESTORE_VERIFICATION_REQUIRED'
            }
            $prefix = $backup.sha256.Substring(0,12)
            Confirm-Transfer "RESTORE EMPTY FRANKFURT $($script:RunKey) $prefix"
            [void](Get-TransferIdentity $source -Source -Fenced)
            [void](Get-TransferIdentity $target -Fenced)
            [void](Invoke-PgSql $target.Identity $target.Secret (Assert-EmptyTransferTarget $target))
            Confirm-CompatibleTarget $target $backup.contract
            $script:State.restore = 'Started'
            Save-Transfer
            Restore-TransferArchive $target $backup
            $script:State.restore = 'Restored'
            Save-Transfer
        }
        'Verify' {
            if ($script:State.cutoverReady -or $script:State.restore -notin @('Started','Restored','Verified')) {
                throw 'OPS03_VERIFY_REQUIRES_PRE_CUTOVER_RESTORE_ATTEMPT'
            }
            [void](Confirm-TransferArchive $backup)
            [void](Get-TransferIdentity $target -Fenced)
            $evidence = Confirm-TransferData $target $backup
            Confirm-TargetApp $app
            $script:State.verified = $evidence
            $script:State.restore = 'Verified'
            Save-Transfer
        }
        'CutoverReady' {
            if (-not $script:State.verified) { throw 'OPS03_TARGET_VERIFICATION_REQUIRED' }
            Confirm-Transfer "CONFIRM DUAL FENCE $($script:RunKey)"
            [void](Get-TransferIdentity $source -Source -Fenced)
            [void](Get-TransferIdentity $target -Fenced)
            # Recheck both copies before declaring readiness. A resumed writer must
            # not leave unnoticed changes behind in either database.
            [void](Confirm-TransferData $source $backup)
            $script:State.verified = Confirm-TransferData $target $backup
            $script:State.cutoverReady = [DateTime]::UtcNow.ToString('o')
            Save-Transfer
        }
        'PostCutover' {
            if (-not $script:State.cutoverReady) { throw 'OPS03_CUTOVER_READINESS_REQUIRED' }
            Confirm-Transfer "VERIFY HOSTED TARGET $($script:RunKey)"
            [void](Get-TransferIdentity $source -Source -Fenced)
            [void](Get-TransferIdentity $target)
            Confirm-TargetApp $app
            $script:State.postCutover = [DateTime]::UtcNow.ToString('o')
            Save-Transfer
        }
    }
}
