from __future__ import annotations

from homeassistant.components.switch import SwitchEntity
from homeassistant.config_entries import ConfigEntry

from .const import CONF_CORRECTION
from .entity import OptionEntity


async def async_setup_entry(hass, entry: ConfigEntry, async_add_entities):
    async_add_entities([CorrectionSwitch(entry, CONF_CORRECTION)])


class CorrectionSwitch(OptionEntity, SwitchEntity):
    """Off shows the screen's own colors; every setting keeps its value."""

    @property
    def is_on(self) -> bool:
        return self._entry.options.get(self._key, True)

    async def async_turn_on(self, **kwargs) -> None:
        self._set_option(True)

    async def async_turn_off(self, **kwargs) -> None:
        self._set_option(False)
