"""Calculate reliable daily schedule times using the geyser's wall clock.

While a preset timer runs, the geyser applies no schedule; when the timer ends (or is cancelled), its executor applies
the latest enabled entry for that day at or before that minute, or its defaults. The next event is then the timer's end.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
import json
from typing import Any

from .api import NotAGeyser

# The device clock may be this far from Home Assistant's before it counts as off, as in the Android app.
CLOCK_TOLERANCE = timedelta(minutes=2)
# How far `/data.presetTimer` may be from the device clock plus `/quickStatus.remaining` and still be the same timer.
# `remaining` is whole minutes rounded down (1 under a minute), so the two agree within a minute.
TIMER_TOLERANCE = timedelta(minutes=2)
# The firmware's settings when no entry applies on the day: heating off (target 0), gas, no switch-over.
DEFAULT_TARGET = 0.0
DEFAULT_SOURCE = 1


def parse_schedules(body: bytes) -> list[dict[str, Any]]:
    try:
        raw = json.loads(body)
    except ValueError:
        raise NotAGeyser("invalid schedules") from None
    if not isinstance(raw, list) or any(not isinstance(item, dict) for item in raw):
        raise NotAGeyser("invalid schedules")
    return raw


@dataclass(frozen=True, slots=True)
class NextEvent:
    """When the next schedule starts and what it sets. A field is None when the entry does not name it.

    `weekdays` is the entry's seven day flags, Sunday first (the firmware's bit order; the JSON order is unverified, as
    in the Android app). The geyser runs an entry on its flagged days whether or not it says it repeats.

    `timer_end` marks a running timer's end: what applies then is the latest entry at or before it that day, or the
    firmware's defaults, which have no `weekdays`.
    """

    at: datetime
    target: float | None
    source_code: int | None = None
    switch_over: bool | None = None
    weekdays: tuple[bool, ...] | None = None
    timer_end: bool = False


def _variable(schedule: dict[str, Any], name: str) -> float | None:
    """A `targetVariables` value; None when it is missing or not a number."""
    variables = schedule.get("targetVariables")
    if not isinstance(variables, list):
        return None
    for variable in variables:
        if isinstance(variable, dict) and variable.get("targetVariableId") == name:
            value = variable.get("value")
            return float(value) if isinstance(value, int | float) and not isinstance(value, bool) else None
    return None


def scheduled_target(schedule: dict[str, Any]) -> float | None:
    """The entry's `temperatureTarget` in °C; 0 turns heating off."""
    return _variable(schedule, "temperatureTarget")


def _event(at: datetime, schedule: dict[str, Any], *, timer_end: bool = False) -> NextEvent:
    source = _variable(schedule, "source")
    switch_over = _variable(schedule, "switchOver")
    days = schedule.get("weekdays")
    return NextEvent(
        at=at,
        target=scheduled_target(schedule),
        source_code=int(source) if source is not None and source.is_integer() else None,
        switch_over={0.0: False, 1.0: True}.get(switch_over) if switch_over is not None else None,
        weekdays=tuple(days) if isinstance(days, list) else None,
        timer_end=timer_end,
    )


def device_wall_clock(device_clock: int) -> datetime | None:
    """The geyser's `now`: its local wall time written as if it were UTC, so read without a zone. None if unsent (0)."""
    if device_clock <= 0:
        return None
    try:
        return datetime.fromtimestamp(device_clock, UTC).replace(tzinfo=None)
    except ValueError, OSError, OverflowError:
        return None


def clock_off(device_clock: int, now: datetime) -> bool | None:
    """Whether the device clock is over `CLOCK_TOLERANCE` from `now`, Home Assistant's local time; None if unsent."""
    device_now = device_wall_clock(device_clock)
    return None if device_now is None else abs(device_now - now.replace(tzinfo=None)) > CLOCK_TOLERANCE


def preset_end(preset_timer: int | None, remaining: int, device_clock: int) -> datetime | None:
    """`/data.presetTimer` as the running timer's end on the device's wall clock, only when it agrees with the device
    clock plus `remaining` minutes; None when it is missing, 0, over `TIMER_TOLERANCE` off, or there is no timer."""
    device_now = device_wall_clock(device_clock)
    if remaining <= 0 or device_now is None or preset_timer is None:
        return None
    exact = device_wall_clock(preset_timer)
    estimate = device_now + timedelta(minutes=remaining)
    return exact if exact is not None and abs(exact - estimate) <= TIMER_TOLERANCE else None


def _entries(schedules: list[dict[str, Any]]) -> list[tuple[time, list[bool], dict[str, Any]]] | None:
    """The enabled entries with their start and day flags; None unless every enabled entry can be interpreted."""
    entries = []
    for schedule in schedules:
        enabled = schedule.get("isEnabled")
        if type(enabled) is not bool:
            return None
        if not enabled:
            continue
        days = schedule.get("weekdays")
        if not isinstance(days, list) or len(days) != 7 or any(type(day) is not bool for day in days):
            return None
        try:
            start = time.fromisoformat(schedule["start"])
            if start.tzinfo is not None:
                return None
        except KeyError, TypeError, ValueError:
            return None
        entries.append((start, days, schedule))
    return entries


def _runs_on(days: list[bool], day: date) -> bool:
    """The firmware's executor checks only the weekday flags (Sunday first), not `repetitionIsEnabled`, so an entry runs
    on its flagged days only and one with no day set never runs, as in the Android app."""
    return days[(day.weekday() + 1) % 7]


def next_event(
    schedules: list[dict[str, Any]], device_clock: int, now: datetime, timer: datetime | None = None
) -> NextEvent | None:
    """Return an event only when all enabled schedules can be interpreted safely.

    With `timer`, a running timer's end on the device's wall clock, the event is that end and what applies then.
    """
    device_now = device_wall_clock(device_clock)
    if device_now is None or clock_off(device_clock, now):
        return None
    entries = _entries(schedules)
    if entries is None:
        return None
    if timer is not None:
        return _timer_end_event(entries, timer, now)
    candidates = []
    for start, days, schedule in entries:
        for offset in range(9):
            day = device_now.date() + timedelta(days=offset)
            if not _runs_on(days, day):
                continue
            candidate = datetime.combine(day, start)
            if candidate > device_now:
                candidates.append((candidate, schedule))
                break
    if not candidates:
        return None
    # The first entry wins a tie, as listed by the firmware.
    first, schedule = min(candidates, key=lambda candidate: candidate[0])
    # The device clock selects the occurrence; display its scheduled wall time, as Android does.
    # Applying clock skew here can turn 04:30 into 04:29:59, displayed as 04:29.
    return _event(_instant(first, now), schedule)


def _timer_end_event(entries: list[tuple[time, list[bool], dict[str, Any]]], end: datetime, now: datetime) -> NextEvent:
    """What the executor applies when the timer ends: the latest entry flagged for that day starting at or before that
    minute (the first listed wins a tie), or the defaults. Nothing carries over from the day before."""
    day, minute = end.date(), end.replace(second=0, microsecond=0)
    applied: tuple[datetime, dict[str, Any]] | None = None
    for start, days, schedule in entries:
        begins = datetime.combine(day, start.replace(second=0, microsecond=0))
        # Only a later start replaces the entry kept, so the first listed wins a tie.
        if _runs_on(days, day) and begins <= minute and (applied is None or begins > applied[0]):
            applied = (begins, schedule)
    at = _instant(end, now)
    if applied is None:
        return NextEvent(at, DEFAULT_TARGET, DEFAULT_SOURCE, False, timer_end=True)
    return _event(at, applied[1], timer_end=True)


def _instant(wall_time: datetime, now: datetime) -> datetime:
    """A device wall time as the instant it shows in Home Assistant's zone."""
    return wall_time.replace(tzinfo=now.tzinfo).astimezone(UTC)
