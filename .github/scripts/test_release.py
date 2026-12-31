import unittest

from release import plan


class Plan(unittest.TestCase):
    def check(self, tags, channel, expected, head=(), **options):
        result = plan(tags, head, channel, **options)
        self.assertEqual((result["version"], result["previous"], result["skip"]), expected)

    def test_versions_never_go_back(self):
        self.check([], "stable", ("0.0.1", "", "false"))
        self.check(["0.0.9", "0.0.10"], "stable", ("0.0.11", "0.0.10", "false"))
        self.check(["0.0.1", "0.1.0-beta.1"], "stable", ("0.1.0", "0.0.1", "false"))
        self.check(["0.0.1", "0.0.2-beta.9", "0.0.2-beta.10"], "beta", ("0.0.2-beta.11", "0.0.2-beta.10", "false"))
        self.check(["0.1.4", "not-a-version"], "stable", ("0.2.0", "0.1.4", "false"), bump="minor")

    def test_a_released_commit_is_skipped_unless_the_bump_is_explicit(self):
        self.check(["0.0.1"], "stable", ("0.0.2", "0.0.1", "true"), head=["0.0.1"])
        self.check(["0.0.1"], "stable", ("1.0.0", "0.0.1", "false"), head=["0.0.1"], bump="major")
        self.check(["0.0.1-beta.1"], "stable", ("0.0.1", "", "false"), head=["0.0.1-beta.1"])


if __name__ == "__main__":
    unittest.main()
