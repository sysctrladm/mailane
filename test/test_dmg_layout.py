"""Verify installer geometry without requiring the macOS Finder."""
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

    def test_icon_row_is_centered_and_symmetric(self):
        w, h = self.settings["window_rect"][1]
        left = self.settings["icon_locations"]["Mailane.app"]
        right = self.settings["icon_locations"]["Applications"]
        content_height = h - self.settings["titlebar_height"]
        above = self.settings["visible_top_offset"]
        below = self.settings["visible_bottom_offset"]
        y = (content_height + above - below) // 2
        self.assertEqual(left, (w // 4, y))
        self.assertEqual(right, (3 * w // 4, y))
        self.assertEqual((w, h), (600, 300))
        self.assertEqual(content_height, 268)
        self.assertEqual(y, 117)  # 19 points above the previous row
        self.assertEqual(y - above, content_height - (y + below))
        self.assertIsNone(self.settings["arrange_by"])
        self.assertEqual(self.settings["scroll_position"], (0, 0))

    def test_background_matches_window_dimensions(self):
        header = Path(self.settings["background"]).read_bytes()[:24]
        self.assertEqual(header[:8], b"\x89PNG\r\n\x1a\n")
        self.assertEqual(header[12:16], b"IHDR")
        self.assertEqual(struct.unpack(">II", header[16:24]), self.settings["window_rect"][1])


if __name__ == "__main__":
    unittest.main()
