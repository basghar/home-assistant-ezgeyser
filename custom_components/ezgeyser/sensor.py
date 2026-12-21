"""Temperature, heating-source, gas load-shedding, Wi-Fi and timer sensors, from `/quickStatus`.

The tank temperatures are smoothed (by `pyezgeyser.GeyserSmoother`, in `coordinator.py`); the raw readings are separate
sensors, disabled by default.
The gas load-shedding totals are kept across restarts and change only when a failure or a wait ends (see
`pyezgeyser.load_shedding`).
"""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Any, override

from pyezgeyser import HeatingMode, LoadSheddingTracker, QuickStatus, TankSensor, TemperatureAnomaly, WifiLevel

from homeassistant.components.sensor import (
    RestoreSensor,
    SensorDeviceClass,
    SensorEntity,
    SensorEntityDescription,
    SensorStateClass,
)
from homeassistant.const import SIGNAL_STRENGTH_DECIBELS_MILLIWATT, EntityCategory, UnitOfTemperature, UnitOfTime
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.typing import StateType
from homeassistant.util.dt import as_local, utc_from_timestamp
from homeassistant.util.unit_conversion import TemperatureConverter, TemperatureDeltaConverter

from .coordinator import EzGeyserConfigEntry, EzGeyserCoordinator
from .entity import EzGeyserEntity

PARALLEL_UPDATES = 0

# `source` codes, read from the geyser's firmware as in the Android app: hybrid runs gas and electric together. Any
# other code shows as unknown, with the raw code in the `source_code` attribute.
SOURCE_CODES: dict[int, str] = {1: "gas", 2: "electric", 3: "hybrid"}

NEXT_EVENT_ATTRIBUTES = (
    "target_temperature",
    "heating_off",
    "heating_mode",
    "source",
    "source_code",
    "switch_over",
    "repeat_days",
    "timer_end",
)
# The schedule's weekday flags, Sunday first: the order the Android app assumes, not yet verified on a device.
WEEKDAYS = ("sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday")
SOURCE_OPTIONS = ["gas", "electric", "hybrid", "unknown"]
# The Android app's bands (see `wifi_level`). Very weak is the only level the card warns about: a geyser sends so
# little that weak still works.
WIFI_LEVELS = ["excellent", "good", "fair", "weak", "very_weak"]


def heating_mode(source_code: int | None, switch_over: bool | None) -> str | None:
    """The heating mode a configured source and switch-over select, the Android app's heating modes; None for a missing
    or unknown source code.

    With switch-over, gas moves to electric while ignition fails and electric to gas during a power cut; hybrid already
    runs both, so the firmware ignores its switch-over. An unlisted switch-over reads as off, the firmware's default.
    Only for configured pairs, such as a schedule's: the live source is the one in use, which switch-over may have
    replaced, so the heating source sensor has no mode.
    """
    mode = HeatingMode.of(source_code, switch_over)
    return None if mode is None else mode.value


def wifi_level(rssi: int | None) -> str | None:
    """-50 dBm or more excellent, -51 to -60 good, -61 to -70 fair, -71 to -80 weak, -81 or less very weak."""
    level = WifiLevel.of(rssi)
    return None if level is None else level.value


@dataclass(frozen=True, kw_only=True)
class EzGeyserSensorDescription(SensorEntityDescription):
    value_fn: Callable[[EzGeyserCoordinator], StateType | datetime]
    attributes_fn: Callable[[QuickStatus], dict[str, Any]] | None = None


def _temperature(
    key: str, value_fn: Callable[[EzGeyserCoordinator], StateType], *, enabled: bool = True
) -> EzGeyserSensorDescription:
    return EzGeyserSensorDescription(
        key=key,
        translation_key=key,
        device_class=SensorDeviceClass.TEMPERATURE,
        native_unit_of_measurement=UnitOfTemperature.CELSIUS,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=1,
        entity_registry_enabled_default=enabled,
        value_fn=value_fn,
    )


SENSORS: tuple[EzGeyserSensorDescription, ...] = (
    # A reading is meaningful only while its sensor reports OK; otherwise the state is unknown, as in the Android app.
    _temperature("temperature_top", lambda coordinator: coordinator.temperatures["temperature_top"]),
    _temperature("temperature_bottom", lambda coordinator: coordinator.temperatures["temperature_bottom"]),
    # Every 1-second reading, unsmoothed. Disabled by default: enabled, each stores about 2,600 history rows an hour.
    _temperature(
        "temperature_top_raw",
        lambda coordinator: coordinator.data.top_temperature,
        enabled=False,
    ),
    _temperature(
        "temperature_bottom_raw",
        lambda coordinator: coordinator.data.bottom_temperature,
        enabled=False,
    ),
    _temperature("temperature_target", lambda coordinator: coordinator.data.target_temp),
    EzGeyserSensorDescription(
        key="heating_source",
        translation_key="heating_source",
        device_class=SensorDeviceClass.ENUM,
        options=SOURCE_OPTIONS,
        value_fn=lambda coordinator: SOURCE_CODES.get(coordinator.data.source_code, "unknown"),
        attributes_fn=lambda status: {"source_code": status.source_code},
    ),
    # The level stores no raw RSSI attribute; the rounded dBm reading is separate and disabled by default.
    EzGeyserSensorDescription(
        key="network_wifi_signal",
        translation_key="network_wifi_signal",
        device_class=SensorDeviceClass.ENUM,
        options=WIFI_LEVELS,
        entity_category=EntityCategory.DIAGNOSTIC,
        value_fn=lambda coordinator: wifi_level(coordinator.data.rssi),
    ),
    EzGeyserSensorDescription(
        key="network_wifi_rssi",
        translation_key="network_wifi_rssi",
        device_class=SensorDeviceClass.SIGNAL_STRENGTH,
        native_unit_of_measurement=SIGNAL_STRENGTH_DECIBELS_MILLIWATT,
        state_class=SensorStateClass.MEASUREMENT,
        entity_category=EntityCategory.DIAGNOSTIC,
        entity_registry_enabled_default=False,
        value_fn=lambda coordinator: coordinator.wifi_rssi,
    ),
    # The firmware's number as sent: its unit is unverified, so it has none, and no statistics.
    EzGeyserSensorDescription(
        key="timer_remaining",
        translation_key="timer_remaining",
        value_fn=lambda coordinator: coordinator.data.remaining,
    ),
    # Set once when a wait starts, so it records two history rows a wait instead of one a minute.
    EzGeyserSensorDescription(
        key="gas_retry",
        translation_key="gas_retry",
        device_class=SensorDeviceClass.TIMESTAMP,
        value_fn=lambda coordinator: coordinator.load_shedding.retry_at,
    ),
)


@dataclass(frozen=True, kw_only=True)
class EzGeyserTotalDescription(SensorEntityDescription):
    """A running total: the value restored at startup plus what the tracker has counted since."""

    total_fn: Callable[[LoadSheddingTracker], float]
    # Decimal places of the state; None for a whole number.
    digits: int | None = None


TOTALS: tuple[EzGeyserTotalDescription, ...] = (
    EzGeyserTotalDescription(
        key="gas_failed_ignitions",
        translation_key="gas_failed_ignitions",
        state_class=SensorStateClass.TOTAL_INCREASING,
        total_fn=lambda tracker: tracker.failures,
    ),
    EzGeyserTotalDescription(
        key="gas_load_shedding_time",
        translation_key="gas_load_shedding_time",
        device_class=SensorDeviceClass.DURATION,
        native_unit_of_measurement=UnitOfTime.MINUTES,
        state_class=SensorStateClass.TOTAL_INCREASING,
        suggested_display_precision=0,
        total_fn=lambda tracker: tracker.seconds / 60,
        digits=1,
    ),
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: EzGeyserConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    coordinator = entry.runtime_data
    async_add_entities(
        [
            *(EzGeyserSensor(coordinator, description) for description in SENSORS),
            *(EzGeyserTotalSensor(coordinator, description) for description in TOTALS),
            *(TemperatureVariationSensor(coordinator, sensor) for sensor in TankSensor),
            NextEventSensor(coordinator),
        ]
    )


def _local_time(timestamp: float | None) -> str | None:
    return as_local(utc_from_timestamp(timestamp)).isoformat() if timestamp is not None else None


class TemperatureVariationSensor(EzGeyserEntity, SensorEntity):
    """Largest one-minute swing and incident counts for this probe in the past day."""

    _attr_device_class = SensorDeviceClass.TEMPERATURE_DELTA
    _attr_native_unit_of_measurement = UnitOfTemperature.CELSIUS
    _attr_suggested_display_precision = 1
    _attr_entity_category = EntityCategory.DIAGNOSTIC
    _unrecorded_attributes = frozenset({"top_1", "top_2", "top_3", "last_incident"})

    def __init__(self, coordinator: EzGeyserCoordinator, sensor: TankSensor) -> None:
        self._sensor = sensor
        self._attr_suggested_unit_of_measurement = coordinator.hass.config.units.temperature_unit
        self._attr_translation_key = f"temperature_{sensor}_variation"
        super().__init__(coordinator, self._attr_translation_key)

    @property
    @override
    def native_value(self) -> float | None:
        swings = self.coordinator.variation[self._sensor].top_swings
        return swings[0].variation if swings else 0.0

    def _swing(self, event: TemperatureAnomaly) -> dict[str, Any]:
        unit = self.unit_of_measurement or UnitOfTemperature.CELSIUS

        def temperature(value: float | None) -> float | None:
            return (
                None
                if value is None
                else round(TemperatureConverter.convert(value, UnitOfTemperature.CELSIUS, unit), 1)
            )

        def delta(value: float | None) -> float | None:
            return (
                None
                if value is None
                else round(TemperatureDeltaConverter.convert(value, UnitOfTemperature.CELSIUS, unit), 1)
            )

        return {
            "time": _local_time(event.started),
            "flags": event.flags,
            "duration_seconds": event.duration_seconds,
            "samples": event.samples,
            "baseline": temperature(event.baseline),
            "ending": temperature(event.ending),
            "display_before": temperature(event.display_before),
            "display_after": temperature(event.display_after),
            "variation": delta(event.variation),
            "deviation": delta(event.deviation),
            "minimum": temperature(event.minimum),
            "maximum": temperature(event.maximum),
            "minimum_at": _local_time(event.minimum_at),
            "maximum_at": _local_time(event.maximum_at),
            "seconds_between_extremes": event.seconds_between_extremes,
            "sequence": [temperature(v) for v in event.sequence],
            "filter_mode": event.filter_mode,
            "decision": event.decision,
            "display_effect": event.effect,
            "rejected_samples": event.rejected_samples,
            "resolution": event.resolution,
            "equipment_changes": event.equipment_changes,
        }

    @property
    @override
    def extra_state_attributes(self) -> dict[str, Any]:
        tracker = self.coordinator.anomalies
        summary = self.coordinator.variation[self._sensor]
        return {
            "window_seconds": tracker.monitoring.window_seconds,
            "retention_hours": tracker.retention_hours,
            "total_incidents": summary.total_incidents,
            "spikes": summary.counts.get("spike", 0),
            "dips": summary.counts.get("dip", 0),
            "dropouts": summary.counts.get("dropout", 0),
            "excessive_noise": summary.counts.get("excessive_noise", 0),
            "rejected_samples": summary.rejected_samples,
            "last_incident": _local_time(summary.last_incident),
            **{f"top_{rank}": self._swing(event) for rank, event in enumerate(summary.top_swings, 1)},
        }


class NextEventSensor(EzGeyserEntity, SensorEntity):
    _attr_translation_key = "next_scheduled_event"
    _attr_device_class = SensorDeviceClass.TIMESTAMP

    def __init__(self, coordinator: EzGeyserCoordinator) -> None:
        super().__init__(coordinator, "next_scheduled_event")

    @property
    def native_value(self) -> datetime | None:
        event = self.coordinator.next_event
        return event.at if event else None

    @property
    @override
    def extra_state_attributes(self) -> dict[str, Any]:
        """The next event's settings, for the card's details and for automations.

        `target_temperature` is in Home Assistant's temperature unit and None when the event turns heating off
        (`heating_off`) or names no target. `heating_mode` is `source` and `switch_over` as one choice. `repeat_days`
        lists the days the entry runs on; its Sunday-first order is unverified. `timer_end` is true when the event is a
        running timer's end, with the entry that applies then, or the firmware's defaults (`repeat_days` None).
        """
        event = self.coordinator.next_event
        if event is None:
            return dict.fromkeys(NEXT_EVENT_ATTRIBUTES)
        # Only a target of exactly 0 turns heating off here, as documented in the README.
        heating_off = event.target_temp == 0 if event.target_temp is not None else None
        target = None
        if event.target_temp is not None and not heating_off:
            unit = self.hass.config.units.temperature_unit
            target = round(TemperatureConverter.convert(event.target_temp, UnitOfTemperature.CELSIUS, unit), 1)
        source = None if event.source_code is None else SOURCE_CODES.get(event.source_code, "unknown")
        days = None if event.weekdays is None else [day for day, on in zip(WEEKDAYS, event.weekdays, strict=True) if on]
        return {
            "target_temperature": target,
            "heating_off": heating_off,
            "heating_mode": heating_mode(event.source_code, event.switch_over),
            "source": source,
            "source_code": event.source_code,
            "switch_over": event.switch_over,
            "repeat_days": days,
            "timer_end": event.timer_end,
        }


class EzGeyserSensor(EzGeyserEntity, SensorEntity):
    entity_description: EzGeyserSensorDescription

    def __init__(self, coordinator: EzGeyserCoordinator, description: EzGeyserSensorDescription) -> None:
        super().__init__(coordinator, description.key)
        self.entity_description = description

    @property
    @override
    def native_value(self) -> StateType | datetime:
        return self.entity_description.value_fn(self.coordinator)

    @property
    @override
    def extra_state_attributes(self) -> dict[str, Any] | None:
        attributes_fn = self.entity_description.attributes_fn
        return attributes_fn(self.coordinator.data) if attributes_fn else None


class EzGeyserTotalSensor(EzGeyserEntity, RestoreSensor):
    """Counts on from its last state, so a restart or reload loses only what happened while nothing was reading."""

    entity_description: EzGeyserTotalDescription

    def __init__(self, coordinator: EzGeyserCoordinator, description: EzGeyserTotalDescription) -> None:
        super().__init__(coordinator, description.key)
        self.entity_description = description
        self._restored = 0.0

    @override
    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        last = await self.async_get_last_sensor_data()
        value = last.native_value if last else None
        if isinstance(value, int | float | Decimal) and not isinstance(value, bool) and value >= 0:
            self._restored = float(value)

    @property
    @override
    def native_value(self) -> float:
        description = self.entity_description
        return round(self._restored + description.total_fn(self.coordinator.load_shedding), description.digits)
