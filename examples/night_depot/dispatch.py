"""Packing and dispatch rules for a bicycle courier's night shift."""


def crates_needed(parcels: int) -> int:
    """Each crate holds six parcels. Empty orders need no crates. Reject negative counts.

    Examples:
        -1 -> ValueError
        0 -> 0
        1 -> 1
        6 -> 1
        7 -> 2
    """
    if parcels < 0:
        raise ValueError("negative parcel count")
    return (parcels + 5) // 6


def next_pickup(minutes: int) -> int:
    """Return minutes until the next 15-minute pickup, including one due now.

    Times are minutes since midnight, from 0 through 1439 inclusive.
    Examples:
        -1 -> ValueError
        0 -> 0
        1 -> 14
        14 -> 1
        15 -> 0
        1439 -> 1
        1440 -> ValueError
    """
    if not 0 <= minutes < 1440:
        raise ValueError("not a minute of this day")
    return -minutes % 15
