#!/usr/bin/env python3
"""Strict full-lock RustSec audit, with exact non-macOS findings accounted for."""
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import tomllib

ROOT = Path(__file__).resolve().parents[1]
TARGETS = ('aarch64-apple-darwin', 'x86_64-apple-darwin')
# The current cross-platform lock includes Linux/BSD D-Bus and GTK dependencies.
# Re-evaluate their absence on both shipped targets on every build. A new
# advisory, a new version, or any reachable instance is NOT an exception.
NON_MACOS_FINDINGS = {
    ('vulnerability', 'RUSTSEC-2026-0724', 'zbus', '5.19.0'),
    ('vulnerability', 'RUSTSEC-2026-0724', 'zbus', '6.6.0'),
    # Dec 30 audit: the locked zvariant is transitive through zbus 5.19.0.
    # Only these reported advisory/package/version tuples may be excluded,
    # and only when the fresh Cargo trees prove absence on both macOS targets.
    ('vulnerability', 'RUSTSEC-2026-0740', 'zbus', '5.19.0'),
    ('vulnerability', 'RUSTSEC-2026-0740', 'zbus', '6.6.0'),
    ('vulnerability', 'RUSTSEC-2026-0741', 'zvariant', '5.15.1'),
    ('yanked', None, 'field-offset', '0.3.6'),
}


def locked_packages(lock):
    packages = lock['package']
    keys = {(p['name'], p['version']) for p in packages}
    if len(keys) != len(packages) or not keys:
        raise ValueError('Ambiguous or empty Cargo.lock')
    roots = [p for p in packages if p['name'] == 'mailane' and not p.get('source')]
    if len(roots) != 1:
        raise ValueError('Expected a single Mailane package')
    root = roots[0]
    # Every direct Mailane dependency is unconditional in Cargo.toml. A tree
    # missing any of them is not valid evidence for an exclusion.
    required = {d.split()[0] for d in root['dependencies']} | {'mailane'}
    return keys, required


def parse_tree(output, keys, required):
    found = set()
    for line in output.splitlines():
        line = line.strip()
        if not line or line in ('[build-dependencies]', '[dev-dependencies]'):
            continue
        match = re.fullmatch(r'([\w-]+) v([^\s]+)(?: \([^\n]*\))*', line)
        if not match or match.groups() not in keys:
            raise ValueError('Unrecognized Cargo tree entry: ' + line)
        found.add(match.groups())
    if not required <= {name for name, _ in found}:
        raise ValueError('Incomplete Cargo tree (missing direct dependencies)')
    return found


def evaluate(report, status, target_graphs, keys):
    if set(target_graphs) != set(TARGETS):
        raise ValueError('Both macOS dependency graphs are required')
    reachable = set.union(*target_graphs.values())
    if not reachable or not reachable <= keys:
        raise ValueError('Invalid target dependency graph')
    if report['lockfile']['dependency-count'] != len(keys):
        raise ValueError('RustSec did not audit the entire committed lockfile')
    if not report['database']['advisory-count'] or not report['database']['last-updated']:
        raise ValueError('Missing RustSec advisory database information')
    settings = report['settings']
    if settings['ignore'] or settings['target_arch'] or settings['target_os'] or settings['severity'] is not None:
        raise ValueError('RustSec report was filtered')
    if not {'unmaintained', 'unsound', 'notice'} <= set(settings['informational_warnings']):
        raise ValueError('RustSec informational checks were disabled')
    vulnerabilities = report['vulnerabilities']
    findings = vulnerabilities['list']
    if not isinstance(findings, list) or vulnerabilities['count'] != len(findings) or vulnerabilities['found'] is not bool(findings):
        raise ValueError('Inconsistent RustSec vulnerability report')
    warnings = report['warnings']
    if not isinstance(warnings, dict):
        raise ValueError('Malformed RustSec warning report')

    failures, excluded, notices = [], [], []
    denied = len(findings)

    def record(kind, finding):
        package = finding['package']
        name, version = package['name'], package['version']
        if (name, version) not in keys:
            raise ValueError('RustSec finding is not in the committed lockfile')
        advisory = finding.get('advisory')
        ident = advisory['id'] if advisory is not None else None
        if kind == 'vulnerability' and not ident:
            raise ValueError('Missing RustSec advisory ID')
        detail = f'{kind}: {name} {version}' + (f' ({ident})' if ident else '')
        if kind in ('unmaintained', 'notice'):
            notices.append(detail)
        elif (kind, ident, name, version) in NON_MACOS_FINDINGS and (name, version) not in reachable:
            excluded.append(detail)
        else:
            failures.append(detail)

    for finding in findings:
        record('vulnerability', finding)
    for kind, items in warnings.items():
        if not isinstance(items, list) or kind not in ('unmaintained', 'notice', 'unsound', 'yanked'):
            raise ValueError('Unknown RustSec warning kind: ' + kind)
        if kind in ('unsound', 'yanked'):
            denied += len(items)
        for finding in items:
            record(kind, finding)

    # Do not turn unexpected auditor failures into success. cargo-audit exits
    # 1 for vulnerabilities or warnings denied by our unchanged strict flags.
    if status != (1 if denied else 0):
        raise ValueError(f'Unexpected cargo-audit exit status {status}')
    return failures, excluded, notices


def run(root=ROOT):
    if platform.system() != 'Darwin' or platform.machine() != 'arm64':
        raise RuntimeError('Run this gate on the Apple Silicon macOS build host')
    lock = root / 'src-tauri/Cargo.lock'
    original = lock.read_bytes()
    keys, required = locked_packages(tomllib.loads(original.decode()))
    graphs = {}
    for target in TARGETS:
        tree = subprocess.run(
            ['cargo', '+1.95.0', 'tree', '--locked', '--manifest-path', 'src-tauri/Cargo.toml',
             '--target', target, '--edges', 'normal,build,dev', '--prefix', 'none',
             '--format', '{p}', '--color', 'never'],
            cwd=root, check=True, capture_output=True, text=True,
        )
        print(tree.stderr, file=sys.stderr, end='')
        graphs[target] = parse_tree(tree.stdout, keys, required)
        print(f'{target}: verified {len(graphs[target])} locked packages')
    result = subprocess.run(
        ['cargo', '+1.95.0', 'audit', '--file', 'src-tauri/Cargo.lock', '--deny', 'unsound',
         '--deny', 'yanked', '--json'], cwd=root, capture_output=True, text=True,
        env={**os.environ, 'CARGO_TERM_COLOR': 'never', 'NO_COLOR': '1'},
    )
    print(result.stderr, file=sys.stderr, end='')
    # The pinned auditor can report a registry/yank lookup error as a warning
    # rather than a nonzero exit. Treat such incomplete audits as failures.
    clean = re.sub(r'\x1b\[[0-9;]*m', '', result.stderr).lower()
    if re.search(r'\berror:|couldn.t (?:update|open|check|fetch)|known advisories!', clean):
        raise RuntimeError('RustSec reported an audit or registry error')
    if lock.read_bytes() != original:
        raise RuntimeError('Audit unexpectedly changed Cargo.lock')
    report = json.loads(result.stdout)
    failures, excluded, notices = evaluate(report, result.returncode, graphs, keys)
    for notice in notices:
        print('Maintenance warning: ' + notice)
    for item in excluded:
        print('Not in either macOS build graph (still present in cross-platform lock): ' + item)
    for item in failures:
        print('BLOCKED: ' + item, file=sys.stderr)
    if failures:
        raise RuntimeError('Unresolved RustSec findings')
    print('Strict macOS dependency audit passed; no lockfile changes')


if __name__ == '__main__':
    try:
        run()
    except (OSError, ValueError, KeyError, TypeError, RuntimeError, subprocess.CalledProcessError) as error:
        sys.exit(f'MacOS dependency audit failed: {error}')
