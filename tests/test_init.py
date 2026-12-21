from datetime import UTC, datetime, timedelta
import json
from typing import Any

from custom_components.ezgeyser.const import DOMAIN
from custom_components.ezgeyser.sensor import NEXT_EVENT_ATTRIBUTES, heating_mode, wifi_level
from freezegun.api import FrozenDateTimeFactory
from pyezgeyser import NextEvent
import pytest
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_fire_time_changed,
    mock_restore_cache_with_extra_data,
)
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker

from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import ATTR_ENTITY_ID, CONF_HOST, STATE_OFF, STATE_ON, STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import Event, EventStateChangedData, HomeAssistant, State
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_system import US_CUSTOMARY_SYSTEM

from .conftest import CLOUD_STATUS, DATA, HOST, MAC, QUICK_STATUS

ENTITY_IDS = {
    "sensor.kitchen_next_scheduled_event": "unknown",
    "sensor.kitchen_temperature_top": "43.1",
    "sensor.kitchen_temperature_top_variation": "0.0",
    "sensor.kitchen_temperature_bottom_variation": "0.0",
    "binary_sensor.kitchen_temperature_top_ok": STATE_ON,
    "sensor.kitchen_temperature_bottom": "40.7",
    "binary_sensor.kitchen_temperature_bottom_ok": STATE_ON,
    "sensor.kitchen_temperature_target": "0.0",
    "binary_sensor.kitchen_burner_left_flame_sensor": STATE_OFF,
    "binary_sensor.kitchen_burner_right_flame_sensor": STATE_OFF,
    "binary_sensor.kitchen_heating_element_1": STATE_OFF,
    "binary_sensor.kitchen_heating_element_2": STATE_OFF,
    "sensor.kitchen_heating_source": "gas",
    "binary_sensor.kitchen_heating_boost_mode": STATE_OFF,
    "binary_sensor.kitchen_heating_vacation_mode": STATE_OFF,
    "sensor.kitchen_timer_remaining": "0",
    "binary_sensor.kitchen_gas_load_shedding": STATE_OFF,
    "sensor.kitchen_gas_failed_ignitions": "0",
    "sensor.kitchen_gas_load_shedding_time": "0.0",
    "sensor.kitchen_gas_retry": STATE_UNKNOWN,
    "sensor.kitchen_network_wi_fi_signal": "fair",
    "binary_sensor.kitchen_network_cloud_connection": STATE_ON,
    # The captured clock is from 2026-11-10, so it is off against the time the tests run at.
    "binary_sensor.kitchen_device_clock": STATE_ON,
}
DIAGNOSTIC_ENTITY_IDS = {
    "sensor.kitchen_temperature_top_variation",
    "sensor.kitchen_temperature_bottom_variation",
    "sensor.kitchen_network_wi_fi_signal",
    "sensor.kitchen_network_wi_fi_rssi",
    "binary_sensor.kitchen_network_cloud_connection",
    "binary_sensor.kitchen_device_clock",
}
# Optional readings; disabled by default, so they have no state until enabled.
RAW_ENTITY_IDS = {
    "sensor.kitchen_temperature_top_raw",
    "sensor.kitchen_temperature_bottom_raw",
    "sensor.kitchen_network_wi_fi_rssi",
}
VACATION_SWITCH = "switch.kitchen_vacation_mode"


async def _setup(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


def _answer(
    aioclient_mock: AiohttpClientMocker,
    quick_status: bytes | None = QUICK_STATUS,
    data: bytes | None = DATA,
    schedules: bytes | None = b"[]",
) -> None:
    aioclient_mock.clear_requests()
    if data is None:
        aioclient_mock.get(f"http://{HOST}/data", exc=TimeoutError())
    else:
        aioclient_mock.get(f"http://{HOST}/data", content=data)
    aioclient_mock.get(f"http://{HOST}/cloudStatus", content=CLOUD_STATUS)
    if quick_status is None:
        aioclient_mock.get(f"http://{HOST}/quickStatus", exc=TimeoutError())
    else:
        aioclient_mock.get(f"http://{HOST}/quickStatus", content=quick_status)
    if schedules is None:
        aioclient_mock.get(f"http://{HOST}/api/schedules", exc=TimeoutError())
    else:
        aioclient_mock.get(f"http://{HOST}/api/schedules", content=schedules)


def _status(**changes: Any) -> bytes:
    return json.dumps({**json.loads(QUICK_STATUS), **changes}).encode()


def _device_now(offset: timedelta = timedelta(), *, after: float = 1) -> int:
    """Home Assistant's local wall time `after` seconds from now (at the next poll), encoded as the geyser sends it."""
    return int((dt_util.now() + offset + timedelta(seconds=after)).replace(tzinfo=UTC).timestamp())


async def _tick(hass: HomeAssistant, freezer: FrozenDateTimeFactory, seconds: float = 1) -> None:
    freezer.tick(timedelta(seconds=seconds))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


async def test_setup_creates_one_named_device_with_prefixed_entities(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker
) -> None:
    await _setup(hass, entry)

    assert entry.state is ConfigEntryState.LOADED
    device = dr.async_get(hass).async_get_device_by_identifier((DOMAIN, MAC), entry.entry_id)
    assert device is not None
    assert (device.name, device.manufacturer, device.model, device.sw_version) == (
        "Kitchen", "KytherTek", "Hybrid geyser · v2", "1.4.0",
    )  # fmt: skip
    assert device.configuration_url == f"http://{HOST}/"
    assert (dr.CONNECTION_NETWORK_MAC, MAC) in device.connections
    entities = er.async_entries_for_device(er.async_get(hass), device.id, include_disabled_entities=True)
    assert {entity.entity_id for entity in entities} == set(ENTITY_IDS) | RAW_ENTITY_IDS | {VACATION_SWITCH}
    assert {entity.entity_id for entity in entities if entity.disabled_by is er.RegistryEntryDisabler.INTEGRATION} == (
        RAW_ENTITY_IDS | {VACATION_SWITCH}
    )
    assert {entity.entity_id for entity in entities if entity.entity_category is er.EntityCategory.DIAGNOSTIC} == (
        DIAGNOSTIC_ENTITY_IDS
    )
    assert {entity_id: hass.states.get(entity_id).state for entity_id in ENTITY_IDS} == ENTITY_IDS
    assert hass.states.get("sensor.kitchen_temperature_top").attributes["friendly_name"] == "Kitchen Temperature top"
    assert [str(call[1]) for call in geyser.mock_calls] == [
        f"http://{HOST}/data",
        f"http://{HOST}/quickStatus",
        f"http://{HOST}/api/schedules",
    ]


async def _enable_vacation_switch(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    await _setup(hass, entry)
    er.async_get(hass).async_update_entity(VACATION_SWITCH, disabled_by=None)
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()


@pytest.mark.parametrize(("initial", "service", "requested"), [(0, "turn_on", 1), (1, "turn_off", 0)])
async def test_vacation_command_uses_the_geyser_and_switch_follows_polling(
    hass: HomeAssistant,
    entry: MockConfigEntry,
    geyser: AiohttpClientMocker,
    freezer: FrozenDateTimeFactory,
    initial: int,
    service: str,
    requested: int,
) -> None:
    _answer(geyser, _status(vacationMode=initial))
    await _enable_vacation_switch(hass, entry)
    assert hass.states.get(VACATION_SWITCH).state == (STATE_ON if initial else STATE_OFF)

    _answer(geyser, _status(vacationMode=requested))
    geyser.post(f"http://{HOST}/setVacation", text=str(requested))
    await hass.services.async_call("switch", service, {ATTR_ENTITY_ID: VACATION_SWITCH}, blocking=True)
    assert [(method.upper(), url.path, data) for method, url, data, _ in geyser.mock_calls] == [
        ("GET", "/data", None),
        ("POST", "/setVacation", {"state": str(requested)}),
    ]
    assert hass.states.get(VACATION_SWITCH).state == (STATE_ON if initial else STATE_OFF)
    await _tick(hass, freezer)
    assert hass.states.get(VACATION_SWITCH).state == (STATE_ON if requested else STATE_OFF)


@pytest.mark.parametrize("response", [{"status": 503}, {"text": "0"}])
async def test_vacation_command_reports_failed_or_unconfirmed_writes(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, response: dict[str, Any]
) -> None:
    await _enable_vacation_switch(hass, entry)
    _answer(geyser)
    geyser.post(f"http://{HOST}/setVacation", **response)
    with pytest.raises(HomeAssistantError) as raised:
        await hass.services.async_call("switch", "turn_on", {ATTR_ENTITY_ID: VACATION_SWITCH}, blocking=True)
    assert raised.value.translation_key == ("vacation_failed" if "status" in response else "vacation_not_confirmed")
    assert hass.states.get(VACATION_SWITCH).state == STATE_OFF
    assert [url.path for _, url, *_ in geyser.mock_calls] == ["/data", "/setVacation"]


async def test_wrong_geyser_at_address_refuses_vacation_write(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker
) -> None:
    await _enable_vacation_switch(hass, entry)
    _answer(geyser, data=DATA.replace(b"70:04:1D:12:34:56", b"70:04:1D:12:34:77"))
    with pytest.raises(HomeAssistantError) as raised:
        await hass.services.async_call("switch", "turn_on", {ATTR_ENTITY_ID: VACATION_SWITCH}, blocking=True)
    assert raised.value.translation_key == "wrong_device"
    assert [url.path for _, url, *_ in geyser.mock_calls] == ["/data"]


async def test_vacation_switch_stops_accepting_commands_at_first_missed_poll(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    await _enable_vacation_switch(hass, entry)
    _answer(geyser, quick_status=None)
    await _tick(hass, freezer)
    assert hass.states.get(VACATION_SWITCH).state == STATE_UNAVAILABLE
    assert hass.states.get("sensor.kitchen_temperature_bottom").state == "40.7"

    _answer(geyser)
    await _tick(hass, freezer, 2)
    assert hass.states.get(VACATION_SWITCH).state == STATE_OFF


async def test_device_page_address_follows_a_host_change_after_reload(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker
) -> None:
    await _setup(hass, entry)
    registry = dr.async_get(hass)
    device = registry.async_get_device_by_identifier((DOMAIN, MAC), entry.entry_id)
    assert device is not None
    device_id = device.id
    new_host = "192.168.50.77"
    geyser.get(f"http://{new_host}/data", content=DATA)
    geyser.get(f"http://{new_host}/quickStatus", content=QUICK_STATUS)
    geyser.get(f"http://{new_host}/api/schedules", content=b"[]")
    hass.config_entries.async_update_entry(entry, data={**entry.data, CONF_HOST: new_host})

    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()

    device = registry.async_get_device_by_identifier((DOMAIN, MAC), entry.entry_id)
    assert device is not None
    assert device.id == device_id
    assert device.configuration_url == f"http://{new_host}/"


async def test_setup_retries_while_the_geyser_does_not_answer(
    hass: HomeAssistant, entry: MockConfigEntry, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(f"http://{HOST}/data", exc=TimeoutError())

    await _setup(hass, entry)

    assert entry.state is ConfigEntryState.SETUP_RETRY


async def test_setup_retries_when_another_geyser_answers_at_the_address(
    hass: HomeAssistant, entry: MockConfigEntry, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(f"http://{HOST}/data", content=DATA.replace(b"70:04:1D:12:34:56", b"70:04:1D:00:00:01"))

    await _setup(hass, entry)

    assert entry.state is ConfigEntryState.SETUP_RETRY


async def test_polls_every_second_and_unknown_temperature_while_its_sensor_is_not_ok(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    await _setup(hass, entry)
    _answer(
        geyser, QUICK_STATUS.replace(b'"topOk":1', b'"topOk":0').replace(b'"burner2Status":0', b'"burner2Status":1')
    )

    freezer.tick(timedelta(seconds=1))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()

    assert hass.states.get("sensor.kitchen_temperature_top").state == STATE_UNKNOWN
    assert hass.states.get("binary_sensor.kitchen_temperature_top_ok").state == STATE_OFF
    assert hass.states.get("binary_sensor.kitchen_burner_right_flame_sensor").state == STATE_ON


async def _poll(hass: HomeAssistant, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory, top: float) -> None:
    _answer(geyser, QUICK_STATUS.replace(b'"top":43.1', f'"top":{top}'.encode()))
    freezer.tick(timedelta(seconds=1))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


async def test_scatter_in_the_top_reading_does_not_change_the_temperature(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    await _setup(hass, entry)

    for top in (43.3, 42.9, 43.2, 43.0, 43.4, 42.8):
        await _poll(hass, geyser, freezer, top)
        assert hass.states.get("sensor.kitchen_temperature_top").state == "43.1"


async def test_an_enabled_raw_temperature_shows_every_reading(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    entry.add_to_hass(hass)
    er.async_get(hass).async_get_or_create(
        "sensor",
        DOMAIN,
        f"{MAC}_temperature_top_raw",
        config_entry=entry,
        suggested_object_id="kitchen_temperature_top_raw",
    )
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert hass.states.get("sensor.kitchen_temperature_top_raw").state == "43.1"

    await _poll(hass, geyser, freezer, 43.4)

    assert hass.states.get("sensor.kitchen_temperature_top_raw").state == "43.4"
    assert hass.states.get("sensor.kitchen_temperature_top").state == "43.1"


async def test_heating_source_is_an_enum_and_an_unknown_code_is_unknown_with_the_code_kept(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    await _setup(hass, entry)
    source = hass.states.get("sensor.kitchen_heating_source")
    assert source.attributes["options"] == ["gas", "electric", "hybrid", "unknown"]
    assert source.attributes["source_code"] == 1
    # The live source is never a mode: switch-over may have replaced it.
    assert "heating_mode" not in source.attributes

    for code, state in [(2, "electric"), (3, "hybrid"), (7, "unknown")]:
        _answer(geyser, QUICK_STATUS.replace(b'"source":1', f'"source":{code}'.encode()))
        freezer.tick(timedelta(seconds=1))
        async_fire_time_changed(hass)
        await hass.async_block_till_done()

        source = hass.states.get("sensor.kitchen_heating_source")
        assert (source.state, source.attributes["source_code"]) == (state, code)


async def test_two_missed_reads_are_tolerated_and_the_third_makes_it_unavailable(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    await _setup(hass, entry)
    _answer(geyser, quick_status=None)
    top = "sensor.kitchen_temperature_top"

    for seconds, state in [(1, "43.1"), (2, "43.1"), (2, STATE_UNAVAILABLE)]:
        freezer.tick(timedelta(seconds=seconds))
        async_fire_time_changed(hass)
        await hass.async_block_till_done()
        assert hass.states.get(top).state == state

    _answer(geyser)
    freezer.tick(timedelta(seconds=4))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    assert hass.states.get(top).state == "43.1"


async def test_unload_stops_polling(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    await _setup(hass, entry)
    assert await hass.config_entries.async_unload(entry.entry_id)
    calls = geyser.call_count

    freezer.tick(timedelta(seconds=5))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()

    assert entry.state is ConfigEntryState.NOT_LOADED
    assert geyser.call_count == calls


async def test_next_event_attributes_carry_the_schedule_settings(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker
) -> None:
    await _setup(hass, entry)
    coordinator = entry.runtime_data
    entity_id = "sensor.kitchen_next_scheduled_event"
    assert hass.states.get(entity_id).attributes["heating_off"] is None

    at = datetime(2026, 11, 12, 1, 0, tzinfo=UTC)
    coordinator.next_event = NextEvent(at=at, target_temp=60.0, source_code=1, switch_over=False, weekdays=(True,) * 7)
    coordinator.async_update_listeners()
    state = hass.states.get(entity_id)
    assert state.state == "2026-11-12T01:00:00+00:00"
    assert {key: state.attributes[key] for key in NEXT_EVENT_ATTRIBUTES} == {
        "target_temperature": 60.0,
        "heating_off": False,
        "heating_mode": "gas_only",
        "source": "gas",
        "source_code": 1,
        "switch_over": False,
        "repeat_days": ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
        "timer_end": False,
    }

    # A timer's end with the firmware's defaults: heating off, gas, no switch-over, no days.
    coordinator.next_event = NextEvent(at=at, target_temp=0.0, source_code=1, switch_over=False, timer_end=True)
    coordinator.async_update_listeners()
    attributes = hass.states.get(entity_id).attributes
    assert {key: attributes[key] for key in NEXT_EVENT_ATTRIBUTES} == {
        "target_temperature": None,
        "heating_off": True,
        "heating_mode": "gas_only",
        "source": "gas",
        "source_code": 1,
        "switch_over": False,
        "repeat_days": None,
        "timer_end": True,
    }

    coordinator.next_event = NextEvent(
        at=at,
        target_temp=0.0,
        source_code=2,
        switch_over=True,
        weekdays=(False, True, False, False, False, False, True),
    )
    coordinator.async_update_listeners()
    attributes = hass.states.get(entity_id).attributes
    assert (attributes["target_temperature"], attributes["heating_off"]) == (None, True)
    assert (attributes["heating_mode"], attributes["source"], attributes["source_code"], attributes["switch_over"]) == (
        "electric_backup",
        "electric",
        2,
        True,
    )
    assert attributes["repeat_days"] == ["monday", "saturday"]

    coordinator.next_event = NextEvent(at=at, target_temp=60.0, source_code=7, switch_over=True)
    coordinator.async_update_listeners()
    attributes = hass.states.get(entity_id).attributes
    assert (attributes["heating_mode"], attributes["source"], attributes["source_code"]) == (None, "unknown", 7)

    hass.config.units = US_CUSTOMARY_SYSTEM
    coordinator.next_event = NextEvent(at=at, target_temp=60.0)
    coordinator.async_update_listeners()
    attributes = hass.states.get(entity_id).attributes
    assert (attributes["target_temperature"], attributes["source"], attributes["repeat_days"]) == (140.0, None, None)
    assert attributes["heating_mode"] is None


@pytest.mark.parametrize(
    ("source_code", "switch_over", "mode"),
    [(1, False, "gas_only"), (1, True, "gas_backup"), (2, False, "electric_only"), (2, True, "electric_backup"),
     (3, False, "hybrid"), (3, True, "hybrid"), (3, None, "hybrid"),
     # An unlisted switch-over reads as off; an unknown or missing source is no mode.
     (1, None, "gas_only"), (2, None, "electric_only"), (7, True, None), (0, False, None), (None, True, None)],
)  # fmt: skip
def test_heating_mode_is_source_and_switch_over_as_in_the_android_app(
    source_code: int | None, switch_over: bool | None, mode: str | None
) -> None:
    assert heating_mode(source_code, switch_over) == mode


@pytest.mark.parametrize(
    ("rssi", "level"),
    [(-30, "excellent"), (-50, "excellent"), (-51, "good"), (-60, "good"), (-61, "fair"), (-70, "fair"),
     (-71, "weak"), (-80, "weak"), (-81, "very_weak"), (-95, "very_weak"), (None, None)],
)  # fmt: skip
def test_wifi_level_uses_the_android_bands(rssi: int | None, level: str | None) -> None:
    assert wifi_level(rssi) == level


async def test_wifi_cloud_and_timer_follow_the_status_and_are_unknown_when_left_out(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    await _setup(hass, entry)
    signal = hass.states.get("sensor.kitchen_network_wi_fi_signal")
    assert signal.attributes["options"] == ["excellent", "good", "fair", "weak", "very_weak"]
    assert "rssi" not in signal.attributes
    timer = hass.states.get("sensor.kitchen_timer_remaining")
    assert ("unit_of_measurement" not in timer.attributes, "state_class" not in timer.attributes) == (True, True)

    _answer(geyser, _status(rssi=-71, mqtt=0, remaining=25))
    await _tick(hass, freezer)
    assert hass.states.get("sensor.kitchen_network_wi_fi_signal").state == "weak"
    assert hass.states.get("binary_sensor.kitchen_network_cloud_connection").state == STATE_OFF
    assert hass.states.get("sensor.kitchen_timer_remaining").state == "25"

    status = json.loads(QUICK_STATUS)
    for field in ("rssi", "mqtt", "remaining"):
        del status[field]
    _answer(geyser, json.dumps(status).encode())
    await _tick(hass, freezer)
    assert hass.states.get("sensor.kitchen_temperature_top").state == "43.1"
    for entity_id in (
        "sensor.kitchen_network_wi_fi_signal",
        "binary_sensor.kitchen_network_cloud_connection",
        "sensor.kitchen_timer_remaining",
    ):
        assert hass.states.get(entity_id).state == STATE_UNKNOWN


async def test_an_enabled_wifi_rssi_is_rounded_without_raw_attributes(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    entry.add_to_hass(hass)
    er.async_get(hass).async_get_or_create(
        "sensor", DOMAIN, f"{MAC}_network_wifi_rssi", config_entry=entry, suggested_object_id="kitchen_wifi_rssi"
    )
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()

    rssi = hass.states.get("sensor.kitchen_wifi_rssi")
    assert (rssi.state, rssi.attributes["unit_of_measurement"], rssi.attributes["device_class"]) == (
        "-65", "dBm", "signal_strength",
    )  # fmt: skip
    assert "rssi" not in rssi.attributes

    for reading in (-63, -62, -63, -62):
        _answer(geyser, _status(rssi=reading))
        await _tick(hass, freezer)
        assert hass.states.get("sensor.kitchen_wifi_rssi").state == "-65"
        assert hass.states.get("sensor.kitchen_network_wi_fi_signal").state == "fair"

    _answer(geyser, _status(rssi=-59))
    await _tick(hass, freezer)
    assert hass.states.get("sensor.kitchen_wifi_rssi").state == "-60"
    assert hass.states.get("sensor.kitchen_network_wi_fi_signal").state == "good"

    status = json.loads(QUICK_STATUS)
    del status["rssi"]
    _answer(geyser, json.dumps(status).encode())
    await _tick(hass, freezer)
    assert hass.states.get("sensor.kitchen_wifi_rssi").state == STATE_UNKNOWN

    _answer(geyser, _status(rssi=-62))
    await _tick(hass, freezer)
    assert hass.states.get("sensor.kitchen_wifi_rssi").state == "-60"

    # 0 dBm means the station is not connected: no reading, not an excellent signal.
    _answer(geyser, _status(rssi=0))
    await _tick(hass, freezer)
    assert hass.states.get("sensor.kitchen_wifi_rssi").state == STATE_UNKNOWN
    assert hass.states.get("sensor.kitchen_network_wi_fi_signal").state == STATE_UNKNOWN


async def test_device_clock_is_a_problem_more_than_two_minutes_from_home_assistant(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    await _setup(hass, entry)
    clock = "binary_sensor.kitchen_device_clock"

    for offset, state in [
        (timedelta(), STATE_OFF),
        (timedelta(seconds=-110), STATE_OFF),
        (timedelta(seconds=130), STATE_ON),
        (timedelta(minutes=-3), STATE_ON),
    ]:
        _answer(geyser, _status(now=_device_now(offset)))
        await _tick(hass, freezer)
        assert hass.states.get(clock).state == state

    _answer(geyser, _status(now=0))
    await _tick(hass, freezer)
    assert hass.states.get(clock).state == STATE_UNKNOWN


async def test_a_failed_or_unreadable_schedules_read_keeps_the_last_schedules(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    start = (dt_util.now() + timedelta(hours=2)).strftime("%H:%M")
    schedules = json.dumps(
        [{"isEnabled": True, "repetitionIsEnabled": True, "start": start, "weekdays": [True] * 7}]
    ).encode()
    _answer(geyser, _status(now=_device_now(after=0)), schedules=schedules)
    await _setup(hass, entry)
    event = "sensor.kitchen_next_scheduled_event"
    expected = hass.states.get(event).state
    assert expected != STATE_UNKNOWN

    for failed in (None, b"<html>busy</html>", b'{"not": "a list"}'):
        _answer(geyser, _status(now=_device_now(after=60)), schedules=failed)
        await _tick(hass, freezer, 60)
        assert [str(call[1]) for call in geyser.mock_calls][-1] == f"http://{HOST}/api/schedules"
        assert hass.states.get(event).state == expected

    _answer(geyser, _status(now=_device_now(after=60)), schedules=b"[]")
    await _tick(hass, freezer, 60)
    assert hass.states.get(event).state == STATE_UNKNOWN


NEXT_EVENT = "sensor.kitchen_next_scheduled_event"
# 09:00 sets 45 °C on gas, 18:00 sets 60 °C, every day.
TIMER_SCHEDULES = json.dumps(
    [
        {
            "isEnabled": True,
            "repetitionIsEnabled": True,
            "start": start,
            "weekdays": [True] * 7,
            "targetVariables": [
                {"targetVariableId": "temperatureTarget", "value": target},
                {"targetVariableId": "source", "value": 1},
            ],
        }
        for start, target in (("09:00", 45), ("18:00", 60))
    ]
).encode()


def _data(preset_timer: int | None) -> bytes:
    return json.dumps({**json.loads(DATA), "presetTimer": preset_timer}).encode()


def _shown(device_seconds: int) -> str:
    """A device-clock time as the next event's state: the same wall time in Home Assistant's zone."""
    wall = datetime.fromtimestamp(device_seconds, UTC).replace(tzinfo=dt_util.get_default_time_zone())
    return wall.astimezone(UTC).isoformat()


class TimerGeyser:
    """A geyser running one timer that expires at `expiry` (device-clock seconds), read every second."""

    def __init__(self, hass: HomeAssistant, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory) -> None:
        self.hass, self.geyser, self.freezer = hass, geyser, freezer
        self.expiry = 0
        self.flag = 1
        self.data_reads = 0
        self.rows: list[tuple[str, Any]] = []

        def record(event: Event[EventStateChangedData]) -> None:
            new_state = event.data["new_state"]
            if event.data["entity_id"] == NEXT_EVENT and new_state is not None:
                self.rows.append((new_state.state, new_state.attributes.get("timer_end")))

        hass.bus.async_listen("state_changed", record)

    async def poll(self, data: bytes | None = DATA, seconds: int = 1) -> None:
        for _ in range(seconds):
            now = _device_now()
            left = self.expiry - now
            remaining = 0 if left <= 0 else max(1, left // 60)
            status = _status(now=now, remaining=remaining, timer=self.flag if remaining else 0)
            _answer(self.geyser, status, data=data, schedules=TIMER_SCHEDULES)
            await _tick(self.hass, self.freezer)
            self.data_reads += sum(str(call[1]) == f"http://{HOST}/data" for call in self.geyser.mock_calls)


async def _timer_setup(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> TimerGeyser:
    freezer.move_to("2026-11-11 20:00:00+00:00")  # Wednesday, 12:00 in the tests' US/Pacific
    _answer(geyser, _status(now=_device_now(after=0)), schedules=TIMER_SCHEDULES)
    await _setup(hass, entry)
    assert hass.states.get(NEXT_EVENT).state == "2026-11-12T02:00:00+00:00"  # 18:00
    return TimerGeyser(hass, geyser, freezer)


@pytest.mark.parametrize("flag", [1, 0])
async def test_a_running_timer_is_the_next_event_from_one_data_read_without_history_churn(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory, flag: int
) -> None:
    # `timer` is 0 for an expiry over 7 days ahead, but schedules wait all the same: `remaining` alone counts.
    timer = await _timer_setup(hass, entry, geyser, freezer)
    timer.flag = flag
    timer.expiry = _device_now() + 30 * 60 - 7  # 12:29:54
    await timer.poll(_data(timer.expiry))
    assert timer.data_reads == 1
    state = hass.states.get(NEXT_EVENT)
    assert state.state == _shown(timer.expiry)
    # 09:00 is the latest entry at or before the end, so it applies again when the timer ends.
    assert (state.attributes["timer_end"], state.attributes["target_temperature"]) == (True, 45.0)
    assert len(state.attributes["repeat_days"]) == 7

    # Six minutes of readings, the minutes counting down: no new row, and only the identity check reads `/data`.
    await timer.poll(_data(timer.expiry), seconds=360)
    assert timer.data_reads == 2
    assert timer.rows == [(_shown(timer.expiry), True)]

    # The timer ends: the next schedule entry again.
    timer.expiry = 0
    await timer.poll()
    assert timer.rows[-1] == ("2026-11-12T02:00:00+00:00", False)
    assert len(timer.rows) == 2


# No `presetTimer`, 0, null, a body that is not the geyser's `/data`, an end far from `remaining`, a timeout.
@pytest.mark.parametrize("data", [DATA, _data(0), _data(None), b"[1]", "inconsistent", None])
async def test_without_a_usable_preset_timer_the_end_is_estimated_once_and_corrected_by_the_next_check(
    hass: HomeAssistant,
    entry: MockConfigEntry,
    geyser: AiohttpClientMocker,
    freezer: FrozenDateTimeFactory,
    data: bytes | str | None,
) -> None:
    timer = await _timer_setup(hass, entry, geyser, freezer)
    timer.expiry = _device_now() + 30 * 60 - 7
    first = _data(timer.expiry + 600) if data == "inconsistent" else data
    assert not isinstance(first, str)
    # The device clock at that reading plus 29 whole minutes. A failed or garbled read is no missed poll.
    estimate = _shown(_device_now() + 29 * 60)
    await timer.poll(first)
    assert hass.states.get(NEXT_EVENT).state == estimate

    # Kept, not recomputed every reading, until the 5-minute identity check reads the real end.
    await timer.poll(_data(timer.expiry), seconds=240)
    assert hass.states.get(NEXT_EVENT).state == estimate
    await timer.poll(_data(timer.expiry), seconds=120)
    assert timer.rows == [(estimate, True), (_shown(timer.expiry), True)]


async def test_a_new_timer_reads_data_again_and_a_timer_at_startup_needs_no_second_read(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    timer = await _timer_setup(hass, entry, geyser, freezer)
    timer.expiry = _device_now() + 10 * 60
    await timer.poll(_data(timer.expiry), seconds=5)
    # Restarted for longer (`remaining` rises), then for less (it no longer fits the end kept).
    for minutes in (40, 5):
        timer.expiry = _device_now() + minutes * 60 + 30
        await timer.poll(_data(timer.expiry), seconds=5)
        assert hass.states.get(NEXT_EVENT).state == _shown(timer.expiry)
    assert timer.data_reads == 3

    # Home Assistant starts while a timer runs: setup's identity check already read the end.
    await hass.config_entries.async_unload(entry.entry_id)
    _answer(geyser, _status(now=_device_now(after=0), remaining=4), data=_data(timer.expiry))
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert [str(call[1]) for call in geyser.mock_calls] == [
        f"http://{HOST}/data",
        f"http://{HOST}/quickStatus",
        f"http://{HOST}/api/schedules",
    ]
    assert hass.states.get(NEXT_EVENT).state == _shown(timer.expiry)


async def test_polling_sends_only_reads_through_a_read_only_client(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    timer = await _timer_setup(hass, entry, geyser, freezer)
    timer.expiry = _device_now() + 30 * 60
    sent: set[tuple[str, str]] = set()
    # A new timer's `/data` read, and a minute of polls up to the next schedules read.
    for _ in range(61):
        await timer.poll(_data(timer.expiry))
        sent |= {(method.upper(), url.path) for method, url, *_ in geyser.mock_calls}

    assert sent == {("GET", "/quickStatus"), ("GET", "/data"), ("GET", "/api/schedules")}
    assert entry.runtime_data.client.read_only


LOAD_SHEDDING_ENTITY_IDS = (
    "binary_sensor.kitchen_gas_load_shedding",
    "sensor.kitchen_gas_failed_ignitions",
    "sensor.kitchen_gas_load_shedding_time",
    "sensor.kitchen_gas_retry",
)


async def _wait(hass: HomeAssistant, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory) -> None:
    """A whole 10-minute wait after a failed ignition, read every second."""
    for second in range(600):
        _answer(geyser, _status(gas=0, lsMin=-(-(600 - second) // 60)))
        await _tick(hass, freezer)


async def test_load_shedding_counts_failures_and_time_with_few_history_rows(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    await _setup(hass, entry)
    changes: dict[str, list[str]] = {entity_id: [] for entity_id in LOAD_SHEDDING_ENTITY_IDS}

    def record(event: Event[EventStateChangedData]) -> None:
        new_state = event.data["new_state"]
        if event.data["entity_id"] in changes and new_state is not None:
            changes[event.data["entity_id"]].append(new_state.state)

    hass.bus.async_listen("state_changed", record)
    time = hass.states.get("sensor.kitchen_gas_load_shedding_time")
    assert (time.attributes["unit_of_measurement"], time.attributes["state_class"]) == ("min", "total_increasing")
    assert hass.states.get("sensor.kitchen_gas_failed_ignitions").attributes["state_class"] == "total_increasing"

    await _wait(hass, geyser, freezer)
    retry = changes["sensor.kitchen_gas_retry"][0]
    # The retry fails: gas is 1 for one reading, then the next wait.
    _answer(geyser, _status(gas=1, lsMin=0))
    await _tick(hass, freezer)
    await _wait(hass, geyser, freezer)
    _answer(geyser, _status(gas=1, lsMin=0))
    await _tick(hass, freezer)

    assert dt_util.parse_datetime(retry) is not None
    # 1,202 readings, but only a few rows each: the totals change once per failure and once per wait.
    assert changes == {
        "binary_sensor.kitchen_gas_load_shedding": [STATE_ON, STATE_OFF, STATE_ON, STATE_OFF],
        "sensor.kitchen_gas_failed_ignitions": ["1", "2"],
        "sensor.kitchen_gas_load_shedding_time": ["10.0", "20.0"],
        "sensor.kitchen_gas_retry": [retry, STATE_UNKNOWN, changes["sensor.kitchen_gas_retry"][2], STATE_UNKNOWN],
    }


async def test_load_shedding_totals_continue_from_their_restored_values(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    mock_restore_cache_with_extra_data(
        hass,
        [
            (
                State("sensor.kitchen_gas_failed_ignitions", "4"),
                {"native_value": 4, "native_unit_of_measurement": None},
            ),
            (
                State("sensor.kitchen_gas_load_shedding_time", "45.5"),
                {"native_value": 45.5, "native_unit_of_measurement": "min"},
            ),
        ],
    )
    await _setup(hass, entry)
    assert hass.states.get("sensor.kitchen_gas_failed_ignitions").state == "4"
    assert hass.states.get("sensor.kitchen_gas_load_shedding_time").state == "45.5"

    _answer(geyser, _status(gas=0, lsMin=10))
    await _tick(hass, freezer, 1)
    _answer(geyser, _status(gas=1, lsMin=0))
    await _tick(hass, freezer, 1)

    assert hass.states.get("sensor.kitchen_gas_failed_ignitions").state == "5"
    assert hass.states.get("sensor.kitchen_gas_load_shedding_time").state == "45.5"


@pytest.mark.parametrize(("mode", "confirm"), [("off", 1), ("standard", 3), ("enhanced", 5), ("aggressive", 8)])
async def test_temperature_options_apply_on_next_poll_and_confirm_repeated_values(
    hass: HomeAssistant,
    entry: MockConfigEntry,
    geyser: AiohttpClientMocker,
    freezer: FrozenDateTimeFactory,
    mode: str,
    confirm: int,
) -> None:
    await _setup(hass, entry)
    coordinator = entry.runtime_data
    result = await hass.config_entries.options.async_init(entry.entry_id)
    key = next(iter(result["data_schema"].schema))
    assert str(key) == "temperature_filter"
    assert key.default() == "standard"
    result = await hass.config_entries.options.async_configure(result["flow_id"], {str(key): mode})
    assert result["type"] == "create_entry"
    assert entry.options["temperature_filter"] == mode
    assert entry.runtime_data is coordinator
    for _ in range(10):
        await _poll(hass, geyser, freezer, 43.1)
    for _ in range(confirm - 1):
        await _poll(hass, geyser, freezer, 53.1)
        assert hass.states.get("sensor.kitchen_temperature_top").state == "43.1"
        assert coordinator.data.top == 53.1
    await _poll(hass, geyser, freezer, 53.1)
    top = float(hass.states.get("sensor.kitchen_temperature_top").state)
    assert top == 53.1 if mode == "off" else 43.1 < top < 53.1
    assert hass.states.get("sensor.kitchen_temperature_bottom").state == "40.7"
    assert coordinator.wifi_rssi == -65
    reopened = await hass.config_entries.options.async_init(entry.entry_id)
    assert next(iter(reopened["data_schema"].schema)).default() == mode


async def test_enhanced_keeps_raw_spike_and_reports_fault_without_resetting_history(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    entry.add_to_hass(hass)
    hass.config_entries.async_update_entry(entry, options={"temperature_filter": "enhanced"})
    er.async_get(hass).async_get_or_create(
        "sensor",
        DOMAIN,
        f"{MAC}_temperature_bottom_raw",
        config_entry=entry,
        suggested_object_id="kitchen_temperature_bottom_raw",
    )
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    for _ in range(10):
        await _tick(hass, freezer)
    _answer(geyser, _status(bottomOk=0))
    await _tick(hass, freezer)
    bottom = "sensor.kitchen_temperature_bottom"
    assert hass.states.get(bottom).state == STATE_UNKNOWN
    assert hass.states.get(bottom + "_raw").state == STATE_UNKNOWN
    assert hass.states.get("binary_sensor.kitchen_temperature_bottom_ok").state == STATE_OFF
    _answer(geyser, _status(bottom=77.7))
    for _ in range(4):
        await _tick(hass, freezer)
        assert hass.states.get(bottom).state == "40.7"
        assert hass.states.get(bottom + "_raw").state == "77.7"
        assert hass.states.get("binary_sensor.kitchen_temperature_bottom_ok").state == STATE_ON
    _answer(geyser)
    await _tick(hass, freezer)
    assert hass.states.get(bottom).state == "40.7"


async def test_variation_history_per_probe_across_modes_reload_and_expiry(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    await _setup(hass, entry)
    top = "sensor.kitchen_temperature_top_variation"
    bottom = "sensor.kitchen_temperature_bottom_variation"
    hass.config_entries.async_update_entry(entry, options={"temperature_filter": "enhanced"})
    for _ in range(8):
        await _tick(hass, freezer)
    for value in [49.1, 49.1, 43.1, 40.1, 43.1, 38.1, 43.1, 47.1, 43.1]:
        await _poll(hass, geyser, freezer, value)
    state = hass.states.get(top)
    assert state.state == "6.0"
    attrs = state.attributes
    assert {"top_1", "top_2", "top_3", "last_incident"} <= state.state_info["unrecorded_attributes"]
    assert attrs["total_incidents"] == 4
    assert attrs["rejected_samples"] == 5
    assert attrs["spikes"] == attrs["dips"] == 2
    assert [attrs[f"top_{i}"]["variation"] for i in range(1, 4)] == [6.0, 5.0, 4.0]
    assert attrs["top_1"]["sequence"] == [43.1, 49.1, 43.1]
    assert attrs["top_1"]["decision"] == "rejected"
    assert attrs["top_1"]["seconds_between_extremes"] == 1
    assert hass.states.get(bottom).attributes["total_incidents"] == 0
    hass.config_entries.async_update_entry(entry, options={"temperature_filter": "off"})
    await _tick(hass, freezer)
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert hass.states.get(top).attributes["total_incidents"] == 4
    assert hass.states.get(top).attributes["top_1"] == attrs["top_1"]
    _answer(geyser, _status(bottom=47.7))
    await _tick(hass, freezer)
    assert hass.states.get(bottom).attributes["top_1"]["decision"] == "unfiltered"
    _answer(geyser)
    await _tick(hass, freezer)
    await _tick(hass, freezer, 86400 - 8)
    assert hass.states.get(top).state == "5.0"
    assert hass.states.get(top).attributes["top_3"]["variation"] == 3.0
    await _tick(hass, freezer, 10)
    assert hass.states.get(top).state == "0.0"
    assert "top_1" not in hass.states.get(top).attributes
    assert hass.states.get(bottom).attributes["total_incidents"] == 0


async def test_variation_dropout_and_recovery_with_temperature_unit_conversion(
    hass: HomeAssistant, entry: MockConfigEntry, geyser: AiohttpClientMocker, freezer: FrozenDateTimeFactory
) -> None:
    hass.config.units = US_CUSTOMARY_SYSTEM
    await _setup(hass, entry)
    _answer(geyser, _status(bottomOk=0, bottom=-273))
    await _tick(hass, freezer)
    bottom = "sensor.kitchen_temperature_bottom_variation"
    assert hass.states.get(bottom).attributes["dropouts"] == 1
    assert "top_1" not in hass.states.get(bottom).attributes
    _answer(geyser, _status(bottom=45.7))
    await _tick(hass, freezer)
    _answer(geyser)
    await _tick(hass, freezer)
    state = hass.states.get(bottom)
    assert state.attributes["total_incidents"] == 1
    assert state.attributes["top_1"]["minimum"] == 105.3
    assert state.attributes["top_1"]["variation"] == 9.0
    assert float(state.state) == 9.0
