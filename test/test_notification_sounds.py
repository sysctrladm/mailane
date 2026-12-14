import hashlib
import json
import math
from pathlib import Path
import re
import struct
import unittest
import wave

ROOT = Path(__file__).resolve().parents[1]
TAURI = ROOT / 'src-tauri'
SOUNDS = ['mailane', 'soft-bell', 'marimba', 'new-mail', 'message-pop', 'kalimba']


class NotificationSounds(unittest.TestCase):
    def test_sound_resources_are_bounded_and_distinct(self):
        config = json.loads((TAURI / 'tauri.conf.json').read_text())
        resources = config['bundle']['resources']
        expected = {f'sounds/mailane-{tone}.wav': f'mailane-{tone}.wav' for tone in SOUNDS}
        self.assertEqual(resources, expected)
        size = 0
        fingerprints = set()
        for name in resources:
            path = TAURI / name
            size += path.stat().st_size
            fingerprints.add(hashlib.sha256(path.read_bytes()).hexdigest())
            with wave.open(str(path), 'rb') as audio:
                self.assertEqual((audio.getnchannels(), audio.getsampwidth(), audio.getframerate()), (1, 2, 22050))
                self.assertTrue(.35 <= audio.getnframes() / audio.getframerate() <= 1.2)
                n = audio.getnframes()
                samples = struct.unpack(f'<{n}h', audio.readframes(n))
                self.assertEqual(samples[0], 0)
                self.assertEqual(samples[-1], 0)
                self.assertLessEqual(max(map(abs, samples)), 13108)
                self.assertGreater(math.sqrt(sum(v*v for v in samples)/n), 500)
        self.assertEqual(len(fingerprints), len(SOUNDS))
        self.assertLess(size, 300_000)

    def test_sound_ids_match_settings_and_native_delivery(self):
        rust = (TAURI / 'src' / 'main.rs').read_text()
        sync = (TAURI / 'src' / 'sync.rs').read_text()
        settings = (ROOT / 'app' / 'settings.js').read_text()
        ids = re.search(r'const NOTIFICATION_TONES:.*?= \[(.*?)\];', rust, re.S).group(1)
        self.assertEqual(re.findall(r'"([^"]+)"', ids), ['default', *SOUNDS])
        self.assertEqual(dict(re.findall(r'"([^"]+)" => Some\("([^"]+)"\)', sync)),
                         {tone: f'mailane-{tone}.wav' for tone in SOUNDS})
        ui = re.search(r'const sounds=\[(.*?)\];', settings).group(1)
        self.assertEqual(re.findall(r"\['([^']+)','[^']+'\]", ui), ['default', *SOUNDS])
