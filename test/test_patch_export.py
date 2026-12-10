import os
from pathlib import Path
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / 'build' / 'export-patch.sh'


class PatchExportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.repo = root / 'repo'
        self.repo.mkdir()
        self.output = root / 'update.patch'
        self.calls = root / 'calls'
        bin_dir = root / 'bin'
        bin_dir.mkdir()
        cargo = bin_dir / 'cargo'
        cargo.write_text('''#!/bin/sh
printf '%s\\n' "$*" >> "$CALLS"
case "$*" in
  *--check*) exit "${CHECK_EXIT:-0}" ;;
  *) exit "${FORMAT_EXIT:-0}" ;;
esac
''')
        cargo.chmod(0o755)
        self.env = dict(os.environ, PATH=str(bin_dir) + os.pathsep + os.environ['PATH'], CALLS=str(self.calls))
        self.git('init', '-q')
        self.git('config', 'user.name', 'Test')
        self.git('config', 'user.email', 'test@example.invalid')
        (self.repo / 'file.txt').write_text('before\n')
        self.git('add', 'file.txt')
        self.git('commit', '-qm', 'base')
        (self.repo / 'file.txt').write_text('after\n')

    def git(self, *args):
        return subprocess.run(['git', *args], cwd=self.repo, check=True, capture_output=True)

    def export(self, **env):
        return subprocess.run(['bash', str(SCRIPT), 'HEAD', str(self.output)], cwd=self.repo,
                              env=dict(self.env, **env), capture_output=True)

    def test_pinned_formatter_runs_before_patch_export(self):
        result = self.export()
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        self.assertEqual(self.calls.read_text().splitlines(), [
            '+1.95.0 fmt --manifest-path src-tauri/Cargo.toml',
            '+1.95.0 fmt --manifest-path src-tauri/Cargo.toml --check',
        ])
        self.assertIn('+after', self.output.read_text())

    def test_format_failure_prevents_export(self):
        self.assertNotEqual(self.export(FORMAT_EXIT='1').returncode, 0)
        self.assertFalse(self.output.exists())

    def test_format_check_failure_prevents_export(self):
        self.assertNotEqual(self.export(CHECK_EXIT='1').returncode, 0)
        self.assertFalse(self.output.exists())

    def test_untracked_files_prevent_incomplete_export(self):
        (self.repo / 'new.txt').write_text('untracked\n')
        self.assertNotEqual(self.export().returncode, 0)
        self.assertFalse(self.output.exists())
        self.assertFalse(self.calls.exists())

    def test_diff_whitespace_failure_prevents_export(self):
        (self.repo / 'file.txt').write_text('after \n')
        self.assertNotEqual(self.export().returncode, 0)
        self.assertFalse(self.output.exists())
