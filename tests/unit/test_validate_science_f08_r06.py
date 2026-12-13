"""No real remote calls or installed app changes in runner tests."""
import json
import subprocess
import sys

import pytest

from scripts import validate_science_f08 as validation


@pytest.fixture
def repository(tmp_path, monkeypatch):
    root = tmp_path/'repo'; root.mkdir()
    subprocess.run(['git','init','-q',str(root)], check=True)
    (root/'source.txt').write_text('synthetic fixture',encoding='utf-8')
    subprocess.run(['git','add','source.txt'],cwd=root,check=True)
    subprocess.run(['git','-c','user.name=Fixture','-c','user.email=fixture@example.invalid',
                    'commit','-qm','fixture'],cwd=root,check=True)
    monkeypatch.setattr(validation,'ROOT',root)
    return root


def test_runner_receipt_does_not_approve_and_excludes_secrets(repository, tmp_path, monkeypatch):
    monkeypatch.setenv('ETD_TEST_MASTER_AAL2_JWT','fixture-secret')
    monkeypatch.setenv('ETD_DATASET_PSEUDONYM_KEY','fixture-secret')
    monkeypatch.setattr(validation,'commands',lambda output:[('fixture',[sys.executable,'-c',
        'import os; assert "ETD_TEST_MASTER_AAL2_JWT" not in os.environ; assert "ETD_DATASET_PSEUDONYM_KEY" not in os.environ; print("ok")'])])
    output=tmp_path/'receipt'
    assert validation.run(output)==0
    receipt=json.loads((output/'summary.json').read_text())
    assert receipt['status']=='SOFTWARE_CHECKS_PASSED_MANUAL_REVIEW_REQUIRED'
    assert receipt['source_inventory_before']==receipt['source_inventory_after']
    assert not receipt['hardware_verified'] and not receipt['training_approved'] and not receipt['campaign_authorized']
    assert receipt['skipped_tests_require_review']
    assert (output/'fixture.log').read_text().strip()=='ok'
    with pytest.raises(FileExistsError): validation.run(output)


def test_failed_step_stops_runner(repository,tmp_path,monkeypatch):
    monkeypatch.setattr(validation,'commands',lambda output:[('failure',[sys.executable,'-c','raise SystemExit(3)']),
        ('never',[sys.executable,'-c','raise AssertionError()'])])
    output=tmp_path/'receipt'; assert validation.run(output)==1
    receipt=json.loads((output/'summary.json').read_text())
    assert receipt['status']=='BLOCKED_FAILED_STEP'
    assert receipt['steps'][0]['exit_code']==3 and len(receipt['steps'])==1
    assert not (output/'never.log').exists()


def test_source_mutation_blocks_receipt(repository,tmp_path,monkeypatch):
    monkeypatch.setattr(validation,'commands',lambda output:[('mutate',[sys.executable,'-c',
        'from pathlib import Path; Path("source.txt").write_text("changed")'])])
    output=tmp_path/'receipt'; assert validation.run(output)==1
    receipt=json.loads((output/'summary.json').read_text())
    assert receipt['status']=='BLOCKED_SOURCE_CHANGED'
    assert receipt['source_inventory_before']!=receipt['source_inventory_after']


def test_receipt_must_be_outside_repository(repository):
    with pytest.raises(ValueError, match='outside'):
        validation.run(repository/'private')


def test_pytest_skips_are_explicitly_accounted(tmp_path):
    path=tmp_path/'pytest.xml'
    path.write_text('''<testsuites><testsuite>
    <testcase classname="tests.integration.test_supabase_admin_phase09" name="test_user_has_no_admin_read_access"><skipped/></testcase>
    <testcase classname="tests.security.test_f04_laboratory" name="test_symlink_refused"><skipped/></testcase>
    <testcase classname="tests.scientific.test_example" name="test_required_science"><skipped/></testcase>
    <testcase classname="tests.scientific.test_example" name="test_passed"/>
    </testsuite></testsuites>''',encoding='utf-8')
    result=validation.pytest_summary(path)
    assert result['collected']==4 and result['passed']==1 and result['failed']==0
    assert len(result['skipped'])==3
    assert result['unexpected_skipped']==['test_example::test_required_science']
