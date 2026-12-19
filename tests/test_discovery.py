"""The scan: Home Assistant's DHCP and mDNS candidates, probed by pyezgeyser's scan one at a time."""

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any
from unittest.mock import AsyncMock, patch

from custom_components.ezgeyser.api import READS, async_get_limiter
from custom_components.ezgeyser.discovery import async_scan
from pyezgeyser import GeyserResponseError, Identity
from pyezgeyser.discovery import MAX_PROBES

from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession


def _identity(mac: str) -> Identity:
    return Identity(mac=mac, hostname=f"ezgeyser-{mac.replace(':', '').upper()}")


class Probe:
    """Stands in for pyezgeyser's probe: records each host and its arguments, and answers from `answers`."""

    def __init__(self, answers: dict[str, Identity]) -> None:
        self.answers = answers
        self.hosts: list[str] = []
        self.kwargs: list[dict[str, Any]] = []

    async def __call__(self, host: str, **kwargs: Any) -> Identity:
        self.hosts.append(host)
        self.kwargs.append(kwargs)
        if host not in self.answers:
            raise GeyserResponseError("HTTP 404")
        return self.answers[host]


@contextmanager
def _candidates(dhcp: list[tuple[str, str]], mdns: list[tuple[str, str]], probe: Probe) -> Iterator[None]:
    with (
        patch("custom_components.ezgeyser.discovery._dhcp_candidates", return_value=dhcp),
        patch("custom_components.ezgeyser.discovery._mdns_candidates", AsyncMock(return_value=mdns)),
        patch("pyezgeyser.discovery.probe", probe),
    ):
        yield


async def test_scan_puts_ezgeyser_names_first_and_drops_public_and_duplicate_hosts(hass: HomeAssistant) -> None:
    dhcp = [("printer", "192.168.1.20"), ("ezgeyser-aabbccddeeff", "192.168.1.30")]
    mdns = [("Printer._http._tcp.local.", "192.168.1.20"), ("ezgeyser-1._http._tcp.local.", "192.168.1.31"),
            ("cloud._http._tcp.local.", "8.8.8.8")]  # fmt: skip
    probe = Probe({"192.168.1.31": _identity("aa:aa:aa:aa:aa:01")})
    with _candidates(dhcp, mdns, probe):
        found = await async_scan(hass, skip_hosts=set(), skip_macs=set())

    assert probe.hosts == ["192.168.1.30", "192.168.1.31", "192.168.1.20"]
    assert [(f.host, f.identity.mac) for f in found] == [("192.168.1.31", "aa:aa:aa:aa:aa:01")]
    # Through Home Assistant's session and the integration's one limiter, limited to the integration's four reads.
    assert probe.kwargs[0]["session"] is async_get_clientsession(hass)
    assert probe.kwargs[0]["limiter"] is async_get_limiter(hass)
    assert probe.kwargs[0]["reads"] == READS


async def test_scan_probes_one_at_a_time_skips_added_geysers_and_reports_each_once(hass: HomeAssistant) -> None:
    candidates = [(host, host) for host in ("10.0.0.1", "10.0.0.2", "10.0.0.3", "10.0.0.4", "10.0.0.5")]
    probe = Probe(
        {
            "10.0.0.2": _identity("aa:aa:aa:aa:aa:01"),
            "10.0.0.3": _identity("aa:aa:aa:aa:aa:02"),  # already added
            "10.0.0.4": _identity("aa:aa:aa:aa:aa:01"),  # the same geyser on a second address
            "10.0.0.5": _identity("aa:aa:aa:aa:aa:03"),
        }
    )
    with _candidates(candidates, [], probe):
        found = await async_scan(hass, skip_hosts={"10.0.0.1"}, skip_macs={"aa:aa:aa:aa:aa:02"})

    assert probe.hosts == ["10.0.0.2", "10.0.0.3", "10.0.0.4", "10.0.0.5"]
    assert [(f.host, f.identity.mac) for f in found] == [
        ("10.0.0.2", "aa:aa:aa:aa:aa:01"),
        ("10.0.0.5", "aa:aa:aa:aa:aa:03"),
    ]


async def test_scan_stops_after_the_probe_budget(hass: HomeAssistant) -> None:
    candidates = [(f"10.0.0.{n}", f"10.0.0.{n}") for n in range(1, 20)]
    probe = Probe({})
    with _candidates(candidates, [], probe):
        assert await async_scan(hass, skip_hosts=set(), skip_macs=set()) == []

    assert len(probe.hosts) == MAX_PROBES
