"""Forecast the next mention rate for the same measured merchant, prompt and setting."""
from __future__ import annotations
from fractions import Fraction
from statistics import mean


def repeat_probability(mentions: int, scorable: int, prior: float | Fraction) -> float | Fraction:
    """Use two prior pseudo-answers. With no scorable exact history use the prior."""
    if type(mentions) is not int or type(scorable) is not int or not 0 <= mentions <= scorable:
        raise ValueError("Exact-prompt counts must be integers with 0 <= mentions <= scorable")
    if type(prior) not in (float, int, Fraction) or not 0 <= prior <= 1:
        raise ValueError("Prior must be a probability in [0, 1]")
    return (mentions + 2 * prior) / (scorable + 2)


def intent_prior(history: list[tuple[str, str, int, int]], question: str, intent: str) -> Fraction:
    """Build a venue-specific prior from (question ID, intent, mentions, scorable) rows.

    Supply one row per distinct earlier question. Use the same stable ID for identical
    prompt text. Each contributing question has equal weight regardless of run count.
    """
    seen = set()
    overall, same_intent = [], []
    for key, category, mentions, scorable in history:
        if key in seen:
            raise ValueError("Use one historical row per distinct question")
        seen.add(key)
        if type(mentions) is not int or type(scorable) is not int or not 0 <= mentions <= scorable:
            raise ValueError("Invalid historical counts")
        if key != question and scorable:
            rate = Fraction(mentions, scorable)
            overall.append(rate)
            if category == intent:
                same_intent.append(rate)
    if not overall:
        raise ValueError("Prior needs at least one other scorable historical question")
    return mean([mean(overall), *same_intent])
