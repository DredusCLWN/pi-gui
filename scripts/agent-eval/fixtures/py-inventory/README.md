# Inventory

`total_in_stock(items)` returns the sum of `price` for every item that is in stock
(`stock > 0`). Items with zero stock are never counted.

`apply_bulk_discount(total, units)` applies 5% off for five or more units.

Run the tests with:

    python -m unittest discover -s . -p "test_*.py"
