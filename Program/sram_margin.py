"""Read SNM and write trip of a 6T cell from the WAT of its PU, PG and PD.

Every device is set by its own Vt, Idsat and, when measured, Ioff. Between them runs one equation for all regions
(charge at the source minus charge at the drain) with velocity saturation:

    I = B/2 (qs - qd)(qs + qd) / (1 + (qs - qd)/EcL),   q(v) = f ln(1 + exp(v / f)),   f = 2 S / ln 10

qs = q(Vgs - Vt), and qd = q(Vgs - Vt - Vds), not below its value at velocity saturation. Far above Vt and with a large
EcL this is the square law. Far below Vt the current falls by one decade every S (the subthreshold swing).
B follows from Idsat, and S from Ioff.

Left and right devices are the same in this WAT, so the cell is symmetric. The results are those of the typical cell at
the place of the test key. The mismatch of single cells, which sets the first fail bits, is not in this data.
"""
from collections import namedtuple
from functools import lru_cache
from math import exp, inf, log, log1p

Mos = namedtuple("Mos", "vt idsat ioff", defaults=(None,))    # V, uA, uA, all positive.
# wat: Vgs = Vds of Idsat. vdd: supply of the cell. nsat, psat: EcL in V. swing: mV/decade for a device without Ioff.
Model = namedtuple("Model", "wat vdd nsat psat swing", defaults=(0.9, 0.9, 0.3, 0.6, 90.0))
SWINGS = 60.0, 140.0  # No device at room temperature is below 60. Above 140 the Ioff is not the channel of the device.
POINTS = 160
DECADE = log(10)


def charge(volts, smooth):
    ratio = volts / smooth
    return volts if ratio > 40 else smooth * exp(ratio) if ratio < -40 else smooth * log1p(exp(ratio))


class Device:
    def __init__(self, mos, wat, limit, swing):
        self.vt, self.k = mos.vt, 0.0 if limit == inf else 1 / limit
        self.swing, self.source = swing, "default"
        if mos.ioff:
            found = self.fitted(mos.ioff / mos.idsat, wat)
            self.source = "Ioff" if found else "refused"
            self.swing = found or swing
        self.smooth, self.gain = 2 * self.swing / 1000 / DECADE, 1.0
        self.gain = mos.idsat / self.current(wat, wat)

    def fitted(self, share, wat):
        """The swing in mV/decade at which the current at Vgs = 0 is this share of Idsat."""
        def off(swing):
            self.smooth, self.gain = 2 * swing / 1000 / DECADE, 1.0
            return self.current(0, wat) / self.current(wat, wat)

        low, high = SWINGS
        if not off(low) <= share <= off(high):
            return None
        for _ in range(40):
            middle = (low + high) / 2
            low, high = (middle, high) if off(middle) < share else (low, middle)
        return (low + high) / 2

    def gate(self, vgs):
        """What the gate alone decides: the charge at the source and the lowest charge at the drain."""
        source = charge(vgs - self.vt, self.smooth)
        return vgs - self.vt, source, self.k * source * source / (1 + self.k * source)

    def flow(self, gate, vds):
        """Current for Vds >= 0."""
        over, source, least = gate
        drain = max(least, charge(over - vds, self.smooth))
        return self.gain / 2 * (source - drain) * (source + drain) / (1 + self.k * (source - drain))

    def current(self, vgs, vds):
        return self.flow(self.gate(vgs), vds)


def root(function, low, high, places=1e-7):
    """Zero of a falling function that is above 0 at low and below 0 at high."""
    first, last = function(low), function(high)
    if first <= 0:
        return low
    if last >= 0:
        return high
    side = 0
    for _ in range(60):
        middle = (low * last - high * first) / (last - first)
        value = function(middle)
        if abs(value) < 1e-12 or high - low < places:
            return middle
        if value > 0:
            if middle - low < places and side == 1:
                return middle
            low, first = middle, value
            if side == 1:
                last /= 2
            side = 1
        else:
            if high - middle < places and side == -1:
                return middle
            high, last = middle, value
            if side == -1:
                first /= 2
            side = -1
    return (low + high) / 2


class Cell:
    def __init__(self, pu, pg, pd, model):
        self.vdd = model.vdd
        self.pu = Device(pu, model.wat, model.psat, model.swing)
        self.pg = Device(pg, model.wat, model.nsat, model.swing)
        self.pd = Device(pd, model.wat, model.nsat, model.swing)

    def output(self, volts, access):
        """Output of one inverter. With access its pass gate is on and its bit line stays at VDD."""
        vdd, pu, pg, pd = self.vdd, self.pu, self.pg, self.pd
        up, down = pu.gate(vdd - volts), pd.gate(volts)

        def rising(out):
            return pu.flow(up, vdd - out) - pd.flow(down, out) + (pg.current(vdd - out, vdd - out) if access else 0)

        return root(rising, 0.0, vdd)

    def curve(self, access, points=POINTS):
        return [self.output(self.vdd * i / points, access) for i in range(points + 1)]


def reader(curve, vdd):
    """The curve between its points."""
    points = len(curve) - 1

    def read(volts):
        place = min(max(volts / vdd, 0), 1) * points
        left = min(int(place), points - 1)
        return curve[left] + (curve[left + 1] - curve[left]) * (place - left)
    return read


def square(curve, vdd):
    """Side of the largest square in one eye of the butterfly, and its lower left corner (V). (0, corner) without an eye.

    Both eyes are alike, because both inverters are. The lower left corner lies on the mirrored curve, x = f(y), and the
    upper right corner on the curve itself, y = f(x). Where the curves do not enclose an eye, no square is larger than 0.
    """
    read = reader(curve, vdd)
    middle = root(lambda x: read(x) - x, 0.0, vdd)

    def side(low):
        left = read(low)
        # At most up to the crossing: past it the square would lie outside of this eye.
        return root(lambda size: read(left + size) - low - size, 0.0, vdd) if left < low else 0.0

    steps = len(curve) - 1
    lows = [middle + (vdd - middle) * i / steps for i in range(steps + 1)]
    best = max(range(steps + 1), key=lambda i: side(lows[i]))
    low, high = lows[max(best - 1, 0)], lows[min(best + 1, steps)]
    for _ in range(30):  # The side has one maximum between the neighbours.
        one, other = low + (high - low) * .382, low + (high - low) * .618
        low, high = (one, high) if side(one) < side(other) else (low, other)
    place = max(lows[best], (low + high) / 2, key=side)
    return side(place), (read(place), place)


def write_trip(cell, curve):
    """Bit line voltage at which the cell flips when it falls from VDD, with the word line and the other bit line at VDD.

    For every voltage of the falling node the bit line that holds it there is solved. The lowest of them is the last one
    with a stable state. Below 0 V the cell needs a negative bit line. None: it does not flip above -VDD/2.
    """
    vdd, read = cell.vdd, reader(curve, cell.vdd)
    middle, lowest = root(lambda x: read(x) - x, 0.0, vdd), -vdd / 2

    def holds(node):
        other = read(node)
        left = cell.pu.current(vdd - other, vdd - node) - cell.pd.current(other, node)
        if left <= 0:
            return node
        # The pass gate takes more current as the bit line falls.
        return node - root(lambda down: left - cell.pg.current(vdd - node + down, down), 0.0, node - lowest)

    steps = 60
    nodes = [middle + (vdd - middle) * i / steps for i in range(1, steps + 1)]
    lines = [holds(node) for node in nodes]
    best = min(range(steps), key=lines.__getitem__)
    low, high = nodes[max(best - 1, 0)], nodes[min(best + 1, steps - 1)]
    for _ in range(18):
        one, other = low + (high - low) * .382, low + (high - low) * .618
        low, high = (one, high) if holds(one) > holds(other) else (low, other)
    trip = min(lines[best], holds((low + high) / 2))
    return None if trip <= lowest + 1e-4 else trip


@lru_cache(maxsize=65536)
def margins(pu, pg, pd, model):
    """Results of one cell in mV. An rsnm of 0 is a cell that loses its data when it is read."""
    cell = Cell(pu, pg, pd, model)
    curve = cell.curve(True)
    trip = write_trip(cell, curve)
    on = [device.current(model.vdd, model.vdd) for device in (cell.pu, cell.pg, cell.pd)]
    return {"rsnm": 1000 * square(curve, model.vdd)[0], "trip": None if trip is None else 1000 * trip,
            "cr": on[2] / on[1], "pr": on[1] / on[0],
            "swing": [[device.swing, device.source] for device in (cell.pu, cell.pg, cell.pd)]}


def butterfly(pu, pg, pd, model):
    """The curves of the read and the hold butterfly with their squares, for a drawing."""
    cell, result = Cell(pu, pg, pd, model), {}
    for name, access in (("read", True), ("hold", False)):
        curve = cell.curve(access)
        side, corner = square(curve, model.vdd)
        result[name] = {"curve": curve, "side": side, "corner": corner}
    return result


CHANGES = (("Vt +10 mV", lambda mos: mos._replace(vt=mos.vt + .01)), ("Idsat +5%", lambda mos: mos._replace(idsat=mos.idsat * 1.05)))


def sensitivity(cell, model):
    """What one change of one device does to both results: [device, change, rsnm, trip] in mV."""
    base, rows = margins(*cell, model), []
    for place, device in enumerate(("PU", "PG", "PD")):
        for text, change in CHANGES:
            # Ioff is dropped so that the swing stays: a new Vt with the old Ioff would mean another device.
            fixed = [mos._replace(ioff=None) for mos in cell]
            swings = [value for value, _ in base["swing"]]
            before, after = (_with_swings(devices, swings, model) for devices in (fixed, [*fixed[:place], change(fixed[place]), *fixed[place + 1:]]))
            rows.append([device, text, after[0] - before[0], None if None in (after[1], before[1]) else after[1] - before[1]])
    return rows


def _with_swings(cell, swings, model):
    made = Cell(*cell, model)
    for device, mos, swing, limit in zip((made.pu, made.pg, made.pd), cell, swings, (model.psat, model.nsat, model.nsat)):
        device.__init__(mos, model.wat, limit, swing)
    curve = made.curve(True)
    trip = write_trip(made, curve)
    return 1000 * square(curve, model.vdd)[0], None if trip is None else 1000 * trip
