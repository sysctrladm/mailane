import json
import pathlib
import runpy
import subprocess
import tempfile
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
PREFLIGHT = runpy.run_path(str(ROOT / 'build/check-lock-readiness.py'))
readiness = PREFLIGHT['readiness']


class LockReadinessTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = pathlib.Path(self.tmp.name)
        self.lock = self.root / 'src-tauri/Cargo.lock'
        self.lock.parent.mkdir()
        versions = {'rusqlite': '0.43.0', 'reqwest': '0.13.5',
                    'libsqlite3-sys': '0.40.0', 'async-imap': '0.12.0',
                    'imap-proto': '0.17.0', 'serde': '1.0.228',
                    'serde_core': '1.0.228', 'serde_derive': '1.0.228',
                    'sqlcipher-src': '420.0.0', 'mailane': '0.6.0',
                    'lettre': '0.11.0', 'tokio': '1.0.0'}
        self.lock.write_text('version = 4\n' + ''.join(
            f'\n[[package]]\nname = "{name}"\nversion = "{version}"\n' +
            ('dependencies = ["reqwest", "tokio", "async-imap", "imap-proto", "futures-executor", "chrono", "security-framework"]\n' if name == 'mailane' else '')
            for name, version in versions.items()))
        self.metadata = {'packages': [{'name': n, 'version': v, 'id': n} for n, v in versions.items()],
                         'resolve': {'nodes': [
                             {'id': 'rusqlite', 'features': ['bundled-sqlcipher-vendored-openssl']},
                             {'id': 'reqwest', 'features': ['blocking', 'native-tls']},
                             {'id': 'lettre', 'features': ['tokio1-native-tls']},
                             {'id': 'async-imap', 'features': ['runtime-tokio']},
                         ]}}

    def cargo(self, code=0, stderr='', stdout=None):
        return patch('subprocess.run', return_value=subprocess.CompletedProcess(
            ['cargo'], code, json.dumps(self.metadata) if stdout is None else stdout, stderr))

    def test_valid_graph_uses_pinned_locked_metadata(self):
        with self.cargo() as cargo:
            self.assertTrue(readiness(self.root))
        self.assertEqual(cargo.call_args.args[0], ['cargo', '+1.95.0', 'metadata', '--locked',
                                                  '--format-version', '1', '--manifest-path', 'src-tauri/Cargo.toml'])
        self.assertEqual(cargo.call_args.kwargs['cwd'], self.root)

    def test_removed_added_or_feature_changed_dependency_can_require_resolution(self):
        # Exact Cargo error from the macOS CI log. Cargo is the authority on
        # whether each manifest change requires updating the lockfile.
        error = 'error: cannot update the lock file /runner/src-tauri/Cargo.lock because --locked was passed to prevent this\n'
        with self.cargo(101, error, ''):
            self.assertFalse(readiness(self.root))

    def test_unrelated_cargo_error_fails_closed(self):
        with self.cargo(101, 'error: failed to download registry config\n', ''):
            with self.assertRaises(RuntimeError):
                readiness(self.root)

    def test_existing_version_policy_mismatch_requests_resolution(self):
        self.lock.write_text(self.lock.read_text().replace('420.0.0', '419.0.6'))
        with self.cargo() as cargo:
            self.assertFalse(readiness(self.root))
        cargo.assert_not_called()

    def test_malformed_and_missing_locks_fail_closed(self):
        self.lock.write_text('not valid TOML')
        with self.cargo() as cargo:
            with self.assertRaises(ValueError):
                readiness(self.root)
            self.lock.unlink()
            with self.assertRaises(FileNotFoundError):
                readiness(self.root)
        cargo.assert_not_called()

    def test_invalid_metadata_fails_closed(self):
        with self.cargo(stdout=''):
            with self.assertRaises(ValueError):
                readiness(self.root)
        self.metadata['resolve'] = None
        with self.cargo():
            with self.assertRaises(ValueError):
                readiness(self.root)

    def test_required_encryption_feature_still_enforced(self):
        self.metadata['resolve']['nodes'][0]['features'] = ['bundled']
        with self.cargo():
            with self.assertRaisesRegex(RuntimeError, 'bundled-sqlcipher'):
                readiness(self.root)

    def test_preflight_refuses_lockfile_mutation(self):
        def mutate(*args, **kwargs):
            self.lock.write_text('changed')
            return subprocess.CompletedProcess(args[0], 0, json.dumps(self.metadata), '')
        with patch('subprocess.run', side_effect=mutate):
            with self.assertRaisesRegex(RuntimeError, 'unexpectedly changed'):
                readiness(self.root)

    def test_resolution_and_build_remain_gated(self):
        workflow = (ROOT / '.github/workflows/macos.yml').read_text()
        resolve = workflow.split('  resolve-lockfile:\n', 1)[1].split('  dependency-audit:\n', 1)[0]
        for gate in ('[[ "$EVENT" == push || "$EVENT" == workflow_dispatch ]]', 'test "$REF" = refs/heads/main',
                     'test -f build/RELEASE-HOLD', 'test -f build/LOCKFILE-RESOLUTION', 'python3 build/check-lock-readiness.py',
                     'if: steps.check.outputs.ready != \'true\''):
            self.assertIn(gate, resolve)
        self.assertIn('needs: [resolve-lockfile, dependency-audit]', workflow)
        self.assertIn("if: needs.resolve-lockfile.outputs.ready == 'true'", workflow)
        self.assertIn('python3 build/check-macos-audit.py', workflow)
        audit = (ROOT / 'build/check-macos-audit.py').read_text()
        self.assertRegex(audit, r"'--deny', 'unsound',\s*'--deny', 'yanked'")
