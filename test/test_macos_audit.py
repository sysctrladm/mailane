"""Regression tests for the macOS-only adjudication of full-lock audit results."""
import copy
import importlib.util
from pathlib import Path
import subprocess
import tomllib
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('macos_audit', ROOT / 'build/check-macos-audit.py')
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class MacOSAuditTests(unittest.TestCase):
    def setUp(self):
        self.lock = tomllib.loads((ROOT / 'src-tauri/Cargo.lock').read_text())
        self.keys, self.required = audit.locked_packages(self.lock)
        # Fixture only: actual graphs must be obtained by Cargo on macOS CI.
        self.tree = {(n, v) for n, v in self.keys if n in self.required}
        self.graphs = {target: set(self.tree) for target in audit.TARGETS}
        self.report = {
            'database': {'advisory-count': 1695, 'last-updated': '2026-12-28T00:00:00Z'},
            'lockfile': {'dependency-count': len(self.keys)},
            'settings': {'ignore': [], 'target_arch': [], 'target_os': [],
                         'severity': None, 'informational_warnings': ['unmaintained', 'unsound', 'notice']},
            'vulnerabilities': {'found': True, 'count': 5, 'list': [
                self.finding('zbus', '5.19.0', 'RUSTSEC-2026-0724'),
                self.finding('zbus', '6.6.0', 'RUSTSEC-2026-0724'),
                self.finding('zbus', '5.19.0', 'RUSTSEC-2026-0740'),
                self.finding('zbus', '6.6.0', 'RUSTSEC-2026-0740'),
                self.finding('zvariant', '5.15.1', 'RUSTSEC-2026-0741'),
            ]},
            'warnings': {'yanked': [self.finding('field-offset', '0.3.6')],
                         'unmaintained': [self.finding('chrono', '0.4.45', 'RUSTSEC-2026-0543')]},
        }

    @staticmethod
    def finding(name, version, advisory=None):
        return {'package': {'name': name, 'version': version},
                'advisory': {'id': advisory} if advisory else None}

    def evaluate(self, status=1):
        return audit.evaluate(self.report, status, self.graphs, self.keys)

    def test_exact_findings_allowed_only_when_absent_from_both_targets(self):
        failures, excluded, notices = self.evaluate()
        self.assertEqual(failures, [])
        self.assertEqual(len(excluded), 6)
        self.assertIn('vulnerability: zbus 5.19.0 (RUSTSEC-2026-0740)', excluded)
        self.assertIn('vulnerability: zbus 6.6.0 (RUSTSEC-2026-0740)', excluded)
        self.assertIn('vulnerability: zvariant 5.15.1 (RUSTSEC-2026-0741)', excluded)
        self.assertEqual(len(notices), 1)
        self.assertIn('chrono', notices[0])

    def test_each_exact_finding_reachable_on_either_architecture_blocks(self):
        for target in audit.TARGETS:
            for package, count in [
                (('zbus', '5.19.0'), 2), (('zbus', '6.6.0'), 2),
                (('zvariant', '5.15.1'), 1), (('field-offset', '0.3.6'), 1),
            ]:
                with self.subTest(target=target, package=package):
                    self.graphs[target].add(package)
                    failures, excluded, _ = self.evaluate()
                    self.assertEqual(len(failures), count)
                    self.assertTrue(all(' '.join(package) in item for item in failures))
                    self.assertEqual(len(excluded), 6 - count)
                    self.graphs[target].remove(package)

    def test_new_advisory_for_same_version_still_blocks(self):
        for finding in self.report['vulnerabilities']['list']:
            original = finding['advisory']['id']
            with self.subTest(package=finding['package'], advisory=original):
                finding['advisory']['id'] = 'RUSTSEC-2026-9999'
                self.assertEqual(len(self.evaluate()[0]), 1)
                finding['advisory']['id'] = original

    def test_unrelated_vulnerability_unsound_and_yanked_findings_block(self):
        self.report['vulnerabilities']['list'].append(self.finding('chrono', '0.4.45', 'RUSTSEC-2026-9999'))
        self.report['vulnerabilities']['count'] += 1
        self.report['warnings']['unsound'] = [self.finding('chrono', '0.4.45', 'RUSTSEC-2026-9998')]
        self.report['warnings']['yanked'].append(self.finding('chrono', '0.4.45'))
        self.assertEqual(len(self.evaluate()[0]), 3)

    def test_unknown_non_mac_package_is_not_automatically_exempted(self):
        pkg = next((n, v) for n, v in self.keys if n == 'gtk')
        self.report['warnings']['yanked'].append(self.finding(*pkg))
        self.assertEqual(len(self.evaluate()[0]), 1)

    def test_no_findings_and_success_status_passes(self):
        self.report['vulnerabilities'] = {'found': False, 'count': 0, 'list': []}
        del self.report['warnings']['yanked']
        self.assertEqual(self.evaluate(0)[:2], ([], []))

    def test_unexpected_exit_status_and_unknown_warning_fail_closed(self):
        for status in (0, 2, -9):
            with self.subTest(status=status), self.assertRaises(ValueError):
                self.evaluate(status)
        self.report['warnings']['unknown'] = []
        with self.assertRaises(ValueError):
            self.evaluate()

    def test_missing_target_or_inconsistent_report_fails(self):
        self.graphs.pop(audit.TARGETS[0])
        with self.assertRaises(ValueError):
            self.evaluate()
        self.graphs[audit.TARGETS[0]] = self.tree
        self.report['lockfile']['dependency-count'] -= 1
        with self.assertRaises(ValueError):
            self.evaluate()

    def test_report_filters_rejected(self):
        for field, value in [('ignore', ['RUSTSEC-2026-0724']), ('target_os', ['macos']),
                             ('target_arch', ['aarch64']), ('severity', 'high'),
                             ('informational_warnings', ['unmaintained'])]:
            with self.subTest(field=field):
                original = copy.deepcopy(self.report)
                self.report['settings'][field] = value
                with self.assertRaises(ValueError):
                    self.evaluate()
                self.report = original

    def test_tree_parser_accepts_cargo_suffixes_and_rejects_missing_root_dependencies(self):
        lines = []
        for n, v in sorted(self.tree):
            suffix = ' (/runner/mailane/src-tauri)' if n == 'mailane' else ' (proc-macro) (*)'
            lines.append(f'{n} v{v}{suffix}')
        output = '\n'.join(lines)
        self.assertEqual(audit.parse_tree(output, self.keys, self.required), self.tree)
        for invalid in ('', '\n'.join(lines[1:]), output + '\nunknown v0.0.0', output + '\nerror: registry unavailable'):
            with self.subTest(invalid=invalid[:40]), self.assertRaises(ValueError):
                audit.parse_tree(invalid, self.keys, self.required)

    def test_audit_gate_refuses_wrong_host(self):
        with patch.object(audit.platform, 'system', return_value='Linux'), self.assertRaises(RuntimeError):
            audit.run()

    def test_command_failures_and_registry_errors_cannot_be_masked(self):
        import json
        output = '\n'.join(f'{n} v{v}' for n, v in sorted(self.tree))
        tree = subprocess.CompletedProcess([], 0, output, '')
        bad = subprocess.CompletedProcess([], 1, json.dumps(self.report), "warning: couldn't update crates.io index")
        with patch.object(audit.platform, 'system', return_value='Darwin'), \
             patch.object(audit.platform, 'machine', return_value='arm64'), \
             patch.object(audit.subprocess, 'run', side_effect=[tree, tree, bad]), \
             self.assertRaises(RuntimeError):
            audit.run()

    def test_successful_full_audit_invocation_keeps_strict_flags_and_original_lock(self):
        import json
        output = '\n'.join(f'{n} v{v}' for n, v in sorted(self.tree))
        tree = subprocess.CompletedProcess([], 0, output, '')
        result = subprocess.CompletedProcess([], 1, json.dumps(self.report), '')
        lock = ROOT / 'src-tauri/Cargo.lock'
        original = lock.read_bytes()
        with patch.object(audit.platform, 'system', return_value='Darwin'), \
             patch.object(audit.platform, 'machine', return_value='arm64'), \
             patch.object(audit.subprocess, 'run', side_effect=[tree, tree, result]) as runner:
            audit.run()
        self.assertEqual(lock.read_bytes(), original)
        calls = [call.args[0] for call in runner.call_args_list]
        for target, command in zip(audit.TARGETS, calls[:2]):
            self.assertIn(target, command)
            self.assertIn('--locked', command)
            self.assertIn('normal,build,dev', command)
        self.assertEqual(calls[2], ['cargo', '+1.95.0', 'audit', '--file', 'src-tauri/Cargo.lock',
                                    '--deny', 'unsound', '--deny', 'yanked', '--json'])

    def test_workflow_matches_build_host_and_does_not_bypass_audit(self):
        workflow = (ROOT / '.github/workflows/macos.yml').read_text()
        job = workflow.split('  dependency-audit:\n', 1)[1].split('  build:\n', 1)[0]
        self.assertIn('runs-on: macos-15', job)
        self.assertIn('python3 build/check-macos-audit.py', job)
        self.assertNotIn('continue-on-error', job)
        self.assertIn('needs: [resolve-lockfile, dependency-audit]', workflow)
        self.assertIn('needs: [build, native-test, dependency-audit]', workflow)


if __name__ == '__main__':
    unittest.main()
