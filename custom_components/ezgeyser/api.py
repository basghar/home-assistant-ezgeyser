"""Poll geysers read-only and send explicit vacation-mode commands through pyezgeyser.

Every client goes through Home Assistant's shared HTTP session and one lock shared by every geyser and every flow, so
only one request is in flight at a time (see "How it polls" in the README). `.local` names are resolved over Home
Assistant's own mDNS instance, then the system resolver, as Home Assistant's session resolves them.
"""

import asyncio
import socket
from typing import Final

from pyezgeyser import GeyserClient
from pyezgeyser.const import CLOUD_STATUS_PATH, DATA_PATH, QUICK_STATUS_PATH, SCHEDULES_PATH

from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN

# The only paths a client may request: `/wifiData`, which carries the geyser's Wi-Fi settings, is not among them.
READS: Final = frozenset({QUICK_STATUS_PATH, DATA_PATH, CLOUD_STATUS_PATH, SCHEDULES_PATH})

_LIMITER: HassKey[asyncio.Lock] = HassKey(f"{DOMAIN}_limiter")
# Leaves the system resolver part of the client's 3-second timeout.
_MDNS_TIMEOUT_MS: Final = 2000


def async_get_limiter(hass: HomeAssistant) -> asyncio.Lock:
    """The lock that keeps one request in flight across every geyser and every flow."""
    return hass.data.setdefault(_LIMITER, asyncio.Lock())


def async_get_client(hass: HomeAssistant, host: str) -> GeyserClient:
    """Build the read-only client used by polling and setup."""
    return _async_make_client(hass, host, read_only=True, reads=READS)


async def async_set_vacation(hass: HomeAssistant, host: str, on: bool) -> bool:
    """Send the only write operation exposed by the integration."""
    client = _async_make_client(hass, host, read_only=False, reads=frozenset())
    return await client.set_vacation(on)


def _async_make_client(hass: HomeAssistant, host: str, *, read_only: bool, reads: frozenset[str]) -> GeyserClient:

    async def resolve(name: str) -> list[str]:
        return await _async_resolve(hass, name)

    return GeyserClient(
        host,
        session=async_get_clientsession(hass),
        limiter=async_get_limiter(hass),
        read_only=read_only,
        reads=reads,
        resolver=resolve,
    )


async def _async_resolve(hass: HomeAssistant, name: str) -> list[str]:
    """The addresses of a `.local` name; pyezgeyser keeps only local-network ones and tries IPv4 first."""
    from zeroconf import AddressResolver  # type: ignore[attr-defined]  # public, though not in `__all__`

    from homeassistant.components import zeroconf as ha_zeroconf

    aiozc = await ha_zeroconf.async_get_async_instance(hass)
    info = AddressResolver(f"{name}.")
    if info.load_from_cache(aiozc.zeroconf) or await info.async_request(aiozc.zeroconf, _MDNS_TIMEOUT_MS):
        return info.parsed_addresses()
    try:
        answers = await hass.loop.getaddrinfo(name, None, type=socket.SOCK_STREAM)
    except OSError:
        return []
    return [str(sockaddr[0]) for _family, _type, _proto, _name, sockaddr in answers]
