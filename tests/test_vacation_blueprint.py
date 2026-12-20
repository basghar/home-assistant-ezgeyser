"""Run the vacation blueprint through Home Assistant's automation engine."""

import asyncio
from collections.abc import AsyncIterator
from datetime import timedelta
from pathlib import Path
from shutil import copyfile

from freezegun.api import FrozenDateTimeFactory
import pytest
from pytest_homeassistant_custom_component.common import async_fire_time_changed

from homeassistant.const import ATTR_UNIT_OF_MEASUREMENT
from homeassistant.core import HomeAssistant, ServiceCall, callback
from homeassistant.setup import async_setup_component
from homeassistant.util.dt import utcnow

INPUTS = {
    "bottom_temperature": "sensor.kitchen_temperature_bottom",
    "temperature_target": "sensor.kitchen_temperature_target",
    "bottom_ok": "binary_sensor.kitchen_temperature_bottom_ok",
    "vacation_switch": "switch.kitchen_vacation_mode",
}


def _install_blueprint(path: Path) -> None:
    path.parent.mkdir(parents=True)
    copyfile(Path(__file__).resolve().parents[1] / "blueprints" / path.name, path)


def _mock_switch(hass: HomeAssistant, state: str) -> list[ServiceCall]:
    calls: list[ServiceCall] = []

    @callback
    def record_call(call: ServiceCall) -> None:
        calls.append(call)
        hass.states.async_set(INPUTS["vacation_switch"], state)

    hass.services.async_register("switch", f"turn_{state}", record_call)
    return calls


@pytest.fixture
async def automation_config(hass: HomeAssistant, tmp_path: Path) -> AsyncIterator[dict]:
    hass.config.config_dir = str(tmp_path)
    blueprint = tmp_path / "blueprints" / "automation" / "vacation_temperature.yaml"
    await hass.async_add_executor_job(_install_blueprint, blueprint)
    yield {"automation": [{"alias": "Vacation test", "use_blueprint": {"path": blueprint.name, "input": dict(INPUTS)}}]}
    if hass.states.get("automation.vacation_test") is not None:
        await hass.services.async_call(
            "automation", "turn_off", {"entity_id": "automation.vacation_test"}, blocking=True
        )


async def _flush_callbacks() -> None:
    # Let scheduled callbacks run without waiting for the automation's frozen-time timeout.
    for _ in range(10):
        await asyncio.sleep(0)


async def _tick(hass: HomeAssistant, freezer: FrozenDateTimeFactory, seconds: int) -> None:
    await _flush_callbacks()
    freezer.tick(timedelta(seconds=seconds))
    async_fire_time_changed(hass)
    await _flush_callbacks()


@pytest.mark.parametrize(
    ("offset", "resume", "unit", "target", "upper", "lower", "unset", "fallback_upper", "fallback_lower"),
    [
        # The default offsets, -3°C (-5.4°F) below the target and -5°C (-9°F) below that.
        (None, None, "°C", 60, 57, 52, 0, 52, 47),
        (None, None, "°F", 140, 134.6, 125.6, 32, 125.6, 116.6),
        # A chosen pause offset moves both limits.
        (-1, None, "°C", 60, 59, 54, 0, 54, 49),
        (-1, None, "°F", 140, 138.2, 129.2, 32, 129.2, 120.2),
        (-2.5, None, "°C", 60, 57.5, 52.5, 0, 52.5, 47.5),
        (-6, None, "°C", 60, 54, 49, 0, 49, 44),
        # A chosen resume offset, below the pause point.
        (None, -7, "°C", 60, 57, 50, 0, 52, 45),
        (None, -10, "°F", 140, 134.6, 116.6, 32, 125.6, 107.6),
        (-1, -10, "°C", 60, 59, 49, 0, 54, 44),
    ],
)
async def test_blueprint_applies_the_band_and_cancels_if_inputs_become_invalid(
    hass: HomeAssistant,
    freezer: FrozenDateTimeFactory,
    automation_config: dict,
    offset: float | None,
    resume: float | None,
    unit: str,
    target: float,
    upper: float,
    lower: float,
    unset: float,
    fallback_upper: float,
    fallback_lower: float,
) -> None:
    inputs = automation_config["automation"][0]["use_blueprint"]["input"]
    if offset is not None:
        inputs["pause_offset"] = offset
    if resume is not None:
        inputs["resume_offset"] = resume
    freezer.move_to(utcnow().replace(second=1, microsecond=0))
    attributes = {ATTR_UNIT_OF_MEASUREMENT: unit}
    hass.states.async_set(INPUTS["bottom_temperature"], str(upper - 0.1), attributes)
    hass.states.async_set(INPUTS["temperature_target"], str(target), attributes)
    hass.states.async_set(INPUTS["bottom_ok"], "on")
    hass.states.async_set(INPUTS["vacation_switch"], "off")
    turn_on = _mock_switch(hass, "on")
    turn_off = _mock_switch(hass, "off")

    assert await async_setup_component(hass, "automation", automation_config)
    await hass.async_block_till_done()

    # Just below the upper threshold there is no action, even after the full hold time.
    await _tick(hass, freezer, 4)
    await _tick(hass, freezer, 30)
    assert not turn_on

    # A sensor fault cancels the pending action after reaching the threshold.
    hass.states.async_set(INPUTS["bottom_temperature"], str(upper), attributes)
    await _tick(hass, freezer, 5)
    await _tick(hass, freezer, 10)
    hass.states.async_set(INPUTS["bottom_ok"], "off")
    await hass.async_block_till_done()
    await _tick(hass, freezer, 20)
    assert not turn_on
    hass.states.async_set(INPUTS["bottom_ok"], "on")
    await _tick(hass, freezer, 29)
    assert not turn_on
    await _tick(hass, freezer, 1)
    assert len(turn_on) == 1
    assert turn_on[0].data["entity_id"] == [INPUTS["vacation_switch"]]

    # Inside the band vacation stays on. Reaching the lower threshold allows heating again.
    hass.states.async_set(INPUTS["vacation_switch"], "on")
    hass.states.async_set(INPUTS["bottom_temperature"], str(lower + 0.1), attributes)
    await _tick(hass, freezer, 5)
    await _tick(hass, freezer, 30)
    assert not turn_off
    hass.states.async_set(INPUTS["bottom_temperature"], str(lower), attributes)
    await _tick(hass, freezer, 5)
    await _tick(hass, freezer, 30)
    assert len(turn_off) == 1
    assert turn_off[0].data["entity_id"] == [INPUTS["vacation_switch"]]

    # An unavailable reading prevents changes. A reported zero uses the fixed 55°C target.
    hass.states.async_set(INPUTS["temperature_target"], "unavailable", attributes)
    hass.states.async_set(INPUTS["vacation_switch"], "on")
    hass.states.async_set(INPUTS["bottom_temperature"], str(fallback_lower), attributes)
    await _tick(hass, freezer, 5)
    await _tick(hass, freezer, 30)
    assert len(turn_off) == 1
    hass.states.async_set(INPUTS["temperature_target"], str(unset), attributes)
    await _tick(hass, freezer, 5)
    await _tick(hass, freezer, 30)
    assert len(turn_off) == 2

    hass.states.async_set(INPUTS["vacation_switch"], "off")
    hass.states.async_set(INPUTS["bottom_temperature"], str(fallback_upper), attributes)
    await _tick(hass, freezer, 5)
    await _tick(hass, freezer, 30)
    assert len(turn_on) == 2

    # Jumping to the target requests vacation immediately, including while a below-target hold is pending.
    hass.states.async_set(INPUTS["bottom_temperature"], str(upper - 0.1), attributes)
    hass.states.async_set(INPUTS["temperature_target"], str(target), attributes)
    hass.states.async_set(INPUTS["vacation_switch"], "off")
    await _flush_callbacks()
    hass.states.async_set(INPUTS["bottom_temperature"], str(target), attributes)
    await _flush_callbacks()
    assert len(turn_on) == 3

    hass.states.async_set(INPUTS["bottom_temperature"], str(upper), attributes)
    hass.states.async_set(INPUTS["vacation_switch"], "off")
    await _tick(hass, freezer, 10)
    assert len(turn_on) == 3
    hass.states.async_set(INPUTS["bottom_temperature"], str(target), attributes)
    await _flush_callbacks()
    assert len(turn_on) == 4
