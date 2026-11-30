"""Apple Numbers. The same reading as Google Sheets (see `google_sheets.py`): the selected cell, the
numbers just above it, and text you select."""

from . import Adapter, Match, register
from .google_sheets import prepare, sheet_kinds

CONFIG = register(
    Adapter(
        id="numbers",
        name="Numbers",
        plain="The title of the document, the cell you select with its column header, the other cells in its row and the numbers just above it, and text you select.",
        match=Match(bundles=("com.apple.iWork.Numbers",)),
        triggers=("cell", "selection"),
        reads=("title", "cell", "selection", "field"),
        kinds=sheet_kinds(),
        prepare=prepare,
    )
)
