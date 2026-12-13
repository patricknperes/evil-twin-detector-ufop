#!/usr/bin/env python3
"""Operator-side build orchestration. No application or suite is executed by packaging.

Requires resolved npm lockfile + npm ci + platform SDK/dependencies and, for
production releases, externally provisioned signing material. Never copies model
artifacts without explicit verified parity evidence.
"""
from __future__ import annotations
import argparse
import base64
import re
from urllib.parse import urlsplit
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STAGE = ROOT / 'release-staging'
OUTPUT = ROOT / 'release-out'
ANDROID = ROOT / 'apps/android/android'
MOBILE_FILES = ('mobile-release.json', 'model.onnx', 'desktop-parity.json')


def call(cmd: list[str], cwd: Path = ROOT) -> None:
    if os.name == 'nt' and cmd[0] == 'npm':
        npm_path = shutil.which('npm.cmd')

        if npm_path is None:
            raise SystemExit('Missing executable: npm.cmd')

        cmd = [npm_path, *cmd[1:]]

    subprocess.run(cmd, cwd=cwd, check=True)


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def check_npm_dependencies() -> None:
    lock = json.loads((ROOT / 'package-lock.json').read_text())
    packages = lock.get('packages', {})
    if 'node_modules/electron' not in packages or 'node_modules/electron-builder' not in packages or 'node_modules/esbuild' not in packages:
        raise SystemExit('BLOCKED: incomplete npm lockfile. On a trusted network, resolve dependencies, review versions and commit package-lock.json; then run npm ci. No release can proceed yet.')
    if not (ROOT / 'node_modules/.bin').is_dir():
        raise SystemExit('BLOCKED: node_modules not installed; run npm ci using the resolved lockfile')


def platform_prerequisites(target: str) -> None:
    host = sys.platform
    if target == 'windows' and host != 'win32':
        raise SystemExit('Windows NSIS + PyInstaller backend must be built on a Windows x64 workstation')
    if target == 'linux' and not host.startswith('linux'):
        raise SystemExit('Linux backend and desktop packages must be built on Linux x64')
    if target in ('windows','linux') and platform.machine().lower() not in ('x86_64','amd64'):
        raise SystemExit('The present desktop release configuration supports x64 only')
    for tool in ('node','npm'):
        if not shutil.which(tool): raise SystemExit('Missing executable: '+tool)
    if target == 'android':
        if not os.environ.get('ANDROID_HOME') and not os.environ.get('ANDROID_SDK_ROOT'):
            raise SystemExit('Android SDK not configured (ANDROID_HOME/ANDROID_SDK_ROOT)')
        if not shutil.which('java'):
            raise SystemExit('JDK 17 required for Android build')


def builder_binary() -> Path:
    bin_name = 'electron-builder.cmd' if os.name == 'nt' else 'electron-builder'
    candidate = ROOT / 'node_modules' / '.bin' / bin_name
    if not candidate.is_file():
        raise SystemExit('Missing local electron-builder. Run npm ci before building.')
    return candidate


def read_public_config(source: Path) -> dict:
    """Accept only a versioned public URL/key pair outside the source tree."""
    try:
        if source.is_symlink(): raise ValueError()
        source = source.expanduser().resolve(strict=True)
        if ROOT == source or ROOT in source.parents or not source.is_file() or source.stat().st_size > 8192:
            raise ValueError()
        raw = json.loads(source.read_text(encoding='utf-8-sig'))
        if not isinstance(raw, dict) or set(raw) != {'version','supabase_url','supabase_publishable_key'} or type(raw['version']) is not int or raw['version'] != 1:
            raise ValueError()
        url, key = raw['supabase_url'], raw['supabase_publishable_key']
        if not isinstance(url, str) or not isinstance(key, str) or len(url) > 2048 or len(key) > 4096:
            raise ValueError()
        url, key = url.strip(), key.strip()
        if re.search(r'[\s\x00-\x1f\x7f\\]', url) or '?' in url or '#' in url:
            raise ValueError()
        parsed = urlsplit(url)
        if parsed.scheme != 'https' or not parsed.hostname or parsed.username is not None or parsed.password is not None or parsed.path not in ('','/'):
            raise ValueError()
        _ = parsed.port
        if re.search(r'service_role|sb_secret_', key, re.I): raise ValueError()
        if not re.fullmatch(r'sb_publishable_[A-Za-z0-9_-]{10,}', key):
            parts = key.split('.')
            if len(parts) != 3 or any(not re.fullmatch(r'[A-Za-z0-9_-]+', p) for p in parts): raise ValueError()
            claims = json.loads(base64.urlsafe_b64decode(parts[1] + '=' * (-len(parts[1]) % 4)))
            if not isinstance(claims, dict) or claims.get('role') != 'anon': raise ValueError()
        return {'version':1,'supabase_url':url.rstrip('/'),'supabase_publishable_key':key}
    except (OSError, ValueError, TypeError, KeyError, UnicodeError):
        raise SystemExit('BLOCKED: invalid public Supabase configuration; only HTTPS and publishable/anon keys are accepted, from a file outside the repository.') from None


def stage_public_config(staged: Path, config: dict | None) -> None:
    target = staged / 'public-config.v1.json'
    if config is None:
        if target.exists(): raise SystemExit('Unexpected staged public configuration')
        return
    target.write_text(json.dumps(config, indent=2) + '\n', encoding='utf-8')


def verify_public_bundle_absent() -> None:
    source = ROOT / 'apps/desktop/renderer/src/shared/utils/r19Data.ts'
    expected = '// The academic research bundle is intentionally not distributed in this edition.\nexport const r19Bundle: unknown = null;'
    if source.read_text(encoding='utf-8').strip() != expected:
        raise SystemExit('BLOCKED: private or unexpected R19 bundle in public build.')


def desktop(target: str, desktop_release: Path | None = None, expected_digest: str | None = None, academic_candidate: Path | None = None, public_config: Path | None = None) -> Path:
    config = read_public_config(public_config) if public_config is not None else None
    if not academic_candidate and not desktop_release:
        verify_public_bundle_absent()
    if config is None:
        print('No bundled identity configuration supplied; a local config or environment pair will be required.')
    if academic_candidate and (target != 'windows' or desktop_release or expected_digest):
        raise SystemExit('Academic candidate is an exclusive Windows evaluation build')
    if target == 'windows' and not (os.environ.get('CSC_LINK') and os.environ.get('CSC_KEY_PASSWORD')) and os.environ.get('ETD_ALLOW_UNSIGNED_WINDOWS') != '1':
        raise SystemExit('Windows signing certificate not configured. Set operator-only CSC_LINK/CSC_KEY_PASSWORD or ETD_ALLOW_UNSIGNED_WINDOWS=1 for nonproduction evaluation. No key is saved to project.')
    if not shutil.which('pyinstaller') and not (sys.executable):
        raise SystemExit('PyInstaller is required')
    backend_args = [sys.executable, str(ROOT / 'scripts/package_backend.py'), '--clean']
    if desktop_release:
        backend_args += ['--desktop-release', str(desktop_release), '--expected-manifest-sha256', str(expected_digest)]
    if academic_candidate:
        backend_args += ['--academic-candidate', str(academic_candidate.absolute())]
    call(backend_args)
    if academic_candidate:
        import math
        exe = STAGE / 'backend-out' / 'etd-local-api' / 'etd-local-api.exe'
        env = {k:v for k,v in os.environ.items() if not k.startswith('ETD_') and k not in {'PYTHONPATH','PYTHONHOME'}}
        env['ETD_APP_ENV'] = 'academic'
        raw = subprocess.run([str(exe), '--academic-self-test'], cwd=exe.parent, env=env,
                             capture_output=True, text=True, check=False, timeout=90)
        if raw.returncode != 0:
            print('=== ACADEMIC SELF TEST STDOUT ===', file=sys.stderr)
            print(raw.stdout, file=sys.stderr)
            print('=== ACADEMIC SELF TEST STDERR ===', file=sys.stderr)
            print(raw.stderr, file=sys.stderr)
            raise SystemExit(raw.returncode)
        actual = json.loads(raw.stdout.strip())
        proof_path = STAGE / 'academic-candidate-proof.json'
        proof = json.loads(proof_path.read_text(encoding='utf-8'))
        if (set(actual) != set(proof) or any(actual[k] != proof[k] for k in proof if k != 'synthetic_fixture_score')
                or not math.isclose(actual['synthetic_fixture_score'],proof['synthetic_fixture_score'],rel_tol=1e-8,abs_tol=1e-8)):
            raise SystemExit('Frozen academic numerical check failed; installer blocked')
        proof['frozen_synthetic_fixture_score'] = actual['synthetic_fixture_score']
        proof['frozen_numeric_fixture_matched'] = True
        proof_path.write_text(json.dumps(proof,indent=2),encoding='utf-8')
        call([sys.executable,str(ROOT/'scripts/phase15_smoke_local.py'),'--backend',str(exe),'--academic'])
    call(['npm', '--workspace', '@etd/desktop', 'run', 'build:release-assets'])
    staged = STAGE / 'desktop-app'
    shutil.rmtree(staged, ignore_errors=True)
    (staged / 'resources-runtime').mkdir(parents=True)
    for sub in ('dist-electron', 'dist-renderer'):
        origin = ROOT / 'apps/desktop' / sub
        if not origin.is_dir() or not any(origin.iterdir()):
            raise SystemExit('Expected desktop build output missing: '+sub)
        shutil.copytree(origin, staged / sub)
    backend = STAGE / 'backend-out' / 'etd-local-api'
    if not backend.is_dir(): raise SystemExit('Missing PyInstaller onedir runtime')
    shutil.copytree(backend, staged / 'resources-runtime' / 'backend' / 'etd-local-api')
    desktop_metadata = json.loads((ROOT / 'apps/desktop/package.json').read_text(encoding='utf-8'))
    staged_package = {'name':'evil-twin-detector-desktop', 'version':desktop_metadata['version'], 'private':True,
                      'main':'dist-electron/main.js', 'description':desktop_metadata['description'],
                      'author':desktop_metadata['author']}
    (staged / 'package.json').write_text(json.dumps(staged_package,indent=2)+'\n')
    stage_public_config(staged, config)
    if academic_candidate:
        proof = STAGE / 'academic-candidate-proof.json'
        shutil.copy2(proof, staged / 'academic-evaluation.json')
    destination = OUTPUT / ('windows-academic' if academic_candidate else target)
    if academic_candidate and destination.exists():
        from datetime import datetime
        if destination.is_symlink():
            raise SystemExit('Unsafe academic output directory')
        previous = destination.with_name(destination.name+'-previous-'+datetime.now().strftime('%Y%m%d_%H%M%S_%f'))
        destination.rename(previous)
    else:
        shutil.rmtree(destination, ignore_errors=True)
    destination.mkdir(parents=True,exist_ok=True)
    builder = builder_binary()
    builder_args = [str(builder), '--projectDir', str(staged),
                    '--config', str(ROOT / 'release/electron-builder.yml'),
                    '--config.directories.output', str(destination)]
    if academic_candidate:
        builder_args.extend(['--config.artifactName=ETD-R20-Academico-${version}-${arch}.${ext}'])
    builder_args.extend(['--win','nsis','--x64'] if target=='windows' else ['--linux','AppImage','deb','--x64'])
    call(builder_args)
    if config is not None:
        unpacked = 'win-unpacked' if target == 'windows' else 'linux-unpacked'
        # Check the actual ASAR, not just the staging directory. Never print the key.
        call(['node', '-e',
              "const fs=require('node:fs');const asar=require('@electron/asar');"
              "const actual=asar.extractFile(process.argv[1],'public-config.v1.json');"
              "if(!Buffer.from(actual).equals(fs.readFileSync(process.argv[2])))process.exit(2);"
              "console.log('ETD_CONFIG_EMBUTIDA_VERIFICADA');",
              str(destination / unpacked / 'resources' / 'app.asar'),
              str(staged / 'public-config.v1.json')])
    return destination


def verify_mobile_release(model_dir: Path) -> None:
    if not model_dir.is_dir() or model_dir.is_symlink():
        raise SystemExit('Mobile release must be an existing private directory')
    for name in MOBILE_FILES:
        f = model_dir / name
        if f.is_symlink() or not f.is_file(): raise SystemExit('Incomplete/untrusted mobile model package')
    manifest = json.loads((model_dir/'mobile-release.json').read_text())
    proof = json.loads((model_dir/'desktop-parity.json').read_text())
    if manifest.get('parity_status')!='DESKTOP_ONNX_REFERENCE_MATCHED' or proof.get('scope')!='FROZEN_DESKTOP_TO_ONNX_NUMERICAL_PARITY_NOT_ATTACK_DETECTION':
        raise SystemExit('Mobile parity evidence missing or incompatible')
    if manifest.get('model_sha256')!=sha256(model_dir/'model.onnx') or manifest.get('parity_sha256')!=sha256(model_dir/'desktop-parity.json'):
        raise SystemExit('Mobile release artifact hashes mismatch')
    if proof.get('source_model_manifest_sha256') != manifest.get('source_model_manifest_sha256') or proof.get('model_version') != manifest.get('model_version'):
        raise SystemExit('Mobile parity proof and manifest disagree')
    if len(proof.get('vectors', [])) < 5: raise SystemExit('Missing frozen numerical parity vectors')


def gradle_command() -> list[str]:
    wrapper = ANDROID / ('gradlew.bat' if os.name=='nt' else 'gradlew')
    if wrapper.is_file() and (ANDROID / 'gradle/wrapper/gradle-wrapper.jar').is_file():
        return [str(wrapper)]
    gradle = shutil.which('gradle')
    if gradle: return [gradle]
    raise SystemExit('Gradle 8.9 not installed and the Gradle wrapper JAR is not provided. Install Gradle 8.9 or generate the wrapper on a trusted machine.')


def android(variant: str, model_dir: Path | None) -> Path:
    if variant == 'signed':
        names = ('ETD_ANDROID_STORE_FILE','ETD_ANDROID_STORE_PASSWORD','ETD_ANDROID_KEY_ALIAS','ETD_ANDROID_KEY_PASSWORD')
        if not all(os.environ.get(name) for name in names):
            raise SystemExit('Signed release needs external signing env: '+', '.join(names))
        keystore = Path(os.environ['ETD_ANDROID_STORE_FILE']).expanduser().resolve()
        if not keystore.is_file() or ROOT in keystore.parents:
            raise SystemExit('Signing keystore must exist outside the source repository')
    else:
        if any(os.environ.get(name) for name in ('ETD_ANDROID_STORE_FILE','ETD_ANDROID_STORE_PASSWORD')):
            raise SystemExit('Debug build must not receive release-signing material')
    assets = ANDROID / 'app/src/main/assets/model_release'
    if assets.exists():
        raise SystemExit('Pre-existing model assets are present; refusing to overwrite or silently bundle them')
    try:
        if model_dir is not None:
            verify_mobile_release(model_dir)
            shutil.copytree(model_dir,assets)
        call(['npm','run','sync:android','--workspace','@etd/android'])
        task = 'assembleRelease' if variant=='signed' else 'assembleDebug'
        call([*gradle_command(),task,'--no-daemon'],cwd=ANDROID)
        name = 'app-release.apk' if variant=='signed' else 'app-debug.apk'
        output_apk = ANDROID / 'app/build/outputs/apk' / ('release' if variant=='signed' else 'debug') / name
        if not output_apk.is_file() or output_apk.stat().st_size == 0:
            raise SystemExit('Gradle did not generate a real APK')
        destination = OUTPUT / 'android'
        shutil.rmtree(destination, ignore_errors=True)
        destination.mkdir(parents=True,exist_ok=True)
        shutil.copy2(output_apk, destination / f'evil-twin-detector-0.1.0-{variant}.apk')
        return destination
    finally:
        if model_dir is not None and assets.exists(): shutil.rmtree(assets)


def main() -> int:
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--target', choices=('windows','linux','android'),required=True)
    p.add_argument('--variant',choices=('debug','signed'),default='debug')
    p.add_argument('--mobile-release',type=Path,default=None,
                   help='Optional privately approved mobile ONNX+parity directory; otherwise inference remains blocked')
    p.add_argument('--desktop-release', type=Path, help='Privately reviewed desktop release')
    p.add_argument('--expected-manifest-sha256', help='Independently verified release manifest digest')
    p.add_argument('--academic-candidate', type=Path, help='Private Windows academic evaluation build with pinned R10 model')
    p.add_argument('--public-config', type=Path, help='Optional external public Supabase config for desktop first launch')
    args=p.parse_args()
    if args.public_config and args.target == 'android':
        p.error('--public-config is desktop-only')
    if args.academic_candidate and (args.target != 'windows' or args.desktop_release or args.expected_manifest_sha256 or args.mobile_release):
        p.error('Academic candidate is an exclusive Windows evaluation build')
    if bool(args.desktop_release) != bool(args.expected_manifest_sha256) or (args.target == 'android' and args.desktop_release):
        p.error('Desktop release and manifest digest must be supplied together for desktop targets')
    platform_prerequisites(args.target)
    check_npm_dependencies()
    if args.target != 'android' and args.mobile_release is not None:
        p.error('--mobile-release is Android-only')
    destination = android(args.variant,args.mobile_release.resolve() if args.mobile_release else None) if args.target=='android' else desktop(args.target,args.desktop_release,args.expected_manifest_sha256,args.academic_candidate,args.public_config)
    call([sys.executable,str(ROOT/'scripts/release_inventory.py'),
          '--directory',str(destination),'--target',args.target,
          '--output',str(destination/'release-manifest.json')])
    if args.academic_candidate:
        shutil.copy2(STAGE / 'academic-candidate-proof.json', destination / 'academic-candidate-proof.json')
    print('Built files and SHA-256 inventory written to: '+str(destination))
    if args.academic_candidate:
        print('Academic frozen numeric fixture and temporary HTTP smoke checked; installer acceptance and signature verification remain pending.')
    else:
        print('No runtime/installer installation tests or security attestations were executed.')
    return 0

if __name__=='__main__':
    raise SystemExit(main())
