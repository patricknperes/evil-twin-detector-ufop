#!/usr/bin/env python3
"""Run on user's Android SDK/Gradle workstation, never claim a build from this file."""
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ANDROID = ROOT / 'apps/android'

def main() -> int:
    required = ('node', 'npm', 'java')
    absent = [tool for tool in required if shutil.which(tool) is None]
    if absent:
        raise SystemExit('Missing executables: ' + ', '.join(absent))
    if not (os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT')):
        raise SystemExit('ANDROID_HOME or ANDROID_SDK_ROOT must point to the installed SDK')
    subprocess.run(['npm', 'run', 'sync:android', '--workspace', '@etd/android'], cwd=ROOT, check=True)
    gradle = shutil.which('gradle')
    wrapper = ANDROID / 'android/gradlew'
    wrapper_jar = ANDROID / 'android/gradle/wrapper/gradle-wrapper.jar'
    if wrapper.is_file() and wrapper_jar.is_file():
        cmd = [str(wrapper), 'assembleDebug']
    elif gradle:
        cmd = [gradle, 'assembleDebug']
    else:
        raise SystemExit('Gradle not found. Install Gradle 8.9 and generate wrapper locally with `gradle wrapper --gradle-version 8.9`. No wrapper JAR is distributed in the ZIP.')
    subprocess.run(cmd, cwd=ANDROID/'android', check=True)
    apk = ANDROID / 'android/app/build/outputs/apk/debug/app-debug.apk'
    if not apk.is_file():
        raise SystemExit('Gradle did not produce a debug APK')
    print(f'Produced APK locally: {apk}')
    return 0

if __name__ == '__main__':
    sys.exit(main())
