# Reproduce with the isolated Docker command in README.md alongside benchmark.py.
# mismatch; original input 500; expected 350; observed {"kind":"value","value":425}
import unittest
from benchmark import postage_faulty


class Regression(unittest.TestCase):
    def test_postage_faulty(self):
        self.assertEqual(postage_faulty(500), 350)


if __name__ == "__main__":
    unittest.main()
