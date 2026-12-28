from __future__ import annotations

from homeassistant.components.number import NumberEntity, NumberMode
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import PERCENTAGE
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from .const import COLOR_SETTINGS, COLORS, white_signal
from .entity import OptionEntity, ProfileEntity


async def async_setup_entry(hass, entry: ConfigEntry, async_add_entities):
    async_add_entities(
        [
            *(WhiteNumber(entry, channel) for channel in range(3)),
            *(
                ColorNumber(entry, f"{color}_{setting}")
                for color in COLORS
                for setting in COLOR_SETTINGS
            ),
        ]
    )


class PercentNumber(NumberEntity):
    _attr_mode = NumberMode.SLIDER
    _attr_native_step = 1
    _attr_native_unit_of_measurement = PERCENTAGE


class WhiteNumber(ProfileEntity, PercentNumber):
    """One channel of the light's white, however it was set.

    The light holds the value. Its strongest channel is always 100 %, so
    raising a channel past the others lowers those instead."""

    _attr_native_min_value = 1
    _attr_native_max_value = 100

    def __init__(self, entry: ConfigEntry, channel: int) -> None:
        super().__init__(entry, f"white_{COLORS[channel]}")
        self._channel = channel
        self._light = entry.runtime_data["light"]

    @property
    def native_value(self) -> float:
        return round(self._light.white[self._channel] * 100)

    async def async_set_native_value(self, value: float) -> None:
        self._light.async_set_white(self._channel, value / 100)

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(
            async_dispatcher_connect(
                self.hass, white_signal(self._entry), self.async_write_ha_state
            )
        )


class ColorNumber(OptionEntity, PercentNumber):
    """The saturation or hue of one color, kept in the entry options.

    The profile's light puts all six in its matrix (helpers.color_matrix)."""

    _attr_native_min_value = -50
    _attr_native_max_value = 50

    @property
    def native_value(self) -> float:
        return self._entry.options.get(self._key, 0)

    async def async_set_native_value(self, value: float) -> None:
        self._set_option(value)
