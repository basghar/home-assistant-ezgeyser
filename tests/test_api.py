"""The client glue: pyezgeyser's client, read-only and limited to four reads, on Home Assistant's session and limiter."""

from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

from aiohttp import ClientError
from custom_components.ezgeyser.api import READS, async_get_client, async_get_limiter
from pyezgeyser import GeyserConnectionError, GeyserError, GeyserResponseError, RequestRefused
from pyezgeyser.const import MAX_BODY_BYTES, READ_PATHS
import pytest
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker

from homeassistant.core import HomeAssistant

from .conftest import HOST, MAC, QUICK_STATUS

LOCAL_NAME = "ezgeyser-70041d123456.local"


def test_the_reads_are_the_four_this_integration_needs() -> None:
    assert frozenset({"/quickStatus", "/data", "/cloudStatus", "/api/schedules"}) == READS


async def test_clients_are_read_only_and_share_one_limiter(hass: HomeAssistant) -> None:
    first, second = async_get_client(hass, HOST), async_get_client(hass, "192.168.50.52")

    assert first.read_only
    assert second.read_only
    assert first._limiter is second._limiter is async_get_limiter(hass)


@pytest.mark.parametrize("path", sorted(READ_PATHS - READS))
async def test_every_other_read_is_refused_before_a_request(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, path: str
) -> None:
    with pytest.raises(RequestRefused):
        await async_get_client(hass, HOST).get_json(path)

    assert aioclient_mock.call_count == 0


@pytest.mark.parametrize("host", ["8.8.8.8", "example.com"])
async def test_a_host_off_the_local_network_is_refused(hass: HomeAssistant, host: str) -> None:
    with pytest.raises(RequestRefused):
        async_get_client(hass, host)


async def test_probe_asks_cloud_status_then_data(hass: HomeAssistant, geyser: AiohttpClientMocker) -> None:
    identity = await async_get_client(hass, HOST).probe()

    assert identity.mac == MAC
    assert [str(call[1]) for call in geyser.mock_calls] == [f"http://{HOST}/cloudStatus", f"http://{HOST}/data"]
    headers = {"Accept": "application/json", "Accept-Encoding": "identity", "Connection": "close"}
    assert geyser.mock_calls[0][3] == headers


async def test_probe_of_a_stranger_costs_one_request(hass: HomeAssistant, aioclient_mock: AiohttpClientMocker) -> None:
    aioclient_mock.get(f"http://{HOST}/cloudStatus", text="<html>printer</html>")

    with pytest.raises(GeyserResponseError):
        await async_get_client(hass, HOST).probe()

    assert aioclient_mock.call_count == 1


@pytest.mark.parametrize(
    ("kwargs", "error"),
    [
        ({"status": 500}, GeyserResponseError),
        ({"status": 302}, GeyserResponseError),
        ({"content": b"x" * (MAX_BODY_BYTES + 1)}, GeyserResponseError),
        ({"content": b"<html>"}, GeyserResponseError),
        ({"exc": ClientError()}, GeyserConnectionError),
        ({"exc": TimeoutError()}, GeyserConnectionError),
    ],
)
async def test_quick_status_failures_raise_geyser_errors(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, kwargs: dict[str, Any], error: type[GeyserError]
) -> None:
    aioclient_mock.get(f"http://{HOST}/quickStatus", **kwargs)

    with pytest.raises(error):
        await async_get_client(hass, HOST).quick_status()


def _zeroconf(addresses: list[str] | None) -> tuple[Any, Any]:
    """Home Assistant's zeroconf instance, and an mDNS address resolver answering `addresses` (None: no answer)."""
    resolver = MagicMock()
    resolver.load_from_cache.return_value = False
    resolver.async_request = AsyncMock(return_value=addresses is not None)
    resolver.parsed_addresses.return_value = addresses or []
    return AsyncMock(return_value=MagicMock()), MagicMock(return_value=resolver)


async def test_a_local_name_is_resolved_over_home_assistants_mdns(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(f"http://{HOST}/quickStatus", content=QUICK_STATUS)
    instance, resolver = _zeroconf(["fe80::1", HOST])

    with (
        patch("homeassistant.components.zeroconf.async_get_async_instance", instance),
        patch("zeroconf.AddressResolver", resolver),
    ):
        status = await async_get_client(hass, LOCAL_NAME).quick_status()

    assert status.top == 43.1
    resolver.assert_called_once_with(f"{LOCAL_NAME}.")
    # Sent to the address, named in the `Host` header.
    assert str(aioclient_mock.mock_calls[0][1]) == f"http://{HOST}/quickStatus"
    assert aioclient_mock.mock_calls[0][3]["Host"] == LOCAL_NAME


async def test_a_local_name_mdns_does_not_answer_falls_back_to_the_system_resolver(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(f"http://{HOST}/quickStatus", content=QUICK_STATUS)
    instance, resolver = _zeroconf(None)
    answers = [(2, 1, 6, "", (HOST, 0))]

    with (
        patch("homeassistant.components.zeroconf.async_get_async_instance", instance),
        patch("zeroconf.AddressResolver", resolver),
        patch.object(hass.loop, "getaddrinfo", AsyncMock(return_value=answers)),
    ):
        assert (await async_get_client(hass, LOCAL_NAME).quick_status()).top == 43.1


async def test_a_local_name_without_a_local_address_does_not_connect(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker
) -> None:
    instance, resolver = _zeroconf(["8.8.8.8"])

    with (
        patch("homeassistant.components.zeroconf.async_get_async_instance", instance),
        patch("zeroconf.AddressResolver", resolver),
        pytest.raises(GeyserConnectionError),
    ):
        await async_get_client(hass, LOCAL_NAME).quick_status()

    assert aioclient_mock.call_count == 0
