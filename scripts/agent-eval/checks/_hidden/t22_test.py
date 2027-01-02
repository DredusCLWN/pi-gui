import unittest

from inventory import apply_bulk_discount, total_in_stock


class HiddenInventoryTest(unittest.TestCase):
    def test_in_stock_positive_stock_only(self):
        items = [
            {"name": "a", "price": 3.0, "stock": 1},
            {"name": "b", "price": 5.0, "stock": 0},
            {"name": "c", "price": 7.0, "stock": 2},
        ]
        self.assertEqual(total_in_stock(items), 10.0)

    def test_empty(self):
        self.assertEqual(total_in_stock([]), 0)

    def test_missing_stock_counts_as_zero(self):
        self.assertEqual(total_in_stock([{"price": 4.0}]), 0)

    def test_discount_boundary(self):
        self.assertEqual(apply_bulk_discount(200.0, 4), 200.0)
        self.assertEqual(apply_bulk_discount(200.0, 5), 190.0)


if __name__ == "__main__":
    unittest.main()
