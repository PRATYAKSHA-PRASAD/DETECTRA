"""Night Depot dispatch benchmarks. All inputs are integers from 0 to 100000.

The three *_faulty implementations are deliberately incorrect test subjects.
The docstrings specify the intended behavior, including on those subjects.
"""


def cartons(items: int) -> int:
    """Cartons required, each holding 12 items. No empty carton is needed.

    Examples:
        0 -> 0
        12 -> 1
        13 -> 2
    """
    return (items + 11) // 12


def cartons_faulty(items: int) -> int:
    """Deliberate fault: exact multiples. Each carton holds 12 items.

    Examples:
        0 -> 0
        12 -> 1
        13 -> 2
    """
    return items // 12 + 1 if items else 0


def postage(grams: int) -> int:
    """Charge 350 cents through 500 grams, then 75 per started extra 500 grams.

    Examples:
        500 -> 350
        501 -> 425
        1001 -> 500
    """
    additional_units = (max(grams - 500, 0) + 499) // 500
    return 350 + 75 * additional_units


def postage_faulty(grams: int) -> int:
    """Deliberate fault at 500 g. Charge 350 through 500, then 75 per started 500.

    Examples:
        500 -> 350
        501 -> 425
        1001 -> 500
    """
    if grams < 500:
        return 350
    return 350 + 75 * max(1, (grams - 1) // 500)


def checkout(cents: int) -> int:
    """Apply a ten percent discount rounded down starting at 5000 cents.

    Examples:
        4999 -> 4999
        5000 -> 4500
        5001 -> 4501
    """
    return cents - cents // 10 if cents >= 5000 else cents


def checkout_faulty(cents: int) -> int:
    """Deliberate fault at threshold. Discount ten percent rounded down from 5000.

    Examples:
        4999 -> 4999
        5000 -> 4500
        5001 -> 4501
    """
    return cents - cents // 10 if cents > 5000 else cents
