"""Exercise the exact SQL used by the Rust delivery store on SQLite.
Native Rust integration tests remain required in GitHub Actions.
"""
import pathlib
import re
import sqlite3
import unittest

SOURCE = (pathlib.Path(__file__).resolve().parents[1] / "src-tauri/src/delivery.rs").read_text()


def statement(prefix):
    match = re.search(r'"(' + re.escape(prefix) + r'[^"\n]*)"', SOURCE)
    if not match:
        raise AssertionError(f"Missing SQL: {prefix}")
    return match.group(1)


class DeliveryRecoverySQL(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript(statement("CREATE TABLE IF NOT EXISTS deliveries"))
        self.db.execute(statement("INSERT INTO deliveries"), ("mid", "a", "host", 100, b"message"))
        for _ in range(2):
            columns = {r[1] for r in self.db.execute("PRAGMA table_info(deliveries)")}
            for col in ("attempts", "retry_after"):
                if col not in columns:
                    self.db.executescript(statement(f"ALTER TABLE deliveries ADD COLUMN {col}"))

    def finish(self, state):
        return self.db.execute(statement("UPDATE deliveries SET state=?2"), ("mid", state)).rowcount

    def test_existing_record_and_raw_content_survive_additive_migration(self):
        self.assertEqual(self.db.execute("SELECT id,state,raw,attempts,retry_after FROM deliveries").fetchone(),
                         ("mid", "sending", b"message", 0, 0))

    def test_only_accepted_copy_can_be_retried_and_only_for_original_endpoint(self):
        query = statement("SELECT raw FROM deliveries")
        self.assertIsNone(self.db.execute(query, ("mid", "a", "host")).fetchone())
        self.assertEqual(self.finish("copied"), 0)
        self.assertEqual(self.finish("accepted"), 1)
        self.assertEqual(self.db.execute(query, ("mid", "a", "host")).fetchone(), (b"message",))
        self.assertIsNone(self.db.execute(query, ("mid", "b", "host")).fetchone())
        self.assertIsNone(self.db.execute(query, ("mid", "a", "other")).fetchone())
        self.assertEqual(self.finish("copied"), 1)
        self.assertEqual(self.finish("accepted"), 0)
        self.assertIsNone(self.db.execute("SELECT raw FROM deliveries").fetchone()[0])

    def test_retry_backoff_is_persisted_and_capped(self):
        self.finish("accepted")
        pending = statement("SELECT id FROM deliveries")
        retry = statement("UPDATE deliveries SET retry_after")
        self.assertEqual(self.db.execute(pending, ("a", "host", 940, 1000)).fetchall(), [("mid",)])
        self.db.execute(retry, ("mid", "a", 1000))
        self.assertEqual(self.db.execute(pending, ("a", "host", 940, 1000)).fetchall(), [])
        self.assertEqual(self.db.execute("SELECT retry_after,attempts FROM deliveries").fetchone(), (1060, 1))
        for _ in range(12):
            self.db.execute(retry, ("mid", "a", 1000))
        self.assertEqual(self.db.execute("SELECT retry_after,attempts FROM deliveries").fetchone(), (4600, 10))

    def test_immediate_copy_can_be_scheduled_before_background_age_gate(self):
        query = statement("SELECT raw FROM deliveries")
        pending = statement("SELECT id FROM deliveries")
        retry = statement("UPDATE deliveries SET retry_after")
        self.assertEqual(self.finish("accepted"), 1)
        self.assertEqual(self.db.execute(pending, ("a", "host", 40, 100)).fetchall(), [])
        self.assertEqual(self.db.execute(query, ("mid", "a", "host")).fetchone(), (b"message",))
        self.db.execute(retry, ("mid", "a", 100))
        self.assertEqual(self.db.execute("SELECT retry_after,attempts FROM deliveries").fetchone(), (160, 1))
        # Failure retains the raw accepted record; confirmation clears it, never resends SMTP.
        self.assertEqual(self.db.execute(query, ("mid", "a", "host")).fetchone(), (b"message",))
        self.assertEqual(self.finish("copied"), 1)
        self.assertIsNone(self.db.execute(query, ("mid", "a", "host")).fetchone())

    def test_interrupted_smtp_stays_uncertain_and_requires_scoped_discard(self):
        self.db.execute(statement("UPDATE deliveries SET state='uncertain'"))
        self.assertEqual(self.finish("accepted"), 0)
        self.assertIsNone(self.db.execute(statement("SELECT raw FROM deliveries"), ("mid", "a", "host")).fetchone())
        discard = statement("DELETE FROM deliveries WHERE account=?1")
        self.assertEqual(self.db.execute(discard, ("b", "mid")).rowcount, 0)
        self.assertEqual(self.db.execute(discard, ("a", "mid")).rowcount, 1)


if __name__ == "__main__":
    unittest.main()
