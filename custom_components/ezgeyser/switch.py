"""The optional vacation-mode switch for one ezGeyser."""

from typing import Any, override

from homeassistant.components.switch import SwitchEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .coordinator import EzGeyserConfigEntry, EzGeyserCoordinator
from .entity import EzGeyserEntity

PARALLEL_UPDATES = 1


async def async_setup_entry(
    hass: HomeAssistant, entry: EzGeyserConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    """Add the vacation-mode switch."""
    async_add_entities([EzGeyserVacationSwitch(entry.runtime_data)])


class EzGeyserVacationSwitch(EzGeyserEntity, SwitchEntity):
    """Read its state from the coordinator and write only on an explicit switch action."""

    _attr_entity_registry_enabled_default = False
    _attr_translation_key = "vacation_mode"

    def __init__(self, coordinator: EzGeyserCoordinator) -> None:
        super().__init__(coordinator, "vacation_mode")

    @property
    @override
    def available(self) -> bool:
        return self.coordinator.vacation_available

    @property
    @override
    def is_on(self) -> bool | None:
        return self.coordinator.data.vacation

    @override
    async def async_turn_on(self, **kwargs: Any) -> None:
        await self.coordinator.async_set_vacation(True)

    @override
    async def async_turn_off(self, **kwargs: Any) -> None:
        await self.coordinator.async_set_vacation(False)
