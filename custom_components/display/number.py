from __future__ import annotations

from homeassistant.components.number import NumberEntity, NumberMode
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import PERCENTAGE, EntityCategory
from homeassistant.helpers.entity import DeviceInfo

from .const import COLOR_SETTINGS, COLORS, DOMAIN


async def async_setup_entry(hass, entry: ConfigEntry, async_add_entities):
    async_add_entities(
        ColorNumber(entry, f"{color}_{setting}")
        for color in COLORS
        for setting in COLOR_SETTINGS
    )


class ColorNumber(NumberEntity):
    """The saturation or hue of one color, kept in the entry options.

    The profile's light puts all six in its matrix (helpers.color_matrix)."""

    _attr_should_poll = False
    _attr_has_entity_name = True
    _attr_entity_category = EntityCategory.CONFIG
    _attr_mode = NumberMode.SLIDER
    _attr_native_min_value = -50
    _attr_native_max_value = 50
    _attr_native_step = 1
    _attr_native_unit_of_measurement = PERCENTAGE

    def __init__(self, entry: ConfigEntry, key: str) -> None:
        self._entry = entry
        self._key = key
        self._attr_translation_key = key
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, entry.entry_id)})

    @property
    def native_value(self) -> float:
        return self._entry.options.get(self._key, 0)

    async def async_set_native_value(self, value: float) -> None:
        self.hass.config_entries.async_update_entry(
            self._entry, options={**self._entry.options, self._key: value}
        )

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(self._entry.add_update_listener(self._async_updated))

    async def _async_updated(self, hass, entry) -> None:
        self.async_write_ha_state()
