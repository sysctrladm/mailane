"""Exercise the exact native monotonic clock implementation without macOS APIs."""
import pathlib
import shutil
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


class VaultIdleClockTests(unittest.TestCase):
    def test_native_clock_policy(self):
        cc = shutil.which('cc')
        self.assertIsNotNone(cc, 'The CI runner must have a C compiler')
        source = r'''
#include <assert.h>
#include "vault_idle.h"
int main(void) {
    MailaneIdleClock clock = {0};
    mailane_idle_reset(&clock, 100, 60);
    assert(mailane_idle_elapsed(&clock, 159) == 59 && !clock.expired);
    // Genuine local input before the deadline renews the clock.
    mailane_idle_input(&clock, 159);
    assert(mailane_idle_elapsed(&clock, 218) == 59 && !clock.expired);
    // Background activity sends no local input. Expiry survives delayed sampling.
    mailane_idle_input(&clock, 220);
    assert(clock.expired && mailane_idle_elapsed(&clock, 220) == 61);
    mailane_idle_input(&clock, 230);
    assert(mailane_idle_elapsed(&clock, 230) == 71);
    // A fresh authenticated session starts a new timer.
    mailane_idle_reset(&clock, 300, 60);
    assert(mailane_idle_elapsed(&clock, 300) == 0 && !clock.expired);
    // The continuous clock includes sleep and delayed monitor ticks.
    assert(mailane_idle_elapsed(&clock, 900) == 600 && clock.expired);
    mailane_idle_reset(&clock, 900, 0);
    assert(mailane_idle_elapsed(&clock, 9900) == 9000 && !clock.expired);
    mailane_idle_input(&clock, 9900);
    assert(mailane_idle_elapsed(&clock, 9900) == 0);
    return 0;
}
'''
        with tempfile.TemporaryDirectory() as temp:
            path = pathlib.Path(temp)
            (path / 'test.c').write_text(source)
            subprocess.run([cc, '-std=c11', '-Wall', '-Wextra', '-Werror',
                            '-I', str(ROOT / 'src-tauri/src'), str(path / 'test.c'),
                            '-lm', '-o', str(path / 'test')], check=True)
            subprocess.run([str(path / 'test')], check=True)
