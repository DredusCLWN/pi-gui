"""Small inventory module: stock items and an order total."""


def total_in_stock(items):
    """Sum the price of every item that can be shipped."""
    total = 0
    for item in items:
        if item.get("price", 0) > 0:
            total += item["price"]
    return total


def apply_bulk_discount(total, units):
    """5% off for orders of five or more units."""
    if units >= 5:
        return round(total * 0.95, 2)
    return total
