DOMAIN = "display"

CONF_NAME = "name"
CONF_CORRECTION = "color_correction"

# The color settings are kept in the entry options as <color>_<setting>, in %
COLORS = ("red", "green", "blue")
COLOR_SETTINGS = ("saturation", "hue")


def white_signal(entry) -> str:
    """Sent when the profile's white changes."""
    return f"{DOMAIN}_{entry.entry_id}_white"


MIN_KELVIN = 2000
MAX_KELVIN = 12000
DEFAULT_KELVIN = 6500

ATTR_RGB_GAIN = "rgb_gain"
ATTR_RGB_MATRIX = "rgb_matrix"

FRONTEND_SCRIPT_URL = "/display/display.js"
