"""Regression: a preexisting database must upgrade and preserve a backup."""

from alembic import command

from etd_local_api.db import Storage, _migration_config, current_revision, initialize_data_directory


def test_migrates_existing_initial_database_and_creates_backup(tmp_path):
    path = initialize_data_directory(tmp_path / "account")
    command.upgrade(_migration_config(path), "0001_initial")
    assert current_revision(path) == "0001_initial"
    storage = Storage(path)
    try:
        assert storage.revision == "0008_experimental_results"
        assert current_revision(path) == "0008_experimental_results"
        backups = list((path.parent / "backups").glob("before-migration-*.sqlite3"))
        assert len(backups) == 1
        assert current_revision(backups[0]) == "0001_initial"
    finally:
        storage.close()


def test_v15_observations_preserved_in_v16(tmp_path):
    import sqlite3
    from uuid import uuid4
    path = initialize_data_directory(tmp_path / 'existing-v15')
    command.upgrade(_migration_config(path), '0005_observability')
    scan_id = str(uuid4())
    with sqlite3.connect(path) as conn:
        conn.execute("INSERT INTO local_scan(scan_id,platform,interface_id,requested_at_utc,finished_at_utc,status,source) VALUES (?,?,?,?,?,?,?)",
                     (scan_id,'WINDOWS','fixture','2026-11-23T21:00:00Z','2026-11-23T21:00:01Z','COMPLETED','PERIODIC'))
        conn.execute("INSERT INTO wifi_observation(observation_id,scan_id,captured_at_utc,platform,collector_version,interface_id,ssid,bssid,signal_dbm,channel,frequency_mhz,security_protocol,raw_metadata,availability_flags,quality_flags) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                     (str(uuid4()),scan_id,'2026-11-23T21:00:01Z','WINDOWS','fixture','fixture','Fixture','02:00:00:00:01:01',-50,161,5805,'WPA2/WPA3','{}','{}','[]'))
    storage = Storage(path)
    try:
        assert storage.revision == '0008_experimental_results'
        with sqlite3.connect(path) as conn:
            assert conn.execute('SELECT scan_id FROM local_scan').fetchone() == (scan_id,)
            assert conn.execute('SELECT signal_dbm,channel FROM wifi_observation').fetchone() == (-50.0,161)
            assert conn.execute('SELECT count(*) FROM scientific_environment').fetchone() == (0,)
            assert conn.execute('PRAGMA integrity_check').fetchone() == ('ok',)
        backups = list((path.parent/'backups').glob('before-migration-*.sqlite3'))
        assert len(backups) == 1 and current_revision(backups[0]) == '0005_observability'
    finally:
        storage.close()


def test_v22_sessions_keep_unclassified_purpose_and_snapshot(tmp_path):
    import sqlite3
    import json
    path = initialize_data_directory(tmp_path/'existing-r02')
    command.upgrade(_migration_config(path), '0006_scientific_collection')
    snapshot = json.dumps({'progress':{'matched_scans':1}, 'source_fingerprint':'fixture'})
    stamp = '2026-11-23T21:00:00Z'
    with sqlite3.connect(path) as conn:
        conn.execute('INSERT INTO scientific_environment VALUES (?,?,?,?)', ('env','FIXTURE','fixture',stamp))
        conn.execute('INSERT INTO scientific_access_point VALUES (?,?,?,?,?,?,?)', ('ap','env','AP','SSID','02:00:00:00:00:01','fixture',stamp))
        conn.execute('INSERT INTO scientific_session VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', ('session','ap','A','fixture','WINDOWS','fixture',10,120,stamp,stamp,'FINISHED',snapshot))
    storage = Storage(path)
    try:
        assert storage.revision == '0008_experimental_results'
        with sqlite3.connect(path) as conn:
            assert conn.execute('SELECT purpose,snapshot,status FROM scientific_session').fetchone() == ('LEGACY_UNCLASSIFIED',snapshot,'FINISHED')
            assert conn.execute('PRAGMA integrity_check').fetchone() == ('ok',)
            assert conn.execute('PRAGMA foreign_key_check').fetchall() == []
            import pytest
            with pytest.raises(sqlite3.IntegrityError):
                conn.execute("UPDATE scientific_session SET purpose='INVALID'")
        backup = next((path.parent/'backups').glob('before-migration-*.sqlite3'))
        assert current_revision(backup) == '0006_scientific_collection'
    finally:
        storage.close()
