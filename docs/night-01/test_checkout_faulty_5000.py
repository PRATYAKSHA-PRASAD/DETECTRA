# Reproduce with the isolated Docker command in README.md alongside benchmark.py.
# mismatch; original input 5000; expected 4500; observed {"kind":"value","value":5000}
import unittest
from benchmark import checkout_faulty


class Regression(unittest.TestCase):
    def test_checkout_faulty(self):
        self.assertEqual(checkout_faulty(5000), 4500)


if __name__ == "__main__":
    unittest.main()
