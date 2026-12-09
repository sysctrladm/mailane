import importlib.util
import pathlib
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('security_lock', pathlib.Path(__file__).resolve().parents[1] / 'build' / 'check-security-lock.py')
policy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(policy)


class SecurityLockTests(unittest.TestCase):
    def fixture(self):
        versions = {'reqwest': '0.13.5', 'rusqlite': '0.43.0', 'libsqlite3-sys': '0.40.0', 'sqlcipher-src': '420.0.0+sqlcipher-4.20.0-sqlite-3.54.1', 'imap': '3.0.0-alpha.15', 'imap-proto': '0.16.7', 'serde': '1.0.228', 'serde_core': '1.0.228', 'serde_derive': '1.0.228', 'nom': '7.1.3'}
        return {'packages': [{'name': k, 'version': v} for k, v in versions.items()]}

    def test_corrected_graph(self):
        self.assertEqual(policy.verify(self.fixture()), [])

    def test_old_graph_rejected(self):
        for name, version in [('libsqlite3-sys', '0.30.1'), ('imap-proto', '0.10.2'), ('lexical-core', '0.7.6'), ('nom', '5.1.3'), ('serde', '1.0.229')]:
            with self.subTest(name=name):
                metadata = self.fixture()
                metadata['packages'].append({'name': name, 'version': version})
                self.assertTrue(policy.verify(metadata))

    def test_sqlcipher_has_independent_security_floor(self):
        for version in ('419.0.6', '419.0.6+sqlcipher-4.19.0-sqlite-3.53.4'):
            with self.subTest(version=version):
                metadata = self.fixture()
                metadata['packages'].append({'name': 'sqlcipher-src', 'version': version})
                self.assertTrue(any('RUSTSEC-2026-0502' in e for e in policy.verify(metadata)))
        metadata = self.fixture()
        metadata['packages'].append({'name': 'sqlcipher-src', 'version': '420.0.0+sqlcipher-4.20.0-sqlite-3.54.1'})
        self.assertEqual(policy.verify(metadata), [])

    def test_missing_cipher_rejected(self):
        metadata = self.fixture()
        metadata['packages'] = [p for p in metadata['packages'] if p['name'] != 'sqlcipher-src']
        self.assertTrue(policy.verify(metadata))

    def test_resolved_features_must_enable_cipher(self):
        metadata = self.fixture()
        for package in metadata['packages']:
            package['id'] = package['name']
        node = {'id': 'rusqlite', 'features': ['bundled']}
        metadata['resolve'] = {'nodes': [node, {'id': 'reqwest', 'features': ['blocking', 'native-tls']} ]}
        self.assertTrue(policy.verify(metadata))
        node['features'] = ['bundled-sqlcipher-vendored-openssl']
        self.assertEqual(policy.verify(metadata), [])

    def test_resolved_network_features(self):
        metadata = self.fixture()
        metadata['packages'].append({'name': 'lettre', 'version': '0.11.0'})
        for package in metadata['packages']:
            package['id'] = package['name']
        metadata['resolve'] = {'nodes': [
            {'id': 'rusqlite', 'features': ['bundled-sqlcipher-vendored-openssl']},
            {'id': 'reqwest', 'features': ['blocking', 'native-tls']},
            {'id': 'lettre', 'features': ['tokio1-native-tls']},
        ]}
        self.assertEqual(policy.verify(metadata), [])
        for node in metadata['resolve']['nodes'][1:]:
            old = node['features']
            node['features'] = []
            self.assertTrue(policy.verify(metadata))
            node['features'] = old

    def test_new_direct_network_dependencies_must_be_locked(self):
        with tempfile.TemporaryDirectory() as tmp:
            lock = pathlib.Path(tmp) / 'Cargo.lock'
            base = 'version = 4\n' + ''.join('\n[[package]]\nname = "{}"\nversion = "{}"\n'.format(p['name'], p['version']) for p in self.fixture()['packages'])
            root = '\n[[package]]\nname = "mailane"\nversion = "0.6.0"\n'
            lock.write_text(base + root + 'dependencies = ["reqwest"]\n')
            self.assertTrue(policy.lock_status(lock))
            lock.write_text(base + root + 'dependencies = ["reqwest", "tokio"]\n')
            self.assertEqual(policy.lock_status(lock), [])

    def test_missing_sqlite_rejected(self):
        metadata = self.fixture()
        metadata['packages'] = [p for p in metadata['packages'] if p['name'] != 'libsqlite3-sys']
        self.assertTrue(policy.verify(metadata))

    def test_committed_lockfile_status(self):
        with tempfile.TemporaryDirectory() as tmp:
            lock = pathlib.Path(tmp) / 'Cargo.lock'
            def write(packages):
                lock.write_text('version = 4\n' + ''.join('\n[[package]]\nname = "{}"\nversion = "{}"\n'.format(p['name'], p['version']) for p in packages))
            packages = self.fixture()['packages']
            write(packages)
            self.assertEqual(policy.lock_status(lock), [])
            write(packages + [{'name': 'serde', 'version': '1.0.229'}])
            self.assertTrue(policy.lock_status(lock))
            lock.write_text('not a valid lockfile')
            with self.assertRaises(ValueError):
                policy.lock_status(lock)
