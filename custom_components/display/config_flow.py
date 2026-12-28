from __future__ import annotations

from typing import Any, Dict, Optional

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.helpers.selector import TextSelector, TextSelectorConfig

from .const import CONF_NAME, DOMAIN


def _build_schema(d: Dict[str, Any]) -> vol.Schema:
    return vol.Schema(
        {
            vol.Required(CONF_NAME, default=d.get(CONF_NAME, "")): TextSelector(
                TextSelectorConfig(multiline=False)
            ),
        }
    )


class DisplayConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Each entry is a named profile: a white-point and a brightness slider
    that any number of devices can bind to on the display-card."""

    VERSION = 1

    async def async_step_user(self, user_input: Optional[Dict[str, Any]] = None):
        errors: Dict[str, str] = {}
        if user_input is not None:
            if name := user_input[CONF_NAME].strip():
                return self.async_create_entry(title=name, data={CONF_NAME: name})
            errors[CONF_NAME] = "required"
        return self.async_show_form(
            step_id="user", data_schema=_build_schema(user_input or {}), errors=errors
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: config_entries.ConfigEntry):
        return OptionsFlow(config_entry)


class OptionsFlow(config_entries.OptionsFlow):
    def __init__(self, entry: config_entries.ConfigEntry) -> None:
        self.entry = entry

    async def async_step_init(self, user_input: Optional[Dict[str, Any]] = None):
        errors: Dict[str, str] = {}
        if user_input is not None:
            if name := user_input[CONF_NAME].strip():
                # The flow result only sets the options; the device is named
                # after the entry title. One update for both = one reload.
                options = {**self.entry.options, CONF_NAME: name}
                self.hass.config_entries.async_update_entry(
                    self.entry, title=name, options=options
                )
                return self.async_create_entry(title="", data=options)
            errors[CONF_NAME] = "required"
        # the title is current even after a rename on the integrations page
        defaults = user_input or {CONF_NAME: self.entry.title}
        return self.async_show_form(
            step_id="init", data_schema=_build_schema(defaults), errors=errors
        )
