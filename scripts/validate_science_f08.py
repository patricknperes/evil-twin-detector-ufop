#!/usr/bin/env python3
"""Run accumulated F08 software checks; no live capture, login, or release activation.

Outputs private logs outside the repository, stops at first failure. Dependencies
must already be installed in the selected Python/Node environment.
"""
from __future__ import annotations
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]


def utc():
    return datetime.now(timezone.utc).isoformat()


def git(*args):
    return subprocess.check_output(['git', '--no-optional-locks', *args], cwd=ROOT, timeout=30)


def inventory():
    """Hash tracked and nonignored new source files, not private ignored data."""
    names = sorted(set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split(b'\0')) - {b''})
    digest = hashlib.sha256()
    for name in names:
        path = ROOT / name.decode('utf-8')
        if path.is_symlink() or not path.is_file() or not path.resolve().is_relative_to(ROOT):
            raise ValueError('Missing or unsafe source inventory entry')
        with path.open('rb') as stream:
            value = hashlib.file_digest(stream, 'sha256').hexdigest()
        digest.update(name + b'\0' + value.encode('ascii') + b'\n')
    return {'files': len(names), 'sha256': digest.hexdigest()}


def commands(output):
    py = sys.executable
    npm = shutil.which('npm.cmd' if os.name == 'nt' else 'npm')
    if not npm or not shutil.which('node'):
        raise ValueError('Node/npm not found; install project dependencies first')
    return [
        ('python_dependencies', [py, '-c', 'import pytest, fastapi, sqlalchemy, alembic, numpy, scipy, sklearn, joblib, jsonschema, reportlab; print("Python science imports OK")']),
        ('pip_check', [py, '-m', 'pip', 'check']),
        ('node_version', ['node', '--version']),
        ('npm_version', [npm, '--version']),
        ('structure', [py, 'scripts/check_structure.py']),
        ('contracts_schema', [py, 'scripts/export_contract_schemas.py', '--check']),
        ('api_schema', [py, 'scripts/export_api_schemas.py', '--check']),
        ('python_regression', [py, '-m', 'pytest', 'tests', '--basetemp', str(output/'pytest-tmp'), '--tb=short', '-rs', '-q', '--junitxml', str(output/'pytest.xml')]),
        ('loopback_smoke', [py, 'scripts/phase15_smoke_local.py']),
        ('contracts_types', [npm, 'run', 'typecheck:contracts']),
        ('desktop_types', [npm, 'run', 'typecheck:desktop']),
        ('desktop_tests', [npm, '--workspace', '@etd/desktop', 'run', 'test:ui']),
        ('desktop_build', [npm, 'run', 'build:desktop']),
        ('android_web_types', [npm, 'run', 'typecheck:android']),
        ('android_web_tests', [npm, '--workspace', '@etd/android', 'run', 'test:web']),
        ('android_web_build', [npm, 'run', 'build:android:web']),
        ('git_diff', ['git', 'diff', '--check', 'HEAD']),
    ]



def pytest_summary(path):
    """A successful exit with unexpected skipped cases is not a passing receipt."""
    cases = list(ET.parse(path).iter('testcase'))
    allowed_remote = {
        'test_user_has_no_admin_read_access', 'test_admin_requires_current_mfa_assurance',
        'test_untrusted_user_cannot_change_role', 'test_admin_me_is_subject_to_signed_access_token',
        'test_local_authorization_for_laboratory_requires_master_aal2',
    }
    skips, unexpected = [], []
    failed = 0
    for case in cases:
        module = case.get('classname', '').split('.')[-1]
        name = case.get('name', '')
        if case.find('failure') is not None or case.find('error') is not None:
            failed += 1
        if case.find('skipped') is not None:
            identifier = module + '::' + name
            skips.append(identifier)
            if not ((module == 'test_supabase_admin_phase09' and name in allowed_remote)
                    or (module == 'test_f04_laboratory' and name == 'test_symlink_refused')):
                unexpected.append(identifier)
    return {'collected':len(cases), 'passed':len(cases)-len(skips)-failed,
            'failed':failed, 'skipped':skips, 'unexpected_skipped':unexpected}

def run(output):
    output = output.resolve()
    if output.is_relative_to(ROOT):
        raise ValueError('Evidence directory must be outside repository')
    output.mkdir(parents=True, exist_ok=False)
    report = {'schema':'etd-f08-r06-software-validation-v1', 'started_at_utc':utc(),
              'status':'INCOMPLETE', 'steps':[], 'campaign_authorized':False, 'training_approved':False,
              'hardware_verified':False, 'skipped_tests_require_review':True}
    result_path = output/'summary.json'
    env = os.environ.copy()
    # Remove remote integration identities and local runtime/pseudonym secrets.
    for name in list(env):
        if name.startswith('ETD_TEST_') or name in {'ETD_DATASET_PSEUDONYM_KEY', 'ETD_IMPORT_GATE_KEY',
                'ETD_RUNTIME_TOKEN', 'ETD_DATA_DIR', 'ETD_PROFILE_ID', 'ETD_LAB_SOURCE_ENABLED'}:
            env.pop(name)
    env['PYTHONUTF8'] = '1'
    env['CI'] = 'true'
    try:
        report['git_head'] = git('rev-parse','HEAD').decode('ascii').strip()
        report['source_inventory_before'] = inventory()
        for name, argv in commands(output):
            print('\n=== '+name+' ===', flush=True)
            log = output/(name+'.log')
            step = {'name':name, 'started_at_utc':utc(), 'log':log.name}
            report['steps'].append(step)
            with log.open('x',encoding='utf-8',newline='\n') as stream:
                with subprocess.Popen(argv, cwd=ROOT, env=env, stdout=subprocess.PIPE,
                        stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace') as proc:
                    for line in proc.stdout:
                        stream.write(line)
                        print(line, end='', flush=True)
                    step['exit_code'] = proc.wait()
            step['finished_at_utc'] = utc()
            if step['exit_code']:
                report['status'] = 'BLOCKED_FAILED_STEP'
                return 1
            if name == 'python_regression':
                summary = pytest_summary(output/'pytest.xml')
                report['pytest'] = summary
                if summary['unexpected_skipped'] or summary['failed'] or not summary['passed']:
                    report['status'] = 'BLOCKED_PYTEST_REVIEW'
                    return 1
        report['source_inventory_after'] = inventory()
        if (report['source_inventory_after'] != report['source_inventory_before']
                or git('rev-parse','HEAD').decode('ascii').strip() != report['git_head']):
            report['status'] = 'BLOCKED_SOURCE_CHANGED'
            return 1
        report['status'] = 'SOFTWARE_CHECKS_PASSED_MANUAL_REVIEW_REQUIRED'
        return 0
    finally:
        report['finished_at_utc'] = utc()
        result_path.write_text(json.dumps(report,indent=2,ensure_ascii=True)+'\n',encoding='utf-8')
        print('\n'+report['status']+'; review private summary.json and logs.',flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output-dir',type=Path,required=True,help='New private directory outside project')
    args=parser.parse_args()
    try:
        return run(args.output_dir)
    except (OSError, ValueError, subprocess.SubprocessError, ET.ParseError):
        print('VALIDATION_BLOCKED: environment, source inventory or execution error; inspect private logs.',file=sys.stderr)
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
