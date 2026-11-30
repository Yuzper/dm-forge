"""Players' own notes: a TipTap document each player writes in the portal.

Notes are shown inside DM Forge (an Electron app), so whatever a player sends is
rebuilt from a whitelist before it's stored: plain formatting only. No links, no
images, no attributes beyond a heading level and a list start. Anything else is
dropped, not escaped, because nothing downstream should ever have to cope with it.
"""

ALLOWED_NODES = {
    "doc", "paragraph", "text", "heading", "bulletList", "orderedList", "listItem",
    "blockquote", "hardBreak", "horizontalRule",
}
ALLOWED_MARKS = {"bold", "italic", "strike", "code"}
MAX_DEPTH = 12
MAX_CHILDREN = 2000
MAX_TEXT = 20_000
MAX_JSON_BYTES = 200_000


def _clean(node, depth: int):
    if not isinstance(node, dict) or depth > MAX_DEPTH:
        return None
    kind = node.get("type")
    if kind not in ALLOWED_NODES:
        return None

    if kind == "text":
        text = node.get("text")
        if not isinstance(text, str) or text == "":
            return None
        out = {"type": "text", "text": text[:MAX_TEXT]}
        marks = []
        for m in node.get("marks") or []:
            if isinstance(m, dict) and m.get("type") in ALLOWED_MARKS and {"type": m["type"]} not in marks:
                marks.append({"type": m["type"]})
        if marks:
            out["marks"] = marks
        return out

    out: dict = {"type": kind}
    attrs = node.get("attrs") if isinstance(node.get("attrs"), dict) else {}
    if kind == "heading":
        try:
            level = int(attrs.get("level", 2))
        except (TypeError, ValueError):
            level = 2
        out["attrs"] = {"level": min(max(level, 1), 3)}
    elif kind == "orderedList":
        try:
            start = int(attrs.get("start", 1))
        except (TypeError, ValueError):
            start = 1
        out["attrs"] = {"start": max(start, 1)}

    children = node.get("content")
    if isinstance(children, list):
        kept = [c for c in (_clean(x, depth + 1) for x in children[:MAX_CHILDREN]) if c is not None]
        if kept:
            out["content"] = kept
    return out


def sanitize(doc) -> dict | None:
    """A clean copy of a TipTap doc, or None when it isn't one."""
    if not isinstance(doc, dict) or doc.get("type") != "doc":
        return None
    return _clean(doc, 0) or {"type": "doc"}
