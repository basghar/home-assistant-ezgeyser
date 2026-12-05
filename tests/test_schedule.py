"""Schedule calculations use the device's timezone-free clock."""

from datetime import UTC, datetime, timedelta, timezone

from custom_components.ezgeyser.schedule import NextEvent, clock_off, next_event, preset_end
import pytest

EVERY_DAY = [True] * 7


def test_device_wall_clock_and_sunday_first() -> None:
    zone = timezone(timedelta(hours=5))
    now = datetime(2026, 11, 11, 20, 0, tzinfo=zone)  # Wednesday
    encoded = int(datetime(2026, 11, 11, 20, 0, tzinfo=UTC).timestamp())
    schedule = {
        "isEnabled": True,
        "repetitionIsEnabled": True,
        "weekdays": [False, False, False, False, True, False, False],
        "start": "04:30",
    }
    event = next_event([schedule], encoded, now)
    assert event is not None
    assert event.at == datetime(2026, 11, 11, 23, 30, tzinfo=UTC)
    assert next_event([schedule], encoded, now + timedelta(minutes=3)) is None


def test_disabled_invalid_and_one_off() -> None:
    now = datetime(2026, 11, 11, 20, tzinfo=UTC)
    encoded = int(now.timestamp())
    assert next_event([{"isEnabled": False}], encoded, now) is None
    assert next_event([{"isEnabled": True}], encoded, now) is None
    assert next_event(
        [{"isEnabled": True, "repetitionIsEnabled": False, "start": "21:00", "weekdays": EVERY_DAY}], encoded, now
    ) == NextEvent(now + timedelta(hours=1), None, weekdays=tuple(EVERY_DAY))


def test_scheduled_target_and_tie() -> None:
    now = datetime(2026, 11, 11, 20, tzinfo=UTC)
    encoded = int(now.timestamp())

    def entry(start: str, value: object) -> dict[str, object]:
        variables = [
            {"targetVariableId": "source", "value": 1},
            {"targetVariableId": "temperatureTarget", "value": value},
        ]
        return {
            "isEnabled": True,
            "repetitionIsEnabled": False,
            "start": start,
            "weekdays": EVERY_DAY,
            "targetVariables": variables,
        }

    def target(*entries: dict[str, object]) -> tuple[datetime, float | None] | None:
        event = next_event(list(entries), encoded, now)
        return (event.at, event.target) if event else None

    in_an_hour = now + timedelta(hours=1)
    assert target(entry("22:00", 50), entry("21:00", 60), entry("21:00", 55)) == (in_an_hour, 60.0)
    assert target(entry("21:00", 0)) == (in_an_hour, 0.0)
    assert target(entry("21:00", True)) == (in_an_hour, None)


def test_next_event_reads_source_switch_over_and_days() -> None:
    now = datetime(2026, 11, 11, 20, tzinfo=UTC)
    days = [True, False, False, False, False, False, True]
    schedule = {
        "isEnabled": True,
        "repetitionIsEnabled": True,
        "weekdays": days,
        "start": "21:00",
        "targetVariables": [
            {"targetVariableId": "temperatureTarget", "value": 55},
            {"targetVariableId": "source", "value": 1},
            {"targetVariableId": "switchOver", "value": 1},
        ],
    }
    # 2026-11-11 is a Wednesday, so the next Sunday-first match is Saturday the 14th.
    assert next_event([schedule], int(now.timestamp()), now) == NextEvent(
        now + timedelta(days=3, hours=1), 55.0, 1, True, tuple(days)
    )
    schedule["targetVariables"] = [
        {"targetVariableId": "switchOver", "value": 2},
        {"targetVariableId": "source", "value": 1.5},
    ]
    event = next_event([schedule], int(now.timestamp()), now)
    assert event is not None
    assert (event.target, event.source_code, event.switch_over) == (None, None, None)


def test_clock_off_compares_the_wall_clocks_with_two_minutes_tolerance() -> None:
    now = datetime(2026, 11, 11, 20, 0, tzinfo=timezone(timedelta(hours=5)))
    encoded = int(datetime(2026, 11, 11, 20, 0, tzinfo=UTC).timestamp())
    assert clock_off(encoded, now) is False
    assert clock_off(encoded + 120, now) is False
    assert clock_off(encoded - 120, now) is False
    assert clock_off(encoded + 121, now) is True
    assert clock_off(encoded - 121, now) is True
    # Read as an instant, the same clock would be five hours off.
    assert clock_off(int(now.timestamp()), now) is True
    assert clock_off(0, now) is None


@pytest.mark.parametrize("skew_seconds", [-120, -60, -1, 0, 1, 30, 60, 120])
@pytest.mark.parametrize("start", ["04:30", "00:00"])
def test_next_event_preserves_scheduled_time_with_clock_skew(skew_seconds: int, start: str) -> None:
    zone = timezone(timedelta(hours=5))
    now = datetime(2026, 11, 11, 20, tzinfo=zone)
    encoded = int(now.replace(tzinfo=UTC).timestamp()) + skew_seconds
    schedule = {"isEnabled": True, "repetitionIsEnabled": False, "start": start, "weekdays": EVERY_DAY}

    event = next_event([schedule], encoded, now)

    assert event is not None
    hour, minute = map(int, start.split(":"))
    expected = datetime(2026, 11, 12, hour, minute, tzinfo=zone)
    assert event.at == expected.astimezone(UTC)
    assert event.at.astimezone(zone).strftime("%H:%M:%S") == f"{start}:00"


def test_device_clock_still_selects_the_next_occurrence() -> None:
    zone = timezone(timedelta(hours=5))
    now = datetime(2026, 11, 12, 4, 29, 50, tzinfo=zone)
    encoded = int(now.replace(tzinfo=UTC).timestamp()) + 20
    schedule = {"isEnabled": True, "repetitionIsEnabled": False, "start": "04:30", "weekdays": EVERY_DAY}

    event = next_event([schedule], encoded, now)

    assert event is not None
    assert event.at == datetime(2026, 11, 13, 4, 30, tzinfo=zone).astimezone(UTC)


def test_an_entry_runs_on_its_flagged_days_whether_or_not_it_repeats() -> None:
    # Wednesday 2026-11-11 20:00; the firmware checks only the day flags (Sunday first), as the Android app now does.
    now = datetime(2026, 11, 11, 20, tzinfo=UTC)
    encoded = int(now.timestamp())
    friday = [False, False, False, False, False, True, False]

    def entry(days: object, repeats: bool = False) -> dict[str, object]:
        return {"isEnabled": True, "repetitionIsEnabled": repeats, "start": "21:00", "weekdays": days}

    event = next_event([entry(friday)], encoded, now)
    assert event is not None
    assert event.at == datetime(2026, 11, 13, 21, tzinfo=UTC)
    assert event.weekdays == tuple(friday)
    # No day set: it never runs. Flags missing or malformed: not interpreted safely, so no event at all.
    assert next_event([entry([False] * 7)], encoded, now) is None
    assert next_event([{"isEnabled": True, "repetitionIsEnabled": False, "start": "21:00"}], encoded, now) is None
    assert next_event([entry([True] * 6, repeats=True)], encoded, now) is None


# Timer ends. Wednesday 2026-11-11 20:00 on the device, which agrees with Home Assistant (UTC here).
NOW = datetime(2026, 11, 11, 20, tzinfo=UTC)
CLOCK = int(NOW.timestamp())
DEFAULTS = (0.0, 1, False, None)


def _entry(start: str, target: object = None, days: list[bool] = EVERY_DAY, **actions: object) -> dict[str, object]:
    variables = [{"targetVariableId": "temperatureTarget", "value": target}] if target is not None else []
    variables += [{"targetVariableId": name, "value": value} for name, value in actions.items()]
    return {"isEnabled": True, "start": start, "weekdays": days, "targetVariables": variables}


def _at_end(schedules: list[dict[str, object]], end: datetime) -> NextEvent | None:
    return next_event(schedules, CLOCK, NOW, end.replace(tzinfo=None))


def _settings(event: NextEvent | None) -> tuple[object, ...] | None:
    return None if event is None else (event.target, event.source_code, event.switch_over, event.weekdays)


def test_a_timer_ends_with_the_latest_entry_at_or_before_its_end_that_day() -> None:
    end = datetime(2026, 11, 11, 21, 30, 40, tzinfo=UTC)
    schedules = [
        _entry("06:00", 40, source=2, switchOver=0),
        _entry("21:30", 50, source=1, switchOver=1),
        # Later than the end's minute, so not yet applied; the next event is the end, never this entry.
        _entry("21:31", 60),
        _entry("18:00", 45),
    ]
    event = _at_end(schedules, end)
    assert event == NextEvent(end, 50.0, 1, True, tuple(EVERY_DAY), timer_end=True)
    # The end keeps its seconds: it is the geyser's own expiry.
    assert event.at == end
    # Without an entry by then, the firmware's defaults: heating off, gas, no switch-over, no days.
    assert _settings(_at_end([_entry("21:31", 60)], end)) == DEFAULTS
    assert _settings(_at_end([], end)) == DEFAULTS
    assert _at_end([], end).timer_end is True
    # A normal next event is not a timer end.
    assert next_event(schedules, CLOCK, NOW).timer_end is False


def test_a_timer_ending_after_midnight_applies_only_that_days_entries() -> None:
    end = datetime(2026, 11, 12, 0, 20, tzinfo=UTC)  # Thursday
    thursday = [False, False, False, False, True, False, False]
    wednesday = [False, False, False, True, False, False, False]
    # Wednesday's 23:00 entry does not carry over midnight, and Thursday's 06:00 one has not started.
    assert _settings(_at_end([_entry("23:00", 55), _entry("06:00", 50, days=thursday)], end)) == DEFAULTS
    assert _settings(_at_end([_entry("00:10", 50, days=wednesday)], end)) == DEFAULTS
    event = _at_end([_entry("23:00", 55), _entry("00:10", 50, days=thursday)], end)
    assert _settings(event) == (50.0, None, None, tuple(thursday))
    assert event.at == end


def test_a_timer_end_reports_actions_an_entry_leaves_out_as_unknown_and_keeps_the_first_of_a_tie() -> None:
    end = datetime(2026, 11, 11, 22, 0, tzinfo=UTC)
    # Only a source: target and switch-over stay as they were, so they are unknown.
    assert _settings(_at_end([_entry("21:00", source=2)], end)) == (None, 2, None, tuple(EVERY_DAY))
    # A tie keeps the first listed, whatever their order otherwise.
    tie = [_entry("21:00", 45), _entry("20:00", 60), _entry("21:00", 55)]
    assert _settings(_at_end(tie, end))[0] == 45.0
    # Heating off by schedule.
    assert _settings(_at_end([_entry("21:00", 0)], end))[0] == 0.0


def test_a_timer_end_is_unknown_with_the_clock_off_or_a_schedule_that_cannot_be_read() -> None:
    end = datetime(2026, 11, 11, 22, 0, tzinfo=UTC)
    assert next_event([], CLOCK + 180, NOW, end.replace(tzinfo=None)) is None
    assert next_event([], 0, NOW, end.replace(tzinfo=None)) is None
    assert _at_end([_entry("21:00", 50), {"isEnabled": True, "start": "21:00"}], end) is None


def test_preset_end_is_the_timers_expiry_only_when_it_agrees_with_remaining() -> None:
    expiry = CLOCK + 29 * 60 + 13
    assert preset_end(expiry, 29, CLOCK) == datetime(2026, 11, 11, 20, 29, 13)
    # `remaining` stays 1 under a minute, and agrees within two minutes either way.
    assert preset_end(CLOCK + 20, 1, CLOCK) == datetime(2026, 11, 11, 20, 0, 20)
    assert preset_end(CLOCK + 29 * 60 + 120, 29, CLOCK) is not None
    assert preset_end(CLOCK + 29 * 60 + 121, 29, CLOCK) is None
    assert preset_end(CLOCK + 26 * 60, 29, CLOCK) is None
    # Missing, 0, no timer, or no device clock.
    assert preset_end(None, 29, CLOCK) is None
    assert preset_end(0, 29, CLOCK) is None
    assert preset_end(expiry, 0, CLOCK) is None
    assert preset_end(expiry, 29, 0) is None
    # An expiry more than 7 days ahead (`timer` 0) is still the end.
    far = CLOCK + 8 * 86400
    assert preset_end(far, 8 * 1440, CLOCK) == datetime(2026, 11, 19, 20, 0)
