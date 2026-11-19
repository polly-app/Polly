"""The kit's refusals, shared by every module that can refuse."""


class KitError(Exception):
    """A request the kit refuses, with a sentence the user or the agent can act on."""


class NotFound(KitError):
    pass
