#!/usr/bin/env python3
"""Read-only preflight for the committed lockfile using pinned Cargo."""
import json
from pathlib import Path
import re
import runpy
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
POLICY = runpy.run_path(str(ROOT / 'build/check-security-lock.py'))


def needs_resolution(stderr):
    # Cargo 1.95's diagnostic, not a generic nonzero exit (network, manifest,
    # and registry errors must fail rather than enter the repair path).
    return any(re.fullmatch(
        r'error: cannot update the lock file .+ because --locked was passed to prevent this',
        line.strip(),
    ) for line in stderr.splitlines())


def readiness(root=ROOT):
    lock = root / 'src-tauri/Cargo.lock'
    # Missing/malformed locks fail closed. Preserve the existing version policy.
    problems = POLICY['lock_status'](lock)
    if problems:
        for problem in problems:
            print(problem, file=sys.stderr)
        return False
    original = lock.read_bytes()
    result = subprocess.run(
        ['cargo', '+1.95.0', 'metadata', '--locked', '--format-version', '1',
         '--manifest-path', 'src-tauri/Cargo.toml'],
        cwd=root, capture_output=True, text=True, check=False,
    )
    if result.stderr:
        print(result.stderr, file=sys.stderr, end='')
    if lock.read_bytes() != original:
        raise RuntimeError('Cargo unexpectedly changed the committed lockfile')
    if result.returncode:
        if needs_resolution(result.stderr):
            return False
        raise RuntimeError(f'Cargo metadata failed (exit {result.returncode})')
    metadata = json.loads(result.stdout)
    if not metadata.get('resolve') or not metadata['resolve'].get('nodes'):
        raise ValueError('Cargo did not return a resolved dependency graph')
    problems = POLICY['verify'](metadata)
    if problems:
        # A resolved graph that violates required features or versions is not
        # safe to build. Do not silently relax the manifest/security policy.
        raise RuntimeError('\n'.join(problems))
    return True


if __name__ == '__main__':
    try:
        print('ready=true' if readiness() else 'ready=false')
    except (OSError, ValueError, KeyError, RuntimeError) as error:
        sys.exit(f'Lockfile preflight failed: {error}')
