"""What never enters the memory, by rule, before any model sees it: one-time codes, password
resets and card numbers. The model's triage (junk, sensitive) comes after and only adds to this."""

from __future__ import annotations

import re

_CODE_WORDS = re.compile(
    r"\b(verification code|security code|one[- ]time (pass)?code|one[- ]time password|otp\b|passcode|"
    r"login code|sign[- ]in code|2fa|two[- ]factor|confirmation code|auth(entication)? code)",
    re.IGNORECASE,
)
_CODE = re.compile(r"(?<![\d.,])\d{4,8}(?!\d|[.,]\d)|\b[A-Z0-9]{3}-[A-Z0-9]{3}\b")
_RESET = re.compile(r"\b(reset (your|the) password|password reset|forgot (your )?password|change your password)\b", re.IGNORECASE)
_CARDISH = re.compile(r"(?<!\d)(?:\d[ -]?){13,19}(?!\d)")


def luhn(digits: str) -> bool:
    total = 0
    for i, ch in enumerate(reversed(digits)):
        d = ord(ch) - 48
        if i % 2:
            d *= 2
            if d > 9:
                d -= 9
        total += d
    return total % 10 == 0


def has_card_number(text: str) -> bool:
    for m in _CARDISH.finditer(text):
        digits = re.sub(r"\D", "", m.group())
        if 13 <= len(digits) <= 19 and len(set(digits)) > 1 and luhn(digits):
            return True
    return False


def reason(text: str, title: str = "") -> str:
    """Why the item is skipped ("" to keep it)."""
    whole = f"{title}\n{text}"
    if _CODE_WORDS.search(whole) and _CODE.search(whole):
        return "code"
    if _RESET.search(whole):
        return "password-reset"
    if has_card_number(whole):
        return "card-number"
    return ""


_QUOTE_HEAD = re.compile(
    r"^(on .{4,200}wrote:|-{2,}\s*original message\s*-{2,}|from:\s.+|sent from my \w+|le .{4,120}a écrit\s*:|am .{4,120}schrieb .{1,80}:)\s*$",
    re.IGNORECASE | re.MULTILINE,
)


def strip_quoted(text: str) -> str:
    """The user's own words in a reply: quoted lines and everything after a quote header go."""
    m = _QUOTE_HEAD.search(text)
    if m:
        text = text[: m.start()]
    lines = [ln for ln in text.splitlines() if not ln.lstrip().startswith(">")]
    return "\n".join(lines).strip()
