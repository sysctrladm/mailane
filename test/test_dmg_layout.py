"""Verify installer geometry and standard/Retina artwork without Finder."""
import runpy
import struct
import unittest
from pathlib import Path


class DmgLayoutTests(unittest.TestCase):
    def setUp(self):
        self.settings = runpy.run_path(
            "build/dmg-settings.py",
            init_globals={"defines": {"app": "Mailane.app", "background": "build/dmg-background.png"}},
        )

    def test_reference_display_center(self):
        (x, y), (w, h) = self.settings["window_rect"]
        self.assertEqual((2*x+w, 2*y+h), (1440, 900))

    def test_icon_row_is_centered_and_symmetric(self):
        w, h = self.settings["window_rect"][1]
        left = self.settings["icon_locations"]["Mailane.app"]
        right = self.settings["icon_locations"]["Applications"]
        self.assertEqual((w, h), (640, 380))
        self.assertEqual(self.settings["content_height"], 348)
        self.assertEqual(left, (160, 172))
        self.assertEqual(right, (480, 172))
        self.assertEqual(self.settings["icon_size"], 100)
        self.assertIsNone(self.settings["arrange_by"])
        self.assertEqual(self.settings["scroll_position"], (0, 0))
        self.assertEqual(self.settings["symlinks"], {"Applications": "/Applications"})
        for name in ("show_status_bar", "show_tab_view", "show_toolbar", "show_pathbar", "show_sidebar"):
            self.assertFalse(self.settings[name])

    def test_background_matches_content_at_both_resolutions(self):
        w, h = self.settings["window_rect"][1]
        h -= self.settings["titlebar_height"]
        for suffix, scale in (("", 1), ("@2x", 2)):
            header = Path(f"build/dmg-background{suffix}.png").read_bytes()[:24]
            self.assertEqual(header[:8], b"\x89PNG\r\n\x1a\n")
            self.assertEqual(header[12:16], b"IHDR")
            self.assertEqual(struct.unpack(">II", header[16:24]), (w * scale, h * scale))

    def test_packaging_uses_retina_tiff_and_keeps_verification(self):
        workflow = Path(".github/workflows/macos.yml").read_text()
        self.assertIn('tiffutil -cathidpicheck build/dmg-background.png build/dmg-background@2x.png -out "$BACKGROUND"', workflow)
        self.assertIn('-D background="$BACKGROUND"', workflow)
        self.assertIn('hdiutil verify "$DMG"', workflow)
        self.assertIn('test "$(readlink "$MOUNT/Applications")" = /Applications', workflow)


if __name__ == "__main__":
    unittest.main()
