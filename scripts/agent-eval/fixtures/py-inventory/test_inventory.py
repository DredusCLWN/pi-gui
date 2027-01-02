import unittest

from inventory import apply_bulk_discount, total_in_stock


class InventoryTest(unittest.TestCase):
    def test_total_by_status(self):
        items = [
            {"name": "pen", "price": 2.5, "stock": 4},
            {"name": "book", "price": 10.0, "stock": 1},
        ]
        self.assertEqual(total_in_stock(items), 12.5)

    def test_total_filters_out_of_stock(self):
        items = [
            {"name": "pen", "price": 2.5, "stock": 4},
            {"name": "book", "price": 10.0, "stock": 0},
        ]
        self.assertEqual(total_in_stock(items), 2.5)

    def test_bulk_discount(self):
        self.assertEqual(apply_bulk_discount(100.0, 5), 95.0)
        self.assertEqual(apply_bulk_discount(100.0, 4), 100.0)


if __name__ == "__main__":
    unittest.main()
