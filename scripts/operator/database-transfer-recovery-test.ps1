# Exercises the new recovery gates without credentials or a database connection.
function Confirm-RecoveryRejection([scriptblock]$Case,[string]$Code) {
    try { & $Case | Out-Null }
    catch {
        if ($_.Exception.Message -cne $Code) { throw }
        Write-Output "PASS $Code"
        return
    }
    throw 'OPS03_EXPECTED_REJECTION_MISSING'
}
$expected = [pscustomobject]@{
    database='neondb'; owner='neondb_owner'; encoding='UTF8'; collation='C.UTF-8'; ctype='C.UTF-8'
    databaseAcl=@('=Tc/neondb_owner','neondb_owner=CTc/neondb_owner'); databaseSettings=@()
}
$alternate = $expected.PSObject.Copy()
$alternate.databaseAcl = @($expected.databaseAcl[1],$expected.databaseAcl[0])
Assert-RecoveryContractParity $expected $alternate
Write-Output 'PASS historical database ACL comparison tolerates reordered grants'
$alternate.collation = 'C'
Confirm-RecoveryRejection { Assert-RecoveryContractParity $expected $alternate } 'OPS03_RECOVERY_TARGET_DATABASE_IDENTITY_OR_LOCALE_DIFFERS'
$alternate.collation = $expected.collation
$alternate.databaseAcl = @('=CTc/neondb_owner')
Confirm-RecoveryRejection { Assert-RecoveryContractParity $expected $alternate } 'OPS03_RECOVERY_TARGET_DATABASE_ACL_OR_SETTINGS_DIFFER'

$state = [pscustomobject]@{ backup=$null; archiveValidation=$null; restore='NotStarted'; preflight=$null }
Confirm-RecoveryRejection { Assert-RecoveryStage 'RecoveryRestore' $state $true } 'OPS03_RECOVERY_RECONSTRUCTION_REQUIRED'
$state.backup = [pscustomobject]@{ sha256='synthetic-archive-a' }
$state.archiveValidation = [pscustomobject]@{ backupHash='synthetic-archive-b'; historicalApplicationSchema='synthetic'; historicalDefaults='[["S",[["cloud_admin","sample","SELECT",false]]],["r",[["cloud_admin","sample","SELECT",false]]]]' }
Confirm-RecoveryRejection { Assert-RecoveryStage 'RecoveryRestore' $state $true } 'OPS03_RECOVERY_PRIVATE_RESTORE_REQUIRED'
$state.archiveValidation.backupHash = $state.backup.sha256
Confirm-RecoveryRejection { Assert-RecoveryStage 'RecoveryTargetCheck' $state $false } 'OPS03_RECOVERY_CURRENT_TARGET_COMPUTE_CONFIRMATION_REQUIRED'
Confirm-RecoveryRejection { Assert-RecoveryStage 'RecoveryRestore' $state $true } 'OPS03_RECOVERY_TARGET_PREFLIGHT_REQUIRED'
Confirm-RecoveryRejection { Assert-RecoveryStage 'RecoveryVerify' $state $true } 'OPS03_RECOVERY_VERIFY_REQUIRES_RESTORE_ATTEMPT'
$state.preflight = [pscustomobject]@{ archiveSha256=$state.backup.sha256 }
Assert-RecoveryStage 'RecoveryRestore' $state $true
$state.restore = 'Started'
Confirm-RecoveryRejection { Assert-RecoveryStage 'RecoveryRestore' $state $true } 'OPS03_RECOVERY_RESTORE_ALREADY_ATTEMPTED_USE_VERIFY'
Assert-RecoveryStage 'RecoveryVerify' $state $true
Write-Output 'PASS interrupted restore allows read-only verification and blocks another restore'

$toc = "1; 826 10 DEFAULT ACL public DEFAULT PRIVILEGES FOR SEQUENCES cloud_admin`n2; 826 11 DEFAULT ACL public DEFAULT PRIVILEGES FOR TABLES cloud_admin`n3; 0 12 TABLE DATA public Cart neondb_owner`n4; 826 13 DEFAULT ACL public DEFAULT PRIVILEGES FOR TABLES neondb_owner"
$renderedToc = Select-HistoricalRestoreToc $toc
if ($renderedToc -match 'cloud_admin' -or $renderedToc -notmatch 'TABLE DATA public Cart' -or
    $renderedToc -notmatch 'DEFAULT PRIVILEGES FOR TABLES neondb_owner') { throw 'OPS03_TEST_TOC_CHANGED_WRONG_ENTRIES' }
Write-Output 'PASS only designated pre-existing platform ACLs omitted from replay'
Confirm-RecoveryRejection { Select-HistoricalRestoreToc '1; 826 10 DEFAULT ACL public DEFAULT PRIVILEGES FOR SEQUENCES cloud_admin' } 'OPS03_RECOVERY_PLATFORM_ACL_TOC_MISMATCH'
$platform = '[["S",[["cloud_admin","neon_superuser","SELECT",true]]],["r",[["cloud_admin","neon_superuser","REFERENCES",true],["cloud_admin","neon_superuser","TRIGGER",true],["cloud_admin","neon_superuser","SELECT",true]]]]'
if ((Get-ExpectedTargetPlatformDefaults $platform) -cne '[["S",[["cloud_admin","neon_superuser","SELECT",true]]],["r",[["cloud_admin","neon_superuser","SELECT",true]]]]') {
    throw 'OPS03_TEST_PLATFORM_PRIVILEGE_DELTA_SCOPE_WRONG'
}
Confirm-RecoveryRejection { Get-ExpectedTargetPlatformDefaults $platform.Replace('"neon_superuser","TRIGGER"','"app_3dkid","TRIGGER"') } 'OPS03_RECOVERY_PLATFORM_ACL_PROVISIONING_DELTA_UNRECOGNIZED'

$original = [pscustomobject]@{ Tables=@([pscustomobject]@{
    kind='table'; schema='public'; name='Historical'; sha256='a'; rows=1
}); Sequences=@() }
$next = [pscustomobject]@{ Tables=@($original.Tables); Sequences=@() }
foreach ($name in @('CustomerCart','CustomerCartImport','CustomerCartPurchase')) {
    $next.Tables += [pscustomobject]@{ kind='table'; schema='public'; name=$name; rows=0; sha256='empty' }
}
Assert-HistoricalSchemaChanges $original $next
Write-Output 'PASS old data unchanged and only the three reviewed empty tables added'
$next.Tables[3].rows = 1
Confirm-RecoveryRejection { Assert-HistoricalSchemaChanges $original $next } 'OPS03_RECOVERY_UNEXPECTED_DATA_OR_NEW_OBJECTS'
$fake = ConvertTo-SecureString 'synthetic' -AsPlainText -Force
try {
    $script:AllowRemote = $true
    $script:RecoveryOnly = $true
    Confirm-RecoveryRejection { New-Client psql @('-X') $script:Endpoints.Source $fake } 'OPS03_RECOVERY_SOURCE_CONNECTION_REFUSED'
} finally {
    $script:AllowRemote = $false
    $script:RecoveryOnly = $false
    $fake.Dispose()
}
