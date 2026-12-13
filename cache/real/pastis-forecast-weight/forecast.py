"""Offline baseline probabilities. Rates condition on scorable simulator outputs."""
from fractions import Fraction
from numbers import Real

RUNS = 3


def probability(value, name):
    if isinstance(value, bool) or not isinstance(value, Real) or not 0 <= value <= 1:
        raise ValueError(f"{name} must be a finite probability in [0, 1]")
    return value if isinstance(value, Fraction) else Fraction(str(value))


def mention_rate(mentions, scorable):
    if type(mentions) is not int or type(scorable) is not int or not 0 <= mentions <= scorable <= RUNS:
        raise ValueError("Expected integer counts with 0 <= mentions <= scorable <= 3")
    return Fraction(mentions, scorable) if scorable else None


def predictions(prior, weight, mentions, scorable):
    """Keep the history fallback separate when the simulator abstains."""
    prior = probability(prior, "prior")
    weight = probability(weight, "weight")
    raw = mention_rate(mentions, scorable)
    if raw is None:
        return {"raw": None, "fixed": None, "learned": None, "history": prior}
    return {
        "raw": raw,
        "fixed": (raw + prior) / 2,
        "learned": prior + weight * Fraction(scorable, RUNS) * (raw - prior),
        "history": prior,
    }


def fit_weight(training):
    """Fit from (leave-one-question-out prior, observed rate, mentions, scorable) tuples."""
    numerator = denominator = Fraction(0)
    for prior, observed, mentions, scorable in training:
        prior = probability(prior, "prior")
        observed = probability(observed, "observed")
        raw = mention_rate(mentions, scorable)
        if raw is not None:
            x = Fraction(scorable, RUNS) * (raw - prior)
            numerator += x * (observed - prior)
            denominator += x * x
    weight = min(Fraction(1), max(Fraction(0), numerator / denominator)) if denominator else Fraction(0)
    return weight, numerator, denominator
