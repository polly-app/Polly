"""Which voice speaks for an agent in a call (voice mode): a woman's voice for an agent that shows
as a woman, a man's for a man. The page says which (`/voice?voice=f|m`, from the agent's
character). Each agent keeps the same voice from call to call, and agents of the same gender do
not all sound alike. Without a gender the voice in Settings > Voice is used.
"""

import zlib

# Gemini Live's prebuilt voices, by how they sound. Measured on 2026-11-26 (median pitch on the live
# model): Aoede 250 Hz, Kore 276, Leda 216, Zephyr 205; Enceladus 107, Puck 123, Schedar 136,
# Orus 150, Charon 153. Fenrir (190 Hz) sounded too high to read as a man and is left out.
FEMALE = ("Aoede", "Kore", "Leda", "Zephyr")
MALE = ("Puck", "Charon", "Orus", "Enceladus", "Schedar")


def voice_for(agent_id: str, gender: str) -> str | None:
    """The voice for `agent_id` given its character's gender ("f" or "m"), or None when unknown."""
    pool = FEMALE if gender == "f" else MALE if gender == "m" else None
    if not pool:
        return None
    return pool[zlib.crc32(agent_id.encode()) % len(pool)]
