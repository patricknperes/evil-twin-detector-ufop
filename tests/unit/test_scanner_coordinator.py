"""Scanner service tests with an explicit fake collector, never production data."""

from threading import Event
from time import sleep

import pytest

from evil_twin_contracts.models import Platform
from etd_local_api.collectors.base import (
    CollectedScan, CollectorCapabilities, CollectorHealth, CollectorPermissions,
    RawAccessPoint, ScanCancelled, WifiCollector, WifiInterface,
)
from etd_local_api.db import Storage, initialize_data_directory
from etd_local_api.repositories import ObservationRepository, ScanRepository
from etd_local_api.scanner import PeriodicSettings, ScannerCoordinator


class FakeCollector(WifiCollector):
    platform = Platform.LINUX

    def __init__(self, wait: bool = False):
        self.wait = wait
        self.started = Event()
        self.release = Event()

    def capabilities(self):
        return CollectorCapabilities(self.platform, True, True, False, True, False)

    def list_interfaces(self):
        return [WifiInterface("wlan-test", "Test fixture device", "connected", True)]

    def permissions(self):
        return CollectorPermissions(True, "ALLOWED")

    def health(self):
        return CollectorHealth("READY")

    def scan(self, interface_id: str, cancel: Event, timeout_seconds: float = 15.0):
        self.started.set()
        while self.wait and not self.release.is_set():
            if cancel.wait(0.01):
                raise ScanCancelled()
        return CollectedScan(interface_id, [RawAccessPoint(
            ssid="Fixture", bssid="00:11:22:33:44:55", signal_dbm=-55,
            frequency_mhz=2412, channel=1, security_protocol="WPA2",
            authentication_type="PSK", cipher="CCMP", is_connected=False,
        )], None)


def wait_idle(service: ScannerCoordinator):
    for _ in range(200):
        if service.state().active_scan_id is None:
            return
        sleep(.01)
    raise AssertionError("Mock scan did not finish")


def test_scan_persisted_and_no_parallel_start(tmp_path):
    storage = Storage(initialize_data_directory(tmp_path))
    collector = FakeCollector(wait=True)
    service = ScannerCoordinator(collector, storage)
    try:
        created = service.start("wlan-test")
        assert collector.started.wait(2)
        with pytest.raises(Exception) as exc:
            service.start("wlan-test")
        assert exc.value.code == "SCAN_ALREADY_RUNNING"
        collector.release.set()
        wait_idle(service)
        with storage.session() as session:
            assert ScanRepository(session).get(created.scan_id).status.value == "COMPLETED"
            items, total = ObservationRepository(session).page(scan_id=created.scan_id)
            assert total == 1 and items[0].ssid == "Fixture"
    finally:
        service.close()
        storage.close()


def test_scan_cancel_and_periodic_configuration(tmp_path):
    storage = Storage(initialize_data_directory(tmp_path))
    collector = FakeCollector(wait=True)
    service = ScannerCoordinator(collector, storage)
    try:
        record = service.start("wlan-test")
        assert collector.started.wait(2)
        assert service.cancel(record.scan_id)
        wait_idle(service)
        with storage.session() as session:
            assert ScanRepository(session).get(record.scan_id).status.value == "CANCELLED"
            assert ObservationRepository(session).count() == 0
        result = service.update_periodic(PeriodicSettings(enabled=False, interval_seconds=300))
        assert result.interval_seconds == 300
    finally:
        service.close()
        storage.close()


def test_scientific_session_counts_native_pipeline_fixture(tmp_path):
    from etd_local_api.scientific_collection import measure, now
    from etd_local_api.models import ScientificSession, ScientificAccessPoint, ScientificEnvironment
    from uuid import uuid4
    storage = Storage(initialize_data_directory(tmp_path))
    service = ScannerCoordinator(FakeCollector(), storage)
    env_id, ap_id, session_id = (str(uuid4()) for _ in range(3))
    try:
        with storage.session() as db:
            db.add(ScientificEnvironment(environment_id=env_id, code='FIXTURE', description='Synthetic test', created_at_utc=now())); db.flush()
            db.add(ScientificAccessPoint(ap_id=ap_id, environment_id=env_id, label='Fixture', ssid='Fixture', bssid='00:11:22:33:44:55', authorization_note='Fixture', created_at_utc=now())); db.flush()
            db.add(ScientificSession(session_id=session_id, ap_id=ap_id, label='A', condition='Fixture', platform='LINUX', interface_id='wlan-test', target_scans=10, planned_interval_seconds=120, started_at_utc=now(), status='ACTIVE')); db.commit()
        service.start('wlan-test', source='PERIODIC')
        wait_idle(service)
        service.start('wlan-test', source='MANUAL')
        wait_idle(service)
        with storage.session() as db:
            progress = measure(db, db.get(ScientificSession, session_id), db.get(ScientificAccessPoint, ap_id), now())['progress']
            assert progress['total_scans'] == 1
            assert progress['matched_scans'] == 1
            assert progress['quality_flagged_observations'] == 1
    finally:
        service.close()
        storage.close()

def test_scan_preserves_source_provenance(
    tmp_path, monkeypatch
):
    expected = {
        'schema_version': 1,
        'git_commit': 'a' * 40,
        'working_tree_state': 'CLEAN',
        'captured_at_utc': '2026-01-01T00:00:00+00:00',
        'capture_scope': 'SCANNER_INITIALIZATION',
    }

    monkeypatch.setattr(
        'etd_local_api.scanner.capture_source_provenance',
        lambda: expected.copy(),
    )

    storage = Storage(
        initialize_data_directory(tmp_path)
    )

    service = ScannerCoordinator(
        FakeCollector(), storage
    )

    try:
        scan = service.start('wlan-test')

        wait_idle(service)

        with storage.session() as session:
            items, total = ObservationRepository(
                session
            ).page(scan_id=scan.scan_id)

            assert total == 1

            assert (
                items[0].raw_metadata[
                    'etd_source_provenance'
                ] == expected
            )

            assert items[0].raw_metadata[
                'etd_acquisition_config'
            ] == {
                'source': 'MANUAL',
                'requested_at_utc': (
                    scan.requested_at_utc.isoformat()
                ),
                'periodic_enabled': False,
                'configured_interval_seconds': 180,
                'configured_interface_matches': False,
                'collector_timeout_seconds': 15,
            }

    finally:
        service.close()
        storage.close()


def test_source_provenance_without_repository(tmp_path):
    from etd_local_api.source_provenance import (
        capture_source_provenance,
    )

    result = capture_source_provenance(tmp_path)

    assert result['git_commit'] is None
    assert result['working_tree_state'] == 'UNKNOWN'

def test_source_provenance_git_states(tmp_path):
    import subprocess

    from etd_local_api.source_provenance import (
        capture_source_provenance,
    )

    def git(*args):
        return subprocess.run(
            ['git', *args],
            cwd=tmp_path,
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()

    git('init', '-q')

    tracked = tmp_path / 'fixture.py'
    tracked.write_text('VALUE = 1\n', encoding='utf-8')

    git('add', 'fixture.py')

    git(
        '-c', 'user.name=ETD Test Fixture',
        '-c', 'user.email=fixture@example.invalid',
        '-c', 'commit.gpgsign=false',
        'commit', '-q', '-m', 'Synthetic test baseline',
    )

    commit = git('rev-parse', 'HEAD')

    # Clean repository.
    clean = capture_source_provenance(tmp_path)

    assert clean['git_commit'] == commit
    assert clean['working_tree_state'] == 'CLEAN'

    # Modified tracked file.
    tracked.write_text('VALUE = 2\n', encoding='utf-8')

    dirty = capture_source_provenance(tmp_path)

    assert dirty['git_commit'] == commit
    assert dirty['working_tree_state'] == 'DIRTY'

    # Restore original tracked file.
    git('restore', 'fixture.py')

    restored = capture_source_provenance(tmp_path)

    assert restored['working_tree_state'] == 'CLEAN'

    # Untracked source file.
    untracked = tmp_path / 'new_fixture.py'
    untracked.write_text('VALUE = 3\n', encoding='utf-8')

    dirty_untracked = capture_source_provenance(tmp_path)

    assert dirty_untracked['git_commit'] == commit
    assert dirty_untracked['working_tree_state'] == 'DIRTY'

    untracked.unlink()

    final = capture_source_provenance(tmp_path)

    assert final['working_tree_state'] == 'CLEAN'
