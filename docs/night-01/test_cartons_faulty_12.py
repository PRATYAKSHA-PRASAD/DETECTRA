# Reproduce with the isolated Docker command in README.md alongside benchmark.py.
# mismatch; original input 12; expected 1; observed {"kind":"value","value":2}
import unittest
from benchmark import cartons_faulty


class Regression(unittest.TestCase):
    def test_cartons_faulty(self):
        self.assertEqual(cartons_faulty(12), 1)


if __name__ == "__main__":
    unittest.main()
