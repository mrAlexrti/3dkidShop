Assert-PgTools
$testChecks = [Collections.Generic.List[string]]::new()
function Confirm-Rejection([scriptblock]$Test,[string]$Expected,[string]$Label) {
    try { & $Test | Out-Null }
    catch {
        if ($_.Exception.Message -cnotmatch $Expected) { throw }
        $testChecks.Add($Label)
        return
    }
    throw 'OPS03_EXPECTED_REJECTION_MISSING'
}

$fakeOwner = 'postgresql://neondb_owner:synthetic%40password@'
$fakeApp = 'postgresql://app_3dkid:synthetic@'
$fakeCa = 'C:/synthetic/cacert.pem'
$parsed = Convert-TransferCredential ($fakeOwner+$script:Endpoints.Source.Server+'/neondb?sslmode=verify-full') $script:Endpoints.Source 'neondb_owner' $fakeCa
$parsed.Secret.Dispose()
Confirm-Rejection { Convert-TransferCredential ($fakeOwner+$script:Endpoints.Source.Server+'/neondb') $script:Endpoints.Target 'neondb_owner' $fakeCa } 'OPS03_CREDENTIAL_URL_IDENTITY_MISMATCH' 'swapped source/target credential rejected'
Confirm-Rejection { Convert-TransferCredential ($fakeApp+$script:Endpoints.Target.Server+'/neondb?hostaddr=127.0.0.1') $script:Endpoints.Target 'app_3dkid' $fakeCa } 'OPS03_CREDENTIAL_QUERY_REJECTED' 'routing override rejected'
Confirm-Rejection { Convert-TransferCredential ($fakeApp+$script:Endpoints.Target.Server+'/neondb?sslmode=disable') $script:Endpoints.Target 'app_3dkid' $fakeCa } 'OPS03_CREDENTIAL_TLS_UNSAFE' 'insecure TLS option rejected'
Confirm-Rejection { Convert-TransferCredential ($fakeApp+$script:Endpoints.Target.Server+'/neondb?sslmode=require&sslmode=verify-full') $script:Endpoints.Target 'app_3dkid' $fakeCa } 'OPS03_CREDENTIAL_QUERY_REJECTED' 'duplicate URL option rejected'
Confirm-Rejection { New-Client psql @('-X') $script:Endpoints.Source } 'OPS03_REMOTE_CONNECTION_REFUSED' 'remote source refused before client creation'
Confirm-Rejection { New-Client psql @('-X') $script:Endpoints.Target -Write } 'OPS03_REMOTE_CONNECTION_REFUSED' 'unauthorized remote target restore refused'

Start-IsolatedCluster
$admin = Get-IsolatedTarget 'postgres'
$sourceDb = 'ops01_restore_' + [guid]::NewGuid().ToString('N')
$targetDb = 'ops01_restore_' + [guid]::NewGuid().ToString('N')
$source = [pscustomobject]@{ Identity=(Get-IsolatedTarget $sourceDb); Secret=$script:LocalSecret }
$target = [pscustomobject]@{ Identity=(Get-IsolatedTarget $targetDb); Secret=$script:LocalSecret }
$appPassword = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$fixtureAppSecret = ConvertTo-SecureString $appPassword -AsPlainText -Force
try {
    [void](Invoke-PgSql $admin $script:LocalSecret @"
CREATE ROLE app_3dkid LOGIN PASSWORD '$appPassword' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE DATABASE $sourceDb TEMPLATE template0;
CREATE DATABASE $targetDb TEMPLATE template0;
"@ -Write)
} finally { $appPassword = $null }
$testChecks.Add('two independent disposable databases created on the verified loopback listener')
try {
    $root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
    $baseline = [IO.File]::ReadAllText((Join-Path $root 'scripts/development/baseline-pre-cart.sql'))
    [void](Invoke-PgSql $source.Identity $source.Secret $baseline -Write)
    $cart = Join-Path $root 'docs/release/ux-09-10-customer-cart.sql'
    if ((Get-Sha256 $cart) -cne '64a946df5ff64ff25a2af3ab840c41ec99507f45be5f48faac63a619dacd8187') {
        throw 'OPS03_SYNTHETIC_SCHEMA_RELEASE_CHECKSUM_MISMATCH'
    }
    $cartSql = "SET ux0910.reviewed_execution='customer-cart-reviewed';" + [Environment]::NewLine + [IO.File]::ReadAllText($cart)
    [void](Invoke-PgSql $source.Identity $source.Secret $cartSql -Write)
    $seed = [IO.File]::ReadAllText((Join-Path $root 'scripts/development/seed.sql')).Replace('__PRODUCT_COUNT__','7').Replace('__CUSTOMER_PASSWORD_HASH__','synthetic-ops03-no-login')
    [void](Invoke-PgSql $source.Identity $source.Secret $seed -Write)
    [void](Invoke-PgSql $source.Identity $source.Secret @'
INSERT INTO public."OrderNotification"(id,"orderId",event,channel,state,payload,"attemptCount")
VALUES ('ops03_notification','ops02_paid_order','ORDER_PAID','email','RETRY','{"synthetic":true}',2);
CREATE SCHEMA ops03_checks;
CREATE TABLE ops03_checks.composite (a int,b int,PRIMARY KEY(a,b));
INSERT INTO ops03_checks.composite VALUES(1,2),(1,4);
CREATE TABLE ops03_checks.no_pk(value text);
INSERT INTO ops03_checks.no_pk VALUES('same'),('same'),(NULL);
CREATE TABLE ops03_checks.ident(id bigint GENERATED ALWAYS AS IDENTITY,value text);
INSERT INTO ops03_checks.ident(value) VALUES('sequence position');
SELECT setval('ops03_checks.ident_id_seq',19,false);
CREATE VIEW ops03_checks.some_view AS SELECT a,b FROM ops03_checks.composite;
CREATE FUNCTION ops03_checks.noop() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE TRIGGER noop BEFORE INSERT ON ops03_checks.composite FOR EACH ROW EXECUTE FUNCTION ops03_checks.noop();
ALTER TABLE ops03_checks.no_pk ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_synthetic ON ops03_checks.no_pk FOR SELECT TO app_3dkid USING(true);
GRANT USAGE ON SCHEMA ops03_checks TO app_3dkid;
ALTER DEFAULT PRIVILEGES IN SCHEMA ops03_checks GRANT SELECT ON TABLES TO app_3dkid;
'@ -Write)
    Assert-ReleaseSchema $source
    [void](Get-TransferIdentity $source -Source)
    [void](Get-TransferIdentity $target)
    Confirm-Rejection { Get-TransferIdentity $source -Source -Fenced } 'OPS03_WRITE_FENCE_OR_RUNTIME_LOGIN_CHECK_FAILED' 'source must reject application login before capture'
    $wrong = [pscustomobject]@{ Identity=(Get-IsolatedTarget 'ops01_restore_00000000000000000000000000000000'); Secret=$source.Secret }
    Confirm-Rejection { Get-TransferIdentity $wrong } 'OPS01_CLIENT_PSQL_EXIT_' 'wrong disposable database rejected'
    Confirm-Rejection { Invoke-PgSql $source.Identity $source.Secret (Assert-EmptyTransferTarget $source) } 'OPS01_CLIENT_PSQL_EXIT_.*OT102' 'populated destination rejected'
    [void](Invoke-PgSql $target.Identity $target.Secret (Assert-EmptyTransferTarget $target))
    Confirm-CompatibleTarget $target (Get-DatabaseContract $source)
    [void](Invoke-PgSql $admin $script:LocalSecret 'ALTER ROLE app_3dkid NOLOGIN;' -Write)
    [void](Get-TransferIdentity $source -Source -Fenced)
    $backup = Save-TransferArchive $source $script:RunDirectory
    [void](Get-TransferIdentity $source -Source -Fenced)
    [void](Invoke-PgSql $admin $script:LocalSecret 'ALTER ROLE app_3dkid LOGIN;' -Write)
    $testChecks.Add('coherent source snapshot, readable custom archive and matching sequence observations')
    $badName = 'backup-' + [guid]::NewGuid().ToString('N') + '.dump'
    [IO.File]::WriteAllText((Join-Path $script:RunDirectory $badName),'truncated synthetic archive')
    $bad = [pscustomobject]@{ file=$badName; sha256=$backup.sha256 }
    Confirm-Rejection { Confirm-TransferArchive $bad } 'OPS01_BACKUP_CHECKSUM_MISMATCH' 'truncated archive checksum rejected'
    $bad.sha256 = Get-Sha256 (Join-Path $script:RunDirectory $badName)
    Confirm-Rejection { Confirm-TransferArchive $bad } 'OPS01_CLIENT_PG_RESTORE_EXIT_' 'archive with correct checksum and invalid TOC rejected'
    [IO.File]::Delete((Join-Path $script:RunDirectory $badName))
    # Test the restoration session's guard independently of the earlier preflight.
    Confirm-Rejection { Restore-TransferArchive $source $backup } 'OPS01_CLIENT_PSQL_EXIT_.*OT102' 'in-transaction guard rejects a populated destination'
    Restore-TransferArchive $target $backup
    $proof = Confirm-TransferData $target $backup
    $testChecks.Add('fresh target data, sequence state, release SQL, ownership and ACLs match')
    Confirm-Rejection { Restore-TransferArchive $target $backup } 'OPS01_CLIENT_PSQL_EXIT_.*OT102' 'repeat restore refused after committed result'
    [void](Confirm-TransferData $target $backup)
    $testChecks.Add('read-only Verify proves outcome after an ambiguous commit')
    [void](Invoke-PgSql $target.Identity $target.Secret "UPDATE ops03_checks.no_pk SET value='changed' WHERE value='same';" -Write)
    Confirm-Rejection { Confirm-TransferData $target $backup } 'OPS03_DATA_OR_SEQUENCE_MISMATCH' 'same row count with changed content detected'
    [void](Invoke-PgSql $target.Identity $target.Secret "UPDATE ops03_checks.no_pk SET value='same' WHERE value='changed';" -Write)
    $app = [pscustomobject]@{
        Identity=[pscustomobject]@{ Kind='IsolatedApp'; Server='127.0.0.1'; Database=$targetDb; Port=$script:ClusterPort; Role='app_3dkid' }
        Secret=$fixtureAppSecret
    }
    Confirm-TargetApp $app
    foreach ($probe in @('CREATE TABLE public.ops03_forbidden(id int)','TRUNCATE public."CustomerFavorite"','CREATE ROLE ops03_forbidden')) {
        $sql = "BEGIN READ WRITE; $probe; ROLLBACK;"
        Confirm-Rejection { Invoke-PgSql $app.Identity $app.Secret $sql } 'OPS01_CLIENT_PSQL_EXIT_.*42501' 'restricted login rejected a privileged operation'
    }
    [void](Invoke-PgSql $app.Identity $app.Secret @'
BEGIN READ WRITE;
UPDATE public."CustomerCart" SET lines=lines WHERE "userId"='ops02_customer';
INSERT INTO public."CustomerFavorite" ("userId","productId") VALUES ('ops02_customer','ops02_p_3');
ROLLBACK;
'@)
    [void](Confirm-TransferData $target $backup)
    $testChecks.Add('restricted app credential read and write transaction passed; rollback preserved archival evidence')
    $info = & $script:Ops01Client psql @('-X')
    $info.FileName = (Get-Command node -CommandType Application).Source
    $info.WorkingDirectory = $root
    $preload = (Join-Path $root 'scripts/development/no-dotenv.cjs').Replace('\','/')
    $prismaProbe = Join-Path $PSScriptRoot 'database-transfer-prisma.mjs'
    $info.Arguments = '--require "' + $preload + '" --import tsx "' + $prismaProbe + '"'
    $info.EnvironmentVariables.Clear()
    foreach ($name in @('SystemRoot','WINDIR','PATH','PATHEXT','TEMP','TMP','USERPROFILE','LOCALAPPDATA')) {
        $value = [Environment]::GetEnvironmentVariable($name)
        if ($value) { $info.EnvironmentVariables[$name] = $value }
    }
    $info.EnvironmentVariables['OPS03_REHEARSAL_PORT'] = [string]$script:ClusterPort
    $info.EnvironmentVariables['OPS03_REHEARSAL_DATABASE'] = $targetDb
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($fixtureAppSecret)
    try {
        $info.EnvironmentVariables['OPS03_SYNTHETIC_APP_PASSWORD'] = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
        $process = [Diagnostics.Process]::Start($info)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
        $info.EnvironmentVariables.Remove('OPS03_SYNTHETIC_APP_PASSWORD')
    }
    try {
        $output = $process.StandardOutput.ReadToEndAsync()
        $errors = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit(60000) -or $process.ExitCode -ne 0) { throw 'OPS03_RESTORED_PRISMA_CHECK_FAILED' }
        if ($output.GetAwaiter().GetResult() -notmatch '^PASS restored database serves ') { throw 'OPS03_RESTORED_PRISMA_EVIDENCE_MISSING' }
        $testChecks.Add('real Prisma projection, product offer, variant cart, order snapshot and outbox passed against the restored database')
    } finally {
        if (-not $process.HasExited) { $process.Kill() }
        $process.Dispose()
    }
    $loopbackPort = $script:ClusterPort
    Stop-IsolatedCluster
    $offlineProof = Test-PrivateArchiveRestore (Confirm-TransferArchive $backup) $backup
    if ($offlineProof.backupHash -cne $backup.sha256) { throw 'OPS03_OFFLINE_RESTORE_EVIDENCE_MISMATCH' }
    $testChecks.Add('independent private archive restore passed through the pinned OPS-01 helper')
    Write-AtomicJson (Join-Path $script:RunDirectory 'rehearsal-report.json') ([ordered]@{
        runId=$script:RunKey; connection='127.0.0.1'; pgMajor=18; providerSideEffects='none'; sourceDb=$sourceDb
        targetDb=$targetDb; postgresPort=$loopbackPort; checkpointUtc=$backup.checkpointUtc; archiveSha256=$backup.sha256
        checks=$testChecks.ToArray(); verification=$proof
    })
    foreach ($check in $testChecks) { Write-Output "PASS $check" }
} finally { $fixtureAppSecret.Dispose() }
