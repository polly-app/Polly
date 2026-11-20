"""The UI Studio's design files: one JSON document per design item, edited by the user in the
design editor and by agents through tools, as batches of operations.

    items/<item id>/design.json     {"rev": n, "doc": {...}} (the document, `model.py`)
    items/<item id>/cover.png       the first frame's picture, for lists and the designs wall
    items/<item id>/looks/          pictures an agent asked for (`look`)
    items/<item id>/exports/        exported files (PNG, PDF, HTML, JSON)
    design-assets/<sha256>.<ext>    pictures used by designs, shared by every file of the studio
    design-comments.json            comments on design items (in the departments folder)

`ops.py` and `style.py` are ports of the web's shared contract (`web/src/shared/design/`); both
sides are tested against the same fixtures, so they agree."""
