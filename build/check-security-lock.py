#!/usr/bin/env python3
"""Check resolved Cargo metadata (JSON from cargo metadata --locked).
RustSec remains the authority for newly disclosed advisories.
"""
import json
import re
import sys
import tomllib


def released_version(version):
    # SemVer build metadata is allowed (e.g. SQLCipher's source revision).
    # A hyphen before '+' marks a prerelease, never an approved dependency.
    return isinstance(version, str) and re.fullmatch(
        r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:\+[0-9A-Za-z.-]+)?", version
    ) is not None


def verify_npm(lock):
    packages = lock.get('packages')
    if not isinstance(packages, dict) or not packages or '' not in packages:
        return ['Missing npm lockfile packages']
    errors = []
    for path, package in packages.items():
        if not released_version(package.get('version')):
            errors.append(f"{path or 'mailane'}: prerelease or invalid npm version")
        if path and not package.get('resolved', '').startswith('https://registry.npmjs.org/'):
            errors.append(f'{path}: expected published npm registry dependency')
    return errors


def verify_python(packages):
    # pip reports normalized PEP 440 versions; allow final and post releases.
    pattern = r"(?:[0-9]+!)?[0-9]+(?:\.[0-9]+)*(?:\.post[0-9]+)?(?:\+[a-z0-9]+(?:[._-][a-z0-9]+)*)?"
    return [f"{p['name']}: prerelease or invalid Python version {p['version']}"
            for p in packages if not re.fullmatch(pattern, p['version'], re.I)]


def verify(metadata):
    packages = metadata['packages']
    by_name = {}
    for package in packages:
        by_name.setdefault(package['name'], set()).add(package['version'])
    errors = []
    for package in packages:
        if not released_version(package['version']):
            errors.append(f"{package['name']}: prerelease or invalid Rust version {package['version']}")
        source = package.get('source')
        if source is not None and not source.startswith('registry+'):
            errors.append(f"{package['name']}: expected released registry dependency")
    if 'imap' in by_name:
        errors.append('Legacy IMAP client must not remain in the dependency graph')
    for name, wanted in {
        'rusqlite': '0.43.0',
        'reqwest': '0.13.5',
        'libsqlite3-sys': '0.40.0',
        'async-imap': '0.12.0',
        'imap-proto': '0.17.0',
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
            if package['name'] in {'reqwest', 'lettre', 'async-imap'}:
                features = set(nodes.get(package['id'], {}).get('features', []))
                wanted = {
                    'reqwest': {'blocking', 'native-tls'},
                    'lettre': {'tokio1-native-tls'},
                    'async-imap': {'runtime-tokio'},
                }[package['name']]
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
            if not {'reqwest', 'tokio', 'async-imap', 'imap-proto', 'futures-executor', 'chrono'} <= deps:
                errors.append('Resolve the new direct networking dependencies')
    return errors


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--lock-status':
        problems = lock_status(sys.argv[2])
        for problem in problems:
            print(problem, file=sys.stderr)
        print('ready=false' if problems else 'ready=true')
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[1] == '--npm-lock':
        with open(sys.argv[2], encoding='utf-8') as stream:
            problems = verify_npm(json.load(stream))
        if problems:
            sys.exit('\n'.join(problems))
        print('All locked npm dependencies use published non-prerelease versions.')
        sys.exit(0)
    if sys.argv[1:] == ['--python-versions']:
        problems = verify_python(json.load(sys.stdin))
        if problems:
            sys.exit('\n'.join(problems))
        print('Installed Python packaging dependencies are non-prerelease.')
        sys.exit(0)
    if len(sys.argv) != 1:
        sys.exit('Usage: check-security-lock.py [--lock-status Cargo.lock | --npm-lock package-lock.json | --python-versions]')
    problems = verify(json.load(sys.stdin))
    if problems:
        for problem in problems:
            print(problem, file=sys.stderr)
        sys.exit(1)
    print('Dependency versions satisfy security and stable-only policy.')
