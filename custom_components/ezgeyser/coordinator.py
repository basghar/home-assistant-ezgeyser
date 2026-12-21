"""Polls one geyser's `/quickStatus` every second, and checks now and then that the same geyser still answers."""

from datetime import datetime, timedelta
import logging
import time
from typing import Any, override

from pyezgeyser import (
    GeyserError,
    GeyserSmoother,
    Identity,
    LoadSheddingTracker,
    NextEvent,
    QuickStatus,
    RssiFilter,
    Schedule,
    Smoothing,
    TankSensor,
    TemperatureAnomalyTracker,
)
from pyezgeyser.clock import clock_off
from pyezgeyser.const import DATA_PATH
from pyezgeyser.parsing import parse_identity, parse_preset_timer
from pyezgeyser.schedule import TIMER_TOLERANCE, estimated_timer_end, next_event, preset_end

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_HOST, CONF_MAC
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util.dt import now as local_now, utcnow

from .api import async_get_client, async_set_vacation
from .const import (
    BACKOFF_SECONDS,
    CONF_TEMPERATURE_FILTER,
    DEFAULT_TEMPERATURE_FILTER,
    DOMAIN,
    IDENTITY_CHECK_INTERVAL,
    POLL_INTERVAL,
    TEMPERATURE_FILTERS,
    TOLERATED_FAILURES,
)

_LOGGER = logging.getLogger(__name__)

type EzGeyserConfigEntry = ConfigEntry[EzGeyserCoordinator]


def anomaly_store(hass: HomeAssistant, entry_id: str) -> Store[list[dict[str, Any]]]:
    """Persist the rolling incident summaries separately for each config entry."""
    return Store(hass, 1, f"{DOMAIN}.{entry_id}.anomalies", atomic_writes=True)


class EzGeyserCoordinator(DataUpdateCoordinator[QuickStatus]):
    """One per geyser. The limiter its client shares (see `api.py`) keeps all of them to one request at a time."""

    config_entry: EzGeyserConfigEntry
    identity: Identity

    def __init__(self, hass: HomeAssistant, entry: EzGeyserConfigEntry) -> None:
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=f"{DOMAIN} {entry.data[CONF_HOST]}",
            update_interval=POLL_INTERVAL,
            always_update=False,
        )
        self.client = async_get_client(hass, entry.data[CONF_HOST])
        self._failures = 0
        self._identity_due = utcnow()
        self._schedules_due = utcnow()
        # The last schedules read; a failed or unreadable read keeps them, as in the Android app.
        self.schedules: tuple[Schedule, ...] | None = None
        self.next_event: NextEvent | None = None
        # Whether the device clock was off when the last answer arrived; None when the geyser sent no clock.
        self.clock_off: bool | None = None
        # The running timer's end on the device's wall clock, kept from when it was first seen; None without a timer.
        self.timer_end: datetime | None = None
        self._remaining = 0
        # `/data.presetTimer` from the last `/data` read, and whether no poll has used it yet.
        self._preset_timer: int | None = None
        self._preset_unused = False
        # Temperature options apply on the next poll without resetting RSSI or load shedding.
        self.anomalies = TemperatureAnomalyTracker()
        self._anomaly_store = anomaly_store(hass, entry.entry_id)
        self._published_revision = 0
        self.variation = {sensor: self.anomalies.summary(sensor) for sensor in TankSensor}
        self._smoother = self._make_smoother()
        self._rssi = RssiFilter()
        self.temperatures: dict[str, float | None] = dict.fromkeys(("temperature_top", "temperature_bottom"))
        self.wifi_rssi: int | None = None
        # Failed ignitions and the waits after them, counted from every reading.
        self.load_shedding = LoadSheddingTracker()

    def _make_smoother(self) -> GeyserSmoother:
        mode = self.config_entry.options.get(CONF_TEMPERATURE_FILTER, DEFAULT_TEMPERATURE_FILTER)
        smoother = GeyserSmoother(
            Smoothing(temperature=TEMPERATURE_FILTERS[mode], rssi=None), monitoring=self.anomalies.monitoring
        )
        smoother.add_anomaly_listener(self.anomalies.record)
        return smoother

    def _refresh_variations(self) -> bool:
        self.anomalies.expire()
        if self._published_revision == self.anomalies.revision:
            return False
        self._published_revision = self.anomalies.revision
        self.variation = {sensor: self.anomalies.summary(sensor) for sensor in TankSensor}
        self._anomaly_store.async_delay_save(self.anomalies.snapshot, 10)
        return True

    @override
    async def async_shutdown(self) -> None:
        await super().async_shutdown()
        if self.anomalies.revision:
            await self._anomaly_store.async_save(self.anomalies.snapshot())

    @override
    async def _async_setup(self) -> None:
        try:
            await self._check_identity()
        except GeyserError as error:
            raise _cannot_connect(error) from error

        if records := await self._anomaly_store.async_load():
            self.anomalies.restore(records)

    @override
    async def _async_update_data(self) -> QuickStatus:
        try:
            if utcnow() >= self._identity_due:
                await self._check_identity()
            status = await self.client.quick_status()
        except GeyserError as error:
            changed = self._refresh_variations()
            self._failures += 1
            backoff = BACKOFF_SECONDS[min(self._failures, len(BACKOFF_SECONDS)) - 1]
            self.update_interval = max(POLL_INTERVAL, timedelta(seconds=backoff))
            if self._failures <= TOLERATED_FAILURES and self.data is not None:
                # The switch stops accepting commands on the first missed poll, even while sensors hold their values.
                self.always_update = changed or self._failures == 1
                return self.data
            raise _cannot_connect(error) from error
        if utcnow() >= self._schedules_due:
            self._schedules_due = utcnow() + timedelta(minutes=1)
            try:
                self.schedules = await self.client.schedules()
            except GeyserError as error:
                # A timeout or a garbled body is a struggling geyser, not an empty schedule (that reads as `[]`). The
                # identity check, not this read, catches another device at the address.
                _LOGGER.debug("Keeping the last schedules read: %s", error)
        await self._follow_timer(status)
        now = local_now()
        self.clock_off = clock_off(status.device_clock, now)
        self.next_event = (
            next_event(self.schedules, status.device_clock, now, self.timer_end) if self.schedules is not None else None
        )
        at = time.monotonic()
        mode = self.config_entry.options.get(CONF_TEMPERATURE_FILTER, DEFAULT_TEMPERATURE_FILTER)
        temperature = TEMPERATURE_FILTERS[mode]
        if self._smoother.smoothing.temperature != temperature:
            self._smoother.reset()
            self._smoother = self._make_smoother()
        smoothed = self._smoother.quick_status(status, at)
        self.wifi_rssi = self._rssi.update(status.rssi, at)
        self.load_shedding.update_from(status, at, utcnow())
        temperatures = {"temperature_top": smoothed.top_temperature, "temperature_bottom": smoothed.bottom_temperature}
        # A steady raw status can still advance confirmation or the exponential average.
        self.always_update = self._refresh_variations() or temperatures != self.temperatures or self._failures > 0
        self.temperatures = temperatures
        self._failures = 0
        self.update_interval = POLL_INTERVAL
        return status

    @property
    def vacation_available(self) -> bool:
        """Allow commands only with a successful poll and a known vacation state."""
        return self.last_update_success and self._failures == 0 and self.data.vacation is not None

    async def async_set_vacation(self, on: bool) -> None:
        """Verify the device before sending one command. The next poll reports its state."""
        if not self.vacation_available:
            raise HomeAssistantError(translation_domain=DOMAIN, translation_key="vacation_unavailable")

        try:
            await self._check_identity()
            if not self.vacation_available:
                raise HomeAssistantError(translation_domain=DOMAIN, translation_key="vacation_unavailable")
            confirmed = await async_set_vacation(self.hass, self.client.host, on)
        except UpdateFailed as error:
            self._identity_due = utcnow()
            self.async_set_update_error(error)
            raise
        except GeyserError as error:
            raise HomeAssistantError(
                translation_domain=DOMAIN,
                translation_key="vacation_failed",
                translation_placeholders={"reason": str(error)},
            ) from error
        if confirmed != on:
            raise HomeAssistantError(translation_domain=DOMAIN, translation_key="vacation_not_confirmed")

    async def _follow_timer(self, status: QuickStatus) -> None:
        """Keep the running timer's end, so the next event changes only when a timer starts, its end is corrected, or
        it ends, never with every minute of `remaining`.

        A new timer (one appears, `remaining` rises, or it no longer fits the end kept) reads `/data` once for the exact
        end, unless this poll's identity check just did. Without an exact end, the device clock plus `remaining` is kept
        until the next identity check corrects it.
        """
        remaining = status.remaining or 0
        estimate = estimated_timer_end(status.device_clock, remaining)
        if remaining <= 0:
            self.timer_end = None
        elif estimate is not None:
            new = (
                self.timer_end is None
                or remaining > self._remaining
                or abs(self.timer_end - estimate) > TIMER_TOLERANCE
            )
            if new and not self._preset_unused:
                try:
                    await self._check_identity()
                except GeyserError as error:
                    _LOGGER.debug("Estimating the timer's end: %s", error)
                    self._preset_timer = None
            if new or self._preset_unused:
                exact = preset_end(self._preset_timer, remaining, status.device_clock)
                if exact is not None or new:
                    self.timer_end = exact or estimate
        self._remaining = remaining
        self._preset_unused = False

    async def _check_identity(self) -> None:
        """Make sure the geyser that was added is the one answering at its address, and note its timer's end."""
        # One `/data` read for both: a `presetTimer` that cannot be read never costs the identity.
        body = await self.client.get_json(DATA_PATH)
        identity = parse_identity(body)
        if identity.mac != self.config_entry.data[CONF_MAC]:
            # Not tolerated like a missed read: these readings would belong to another device.
            raise UpdateFailed(translation_domain=DOMAIN, translation_key="wrong_device")
        self.identity = identity
        self._identity_due = utcnow() + IDENTITY_CHECK_INTERVAL
        self._preset_timer = parse_preset_timer(body)
        self._preset_unused = True


def _cannot_connect(error: GeyserError) -> UpdateFailed:
    return UpdateFailed(
        translation_domain=DOMAIN,
        translation_key="cannot_connect",
        translation_placeholders={"reason": str(error)},
    )
