"""Create (or reuse) the outbound trunk for the local Asterisk rig.

Prints only the trunk ID on stdout so a shell script can export it:

    TRUNK_ID="$(cd backend && uv run python ../scripts/create_local_trunk.py)"

The trunk points at the Asterisk container on 127.0.0.1:5060. This is a test
trunk, not a carrier trunk; no credentials are involved.
"""

from __future__ import annotations

import asyncio
import os
import sys

from livekit import api

URL = os.getenv("LIVEKIT_URL", "ws://127.0.0.1:7880")
KEY = os.getenv("LIVEKIT_API_KEY", "devkey")
SECRET = os.getenv("LIVEKIT_API_SECRET", "secret")

NAME = "dragoman-local-asterisk"
ADDRESS = "127.0.0.1:5060"
NUMBER = "+4930000000"


async def main() -> None:
    async with api.LiveKitAPI(URL, KEY, SECRET) as lk:
        existing = await lk.sip.list_outbound_trunk(
            api.ListSIPOutboundTrunkRequest()
        )
        for trunk in existing.items:
            if trunk.name == NAME:
                print(trunk.sip_trunk_id)
                return

        trunk = await lk.sip.create_outbound_trunk(
            api.CreateSIPOutboundTrunkRequest(
                trunk=api.SIPOutboundTrunkInfo(
                    name=NAME,
                    address=ADDRESS,
                    destination_country="DE",
                    numbers=[NUMBER],
                    transport=api.SIPTransport.SIP_TRANSPORT_UDP,
                )
            )
        )
        print(trunk.sip_trunk_id)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as exc:  # noqa: BLE001 - a CLI should print, not traceback
        print(f"could not create the local trunk: {exc}", file=sys.stderr)
        raise SystemExit(1)
