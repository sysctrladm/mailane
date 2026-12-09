#!/usr/bin/env python3
"""Check resolved Cargo metadata (JSON from cargo metadata --locked).
RustSec remains the authority for newly disclosed advisories.
"""
import json
import sys
import tomllib


def verify(metadata):
    packages = metadata['packages']
    by_name = {}
    for package in packages:
        by_name.setdefault(package['name'], set()).add(package['version'])
    errors = []
    for name, wanted in {
        'rusqlite': '0.41.1',
        'imap': '3.0.0-alpha.15',
        'imap-proto': '0.16.7',
        'serde': '1.0.228',
        'serde_core': '1.0.228',
        'serde_derive': '1.0.228',
    }.items():
        actual = by_name.get(name, set())
        if actual != {wanted}:
            errors.append(f'{name}: expected {wanted}; found {sorted(actual)}')
    sqlite = by_name.get('libsqlite3-sys', set())
    if not sqlite or any(tuple(map(int, v.split('.'))) < (0, 39, 0) for v in sqlite):
        errors.append(f'libsqlite3-sys: patched version >=0.39.0 required; found {sorted(sqlite)}')
    # SQLCipher uses a different bundled engine; normal SQLite's patched
    # sys-crate version alone does not establish safety for the cipher feature.
    if any(tuple(map(int, v.split('+', 1)[0].split('.'))) < (420, 0, 0)
           for v in by_name.get('sqlcipher-src', set())):
        errors.append('SQLCipher source vulnerable or below required patched 420.0.0 (RUSTSEC-2026-0502)')
    if any(v.startswith('0.') for v in by_name.get('lexical-core', set())):
        errors.append('Unsound lexical-core <1.0 remains in the resolved graph')
    if any(v.startswith('5.') for v in by_name.get('nom', set())):
        errors.append('Legacy nom 5 parser remains in the resolved graph')
    return errors


def lock_status(path):
    with open(path, 'rb') as stream:
        lock = tomllib.load(stream)
    packages = lock['package']
    if not isinstance(packages, list) or not packages:
        raise ValueError('Missing Cargo.lock packages')
    if not all(isinstance(p['name'], str) and isinstance(p['version'], str) for p in packages):
        raise ValueError('Invalid Cargo.lock package entries')
    return verify({'packages': packages})


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--lock-status':
        problems = lock_status(sys.argv[2])
        for problem in problems:
            print(problem, file=sys.stderr)
        print('ready=false' if problems else 'ready=true')
        sys.exit(0)
    if len(sys.argv) != 1:
        sys.exit('Usage: check-security-lock.py [--lock-status Cargo.lock]')
    problems = verify(json.load(sys.stdin))
    if problems:
        for problem in problems:
            print(problem, file=sys.stderr)
        sys.exit(1)
    print('Dependency versions satisfy the v0.6.0 remediation policy.')
