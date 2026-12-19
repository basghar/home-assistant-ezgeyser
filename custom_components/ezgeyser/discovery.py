"""The scan behind "leave the address empty": pyezgeyser's scan, fed by Home Assistant's own discovery.

Like the scan in the companion Android app: the candidates are hosts that browsed as `_http._tcp` over mDNS, plus hosts
that Home Assistant's DHCP watcher saw named `ezgeyser-*`. pyezgeyser's `scan` probes them **one at a time**
(`/cloudStatus`, then `/data`), `ezgeyser`-named ones first, at most `MAX_PROBES` of them, skipping addresses and
geysers already added and reporting each geyser once. The whole scan, browsing included, takes at most `SCAN_TIMEOUT`
seconds.

Nothing here sweeps a subnet: a device gets a request only if it advertised itself.
"""

import asyncio

from pyezgeyser import FoundGeyser
from pyezgeyser.discovery import HTTP_SERVICE, MAX_PROBES, NAME_PREFIX, SCAN_TIMEOUT, scan

from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import READS, async_get_limiter
from .const import SCAN_BROWSE_SECONDS

_RESOLVE_TIMEOUT_MS = 1000


async def async_scan(hass: HomeAssistant, skip_hosts: set[str], skip_macs: set[str]) -> list[FoundGeyser]:
    """The geysers that answer and are not added yet, in the order they were found."""
    loop = asyncio.get_running_loop()
    deadline = loop.time() + SCAN_TIMEOUT
    try:
        async with asyncio.timeout_at(deadline):
            candidates = [*_dhcp_candidates(hass), *await _mdns_candidates(hass)]
    except TimeoutError:
        return []
    return await scan(
        candidates,
        max_probes=MAX_PROBES,
        timeout=max(deadline - loop.time(), 0.0),
        skip_hosts=skip_hosts,
        skip_macs=skip_macs,
        session=async_get_clientsession(hass),
        limiter=async_get_limiter(hass),
        reads=READS,
    )


def _dhcp_candidates(hass: HomeAssistant) -> list[tuple[str, str]]:
    if "dhcp" not in hass.config.components:
        return []
    from homeassistant.components import dhcp

    return [(info.hostname, info.ip) for info in dhcp.async_discovered_service_info(hass)]


async def _mdns_candidates(hass: HomeAssistant) -> list[tuple[str, str]]:
    if "zeroconf" not in hass.config.components:
        return []
    from zeroconf import IPVersion, ServiceStateChange, Zeroconf
    from zeroconf.asyncio import AsyncServiceBrowser, AsyncServiceInfo

    from homeassistant.components import zeroconf as ha_zeroconf

    aiozc = await ha_zeroconf.async_get_async_instance(hass)
    names: set[str] = set()

    def on_change(zeroconf: Zeroconf, service_type: str, name: str, state_change: ServiceStateChange) -> None:
        if state_change is not ServiceStateChange.Removed:
            names.add(name)

    browser = AsyncServiceBrowser(aiozc.zeroconf, HTTP_SERVICE, handlers=[on_change])
    try:
        await asyncio.sleep(SCAN_BROWSE_SECONDS)
    finally:
        await browser.async_cancel()

    candidates: list[tuple[str, str]] = []
    for name in sorted(names, key=lambda n: not n.lower().startswith(NAME_PREFIX)):
        info = AsyncServiceInfo(HTTP_SERVICE, name)
        if not info.load_from_cache(aiozc.zeroconf):
            await info.async_request(aiozc.zeroconf, _RESOLVE_TIMEOUT_MS)
        candidates.extend((name, address) for address in info.parsed_addresses(IPVersion.V4Only))
    return candidates
