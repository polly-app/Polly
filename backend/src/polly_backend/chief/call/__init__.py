"""Voice mode (spec voice-mode): one voice call between the boss and an agent.

The live voice model in between is the voice of the agent, never the worker. The backend owns the
call: the live session and its tools (`tools`), the watcher that follows the work (`watcher`), the
news it gives the voice when nobody is talking (`news`), what the call has been about (`memory`),
and the session's life across reconnects (`session`). `warm` imports the live SDK early.

The meeting voice (`chief/voice.py`, meeting mode) and the companion's Live keep their own paths.
"""

from .session import VoiceCall

__all__ = ["VoiceCall"]
