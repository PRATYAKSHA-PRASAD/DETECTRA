def cartons_faulty(items: int) -> int:
    return (items + 11) // 12


def postage_faulty(grams: int) -> int:
    return 350 if grams <= 500 else 350 + 75 * ((grams - 1) // 500)


def checkout_faulty(cents: int) -> int:
    return cents - cents // 10 if cents >= 5000 else cents
