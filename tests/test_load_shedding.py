from datetime import UTC, datetime, timedelta

from custom_components.ezgeyser.load_shedding import LoadSheddingTracker

START = datetime(2026, 12, 5, 8, 0, tzinfo=UTC)


class Geyser:
    """Feeds a tracker one reading a second, like the coordinator."""

    def __init__(self) -> None:
        self.tracker = LoadSheddingTracker()
        self.at = 0.0

    def read(self, gas: bool | None, ls_min: int | None = 0, *, after: float = 1) -> None:
        self.at += after
        self.tracker.update(gas, ls_min, self.at, START + timedelta(seconds=self.at))

    def wait(self, seconds: int, *, remaining: int = 600) -> None:
        """`seconds` of readings during a wait that has `remaining` seconds left at the first, `lsMin` rounded up."""
        for second in range(seconds):
            self.read(False, -(-(remaining - second) // 60))


def test_a_failed_ignition_counts_once_and_its_wait_adds_its_time_when_it_ends() -> None:
    geyser = Geyser()
    geyser.read(True)

    geyser.wait(600)

    assert (geyser.tracker.failures, geyser.tracker.seconds, geyser.tracker.waiting) == (1, 0.0, True)
    assert geyser.tracker.retry_at == START + timedelta(seconds=2 + 600)
    geyser.read(True)
    assert (geyser.tracker.failures, geyser.tracker.seconds, geyser.tracker.waiting) == (1, 600.0, False)
    assert geyser.tracker.retry_at is None


def test_a_failed_retry_is_a_new_failure_even_when_the_poll_misses_the_seconds_between_waits() -> None:
    geyser = Geyser()
    geyser.read(True)
    geyser.wait(599)
    geyser.read(True)
    geyser.wait(599)
    # The retry's few seconds with gas at 1 fell between two reads: `lsMin` goes from 1 back to 10.
    started = geyser.at + 1
    geyser.wait(300)

    assert geyser.tracker.failures == 3
    assert geyser.tracker.seconds == 599 + 599
    assert geyser.tracker.retry_at == START + timedelta(seconds=started + 600)


def test_the_time_total_changes_only_when_a_wait_ends() -> None:
    geyser = Geyser()
    geyser.read(True)
    geyser.wait(120)

    seconds = geyser.tracker.seconds
    geyser.wait(60, remaining=480)

    assert geyser.tracker.seconds == seconds == 0.0


def test_a_wait_under_way_at_startup_counts_its_time_but_not_a_failure() -> None:
    geyser = Geyser()

    geyser.wait(1, remaining=400)

    assert (geyser.tracker.failures, geyser.tracker.waiting) == (0, True)
    # Up to a minute late from rounding at first (7 minutes for 400 seconds), then exact once `lsMin` ticks down.
    assert geyser.tracker.retry_at == START + timedelta(seconds=1 + 420)
    geyser.wait(60, remaining=399)
    assert geyser.tracker.retry_at == START + timedelta(seconds=1 + 400)
    geyser.read(True)
    assert geyser.tracker.seconds == 61.0


def test_a_wait_in_its_first_minute_at_startup_counts_as_a_failure() -> None:
    geyser = Geyser()

    geyser.read(False, 10)

    assert geyser.tracker.failures == 1


def test_a_wait_ended_without_a_retry_counts_no_failure() -> None:
    geyser = Geyser()
    geyser.read(True)
    geyser.wait(200)

    geyser.read(True)  # Target 0, say.
    geyser.read(True)

    assert (geyser.tracker.failures, geyser.tracker.seconds) == (1, 200.0)


def test_time_without_readings_is_not_counted() -> None:
    geyser = Geyser()
    geyser.read(True)
    geyser.wait(100)

    # The geyser stops answering for an hour, then answers mid-way through a later wait.
    geyser.read(False, 4, after=3600)
    geyser.read(True, after=1)

    assert geyser.tracker.seconds == 99 + 1
    assert geyser.tracker.failures == 1


def test_a_failure_while_not_reading_counts_when_the_wait_is_seen() -> None:
    geyser = Geyser()
    geyser.read(True)

    geyser.read(False, 6, after=600)

    assert geyser.tracker.failures == 1


def test_no_gas_field_is_unknown_and_counts_nothing() -> None:
    geyser = Geyser()

    geyser.read(None, None)
    geyser.read(None, None)

    assert (geyser.tracker.waiting, geyser.tracker.failures, geyser.tracker.retry_at) == (None, 0, None)
