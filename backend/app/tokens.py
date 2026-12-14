"""Mint the operator's LiveKit access token.

The token carries the brief as **explicit agent-dispatch metadata**: when the
operator connects and creates the room, LiveKit dispatches the `dragoman` agent
into it and hands it this metadata as job context. That is how the English brief
reaches the German-speaking agent without any shared global state.
"""

from __future__ import annotations

import json

from livekit import api

from .config import AGENT_NAME, LIVEKIT_API_KEY, LIVEKIT_API_SECRET


def operator_token(
    *,
    room: str,
    identity: str,
    call_metadata: dict,
    can_publish: bool = True,
) -> str:
    token = (
        api.AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
        .with_identity(identity)
        .with_name("Operator")
        .with_grants(
            api.VideoGrants(
                room_join=True,
                room=room,
                can_publish=can_publish,
                can_subscribe=True,
                can_publish_data=True,
            )
        )
        .with_room_config(
            api.RoomConfiguration(
                agents=[
                    api.RoomAgentDispatch(
                        agent_name=AGENT_NAME,
                        metadata=json.dumps(call_metadata),
                    )
                ]
            )
        )
    )
    return token.to_jwt()
