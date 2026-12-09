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
        'rusqlite': '0.43.0',
        'reqwest': '0.13.5',
        'libsqlite3-sys': '0.40.0',
        'imap': '3.0.0-alpha.15',
        'imap-proto': '0.16.7',
        'serde': '1.0.228',
        'serde_core': '1.0.228',
        'serde_derive': '1.0.228',
    }.items():
        actual = by_name.get(name, set())
        if actual != {wanted}:
            errors.append(f'{name}: expected {wanted}; found {sorted(actual)}')
    # Match the isolated, successfully tested SQLCipher source, not merely
    # the sys crate's normal SQLite feature. Missing cipher source fails closed.
    cipher = {v.split('+', 1)[0] for v in by_name.get('sqlcipher-src', set())}
    if cipher != {'420.0.0'}:
        errors.append('SQLCipher source 420.0.0 required (RUSTSEC-2026-0502); found ' + str(sorted(cipher)))
    if 'resolve' in metadata and metadata['resolve']:
        nodes = {node['id']: node for node in metadata['resolve']['nodes']}
        for package in packages:
            if package['name'] in {'reqwest', 'lettre'}:
                features = set(nodes.get(package['id'], {}).get('features', []))
                wanted = {'blocking', 'native-tls'} if package['name'] == 'reqwest' else {'tokio1-native-tls'}
                if not wanted <= features:
                    errors.append(package['name'] + ': required native networking features missing')
            if package['name'] == 'rusqlite':
                features = nodes.get(package['id'], {}).get('features', [])
                if 'bundled-sqlcipher-vendored-openssl' not in features:
                    errors.append('rusqlite must enable bundled-sqlcipher-vendored-openssl')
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
    errors = verify({'packages': packages})
    # Reqwest and Tokio were previously transitive. Their presence alone does not
    # establish that Cargo.lock was resolved for the new manifest/features.
    for package in packages:
        if package['name'] == 'mailane':
            deps = {d.split()[0] for d in package.get('dependencies', [])}
            if not {'reqwest', 'tokio'} <= deps:
                errors.append('Resolve the new direct networking dependencies')
    return errors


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
