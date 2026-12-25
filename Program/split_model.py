"""Impact of every recipe on one reading, with the Lots and all other key layers held constant.

A linear model with the wafer as unit: level = Lot + effect of the recipe of each key layer + rest.
Every layer has a reference recipe with effect 0, so an effect is the change against that recipe.
Lots are taken out by comparing wafers inside their Lot only. Effects of two layers are added up.
Whether two recipes do more or less together than the sum is tested beside the model, so the
effects stay the same and a warning says where the sum does not hold.
"""
from itertools import permutations
from math import exp, lgamma, log, sqrt
from random import Random

from engine import lot_key
from split_compare import CHANCE, usual_reference
import split_table

LEAST_WAFERS = 3   # Of a recipe, before its effect is judged.
LEAST_PAIR = 2     # Wafers in each of the four combinations of two recipes and their references.
LEAST_FREE = 4     # Wafers beyond the numbers the model has to find.
ALL_ORDERS = 6     # Up to this many layers every order is tried for the contributions.
ORDERS = 400
SAME = 1e-8


def beta_share(x, a, b):
    """Regularised incomplete beta function by its continued fraction."""
    if x <= 0 or x >= 1:
        return float(x >= 1)
    if x > (a + 1) / (a + b + 2):
        return 1 - beta_share(1 - x, b, a)
    front = exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * log(x) + b * log(1 - x)) / a
    c, d = 1.0, 1 / (1 - (a + b) * x / (a + 1))
    total = d
    for m in range(1, 300):
        for part in (m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)), -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))):
            d, c = 1 / (1 + part * d), 1 + part / c
            total *= c * d
        if abs(c * d - 1) < 1e-13:
            break
    return front * total


def chance_of(t, free):
    """Two-sided chance of a t value."""
    return beta_share(free / (free + t * t), free / 2, .5)


def t_limit(free, chance=.05):
    low, high = 0, 1000
    for _ in range(80):
        middle = (low + high) / 2
        low, high = (middle, high) if chance_of(middle, free) > chance else (low, middle)
    return high


def within(values, lots):
    """Take the mean of its Lot from every value."""
    groups = {}
    for lot, value in zip(lots, values):
        groups.setdefault(lot, []).append(value)
    means = {lot: sum(own) / len(own) for lot, own in groups.items()}
    return [value - means[lot] for lot, value in zip(lots, values)]


class Fit:
    """Least squares from the products of the columns. Columns that repeat others are skipped."""

    def __init__(self, columns, target):
        product = lambda one, other: sum(a * b for a, b in zip(one, other))
        self.gram = [[product(one, other) for other in columns] for one in columns]
        self.side = [product(one, target) for one in columns]
        self.total = product(target, target)

    def steps(self, order):
        """Per column of the order what is left of it after the ones before, and its own coefficient."""
        kept, result = [], []
        for index in order:
            parts = []
            for other, own, diagonal, _ in kept:
                parts.append((self.gram[index][other] - sum(a * b for a, b in zip(parts, own))) / diagonal)
            left = self.gram[index][index] - sum(part * part for part in parts)
            if left <= SAME * max(self.gram[index][index], SAME):
                result.append((0, 0))
                continue
            diagonal = sqrt(left)
            turned = (self.side[index] - sum(part * row[3] for part, row in zip(parts, kept))) / diagonal
            kept.append((index, parts, diagonal, turned))
            result.append((left, turned / diagonal))
        return result

    def explained(self, order):
        return sum(left * value * value for left, value in self.steps(order))


def holm(entries, chance=CHANCE):
    """Correct the raw chances of entries that are read together. The smallest counts once for each of them, the next for one less."""
    floor, tested = 0, sorted((entry for entry in entries if "raw" in entry), key=lambda entry: entry["raw"])
    for turn, entry in enumerate(tested):
        entry["chance"] = floor = min(1, max(floor, entry["raw"] * (len(tested) - turn)))
        entry["result"] = ("higher" if entry["effect"] > 0 else "lower") if floor < chance else "unclear"


def interactions(rows, keys, columns, levels, name):
    """Pairs of recipes of two layers whose joint effect is not the sum: [{raw, alone, together, ...}], and the number of pairs that cannot be tested."""
    lots, everything = [row[0] for row in rows], list(range(len(keys)))
    inner, target, found, blind = [within(column, lots) for column in columns], within(levels, lots), [], 0
    for first in everything:
        for second in everything[first + 1:]:
            if keys[first][0] == keys[second][0]:
                continue
            cells = {}
            for row, one, other in zip(rows, columns[first], columns[second]):
                # Only the wafers with one of the two recipes or their references tell about this pair.
                if (one or row[2].get(keys[first][0], "").casefold() == name[keys[first][0]]) and (
                        other or row[2].get(keys[second][0], "").casefold() == name[keys[second][0]]):
                    cells[one, other] = cells.get((one, other), 0) + 1
            both = within([one * other for one, other in zip(columns[first], columns[second])], lots)
            fit = Fit([*inner, both], target)
            steps, new = fit.steps([*everything, len(keys)]), len(keys)
            free = len(rows) - len(set(lots)) - sum(left > 0 for left, _ in steps)
            left, extra = steps[-1]
            if len(cells) < 4 or min(cells.values()) < LEAST_PAIR or not left or free < LEAST_FREE:
                blind += 1
                continue
            alone = [fit.steps([*(other for other in everything if other != own), new, own])[-1][1] for own in (first, second)]
            rest = max(0.0, fit.total - fit.explained([*everything, new]))
            error = sqrt((rest if rest > 1e-12 * max(fit.total, 1e-300) else 0) / free / left)
            found.append({"pair": (first, second), "effect": extra, "alone": alone, "together": sum(alone) + extra, "wafers": int(cells[1.0, 1.0]),
                          "raw": chance_of(extra / error, free) if error else float(abs(extra) < 1e-12)})
    return found, blind


def contributions(fit, layers):
    """Share of the variation inside the Lots that each layer explains, averaged over the orders of adding them."""
    names, known = list(layers), {}

    def explained(chosen):
        key = frozenset(chosen)
        if key not in known:
            known[key] = fit.explained([index for name in names if name in key for index in layers[name]])
        return known[key]

    draw = Random(1)
    orders = list(permutations(names)) if len(names) <= ALL_ORDERS else [draw.sample(names, len(names)) for _ in range(ORDERS)]
    shares = dict.fromkeys(names, 0.0)
    for order in orders:
        before = 0
        for size, name in enumerate(order, 1):
            now = explained(order[:size])
            shares[name] += (now - before) / len(orders)
            before = now
    return {name: max(0.0, share / fit.total) if fit.total > 0 else 0.0 for name, share in shares.items()}


def impact(tables, wafers, references=None, pairs=False):
    """tables as stored, wafers as [{lot, wafer, level}]. references: {layer in lower case: recipe}.

    pairs: also look for two recipes that do more or less together than the sum of their effects.
    """
    names, spelling, references = {}, {}, references or {}
    for lot, layers in tables.items():
        names[lot] = {row["name"].casefold(): row["values"] for row in layers if any(row["values"])}
        for row in layers:
            spelling.setdefault(row["name"].casefold(), row["name"])
    rows, unknown = [], 0
    for row in wafers:
        lot, wafer = lot_key(row["lot"]), int(row["wafer"])
        if row["level"] is None or not names.get(lot):
            continue
        # A layer that a Lot does not have is the same for all its wafers. A single empty cell is not known.
        recipes = {layer: values[wafer - 1] for layer, values in names[lot].items()}
        if not all(recipes.values()):
            unknown += 1
            continue
        rows.append((lot, float(row["level"]), recipes))
    lots, levels = [row[0] for row in rows], [row[1] for row in rows]
    groups = {}
    for _, _, recipes in rows:
        for layer, recipe in recipes.items():
            own = groups.setdefault(layer, {}).setdefault(recipe.casefold(), [])
            own.append(recipe)
    # The reference is chosen from all wafers, as in split_compare, also from those without a reading.
    size = {}
    for row in wafers:
        for layer, values in names.get(lot_key(row["lot"]), {}).items():
            recipe = values[int(row["wafer"]) - 1].casefold()
            size.setdefault(layer, {}).setdefault(recipe, []).append(row)
    keys, columns, layers, base, single = [], [], {}, {}, []
    for layer, found in groups.items():
        if len(found) < 2:
            single.append(spelling[layer])
            continue
        base[layer] = usual_reference({recipe: size[layer][recipe] for recipe in found}, references.get(layer))
        for recipe in found:
            if recipe != base[layer]:
                layers.setdefault(layer, []).append(len(keys))
                keys.append((layer, recipe))
                columns.append([float(row[2].get(layer, "").casefold() == recipe) for row in rows])
    result = {"used": len(rows), "unknown": unknown, "single": single, "effects": [], "layers": [], "chance": CHANCE}
    if not keys:
        return result
    fit = Fit([within(column, lots) for column in columns], within(levels, lots))
    everything = list(range(len(keys)))
    steps = fit.steps(everything)
    free = len(rows) - len(set(lots)) - sum(left > 0 for left, _ in steps)
    result["free"] = free
    if free < LEAST_FREE:
        return result
    rest = max(0.0, fit.total - fit.explained(everything))
    if rest < 1e-12 * max(fit.total, 1e-300):
        rest = 0.0
    spread, limit = sqrt(rest / free), t_limit(free)
    tested, errors, typical = [], [], sum(levels) / len(levels)
    for index, (layer, recipe) in enumerate(keys):
        others = [other for other in everything if other != index]
        left, value = fit.steps([*others, index])[-1]
        entry = {"layer": spelling[layer], "recipe": groups[layer][recipe][0], "reference": groups[layer][base[layer]][0],
                 "wafers": len(groups[layer][recipe])}
        result["effects"].append(entry)
        if not left:
            # Leaving out one other recipe makes it separable, so these two always change together.
            entry["with"] = sorted({spelling[keys[other][0]] for other in others
                                    if fit.steps([*(own for own in others if own != other), index])[-1][0]})
            entry["result"] = "not-separable"
            continue
        error = spread / sqrt(left)
        entry.update(effect=value, low=value - limit * error, high=value + limit * error)
        typical -= value * sum(columns[index]) / len(rows)
        if entry["wafers"] < LEAST_WAFERS:
            entry["result"] = "few-wafers"
            continue
        entry["raw"] = chance_of(value / error, free) if error else float(abs(value) < 1e-12)
        tested.append(entry)
        errors.append(error)
    holm(tested)
    if tested:
        # The effect that is found in four of five cases, when it has to pass as the first of all of them.
        found = t_limit(free, CHANCE / len(tested)) + t_limit(free, .4)
        for entry, error in zip(tested, errors):
            entry["reach"] = found * error
    if pairs:
        both, result["untested"] = interactions(rows, keys, columns, levels, base)
        named = lambda index: {"layer": spelling[keys[index][0]], "recipe": groups[keys[index][0]][keys[index][1]][0],
                               "reference": groups[keys[index][0]][base[keys[index][0]]][0]}
        for entry in both:
            entry["pair"] = [named(index) for index in entry["pair"]]
        holm(both)
        result["interactions"] = sorted(both, key=lambda entry: entry["raw"])
    result["effects"].sort(key=lambda entry: -abs(entry.get("effect", 0)))
    shares = contributions(fit, layers)
    result["layers"] = sorted(([spelling[layer], share] for layer, share in shares.items()), key=lambda row: -row[1])
    # base: the expected level with every reference recipe, spread: wafer to wafer without any difference in recipe.
    result.update(base=typical, spread=spread)
    return result


def report(folder, data):
    return impact(split_table.load(folder), data["wafers"], data.get("references"), pairs=True)
