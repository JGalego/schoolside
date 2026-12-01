"""Match free-text school names (as people actually type them) to the school register."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from typing import Iterable

from rapidfuzz import fuzz, process

POSTCODE_RE = re.compile(r"\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b", re.IGNORECASE)
OUTCODE_RE = re.compile(r"^[A-Z]{1,2}\d[A-Z\d]?$", re.IGNORECASE)
URN_RE = re.compile(r"(?:\burn\s*:?\s*)?\b(\d{6})\b", re.IGNORECASE)

# Applied in order to lower-cased, punctuation-free text.
_PHRASES = [
    (r"\bchurch of england\b", "ce"),
    (r"\bc of e\b", "ce"),
    (r"\bcofe\b", "ce"),
    (r"\bc e\b", "ce"),
    (r"\broman catholic\b", "rc"),
    (r"\br c\b", "rc"),
    (r"\bsaint\b", "st"),
    (r"\bjunior mixed (?:and )?infants?\b", "jmi"),
    (r"\bprim\b", "primary"),
    (r"\bsec\b", "secondary"),
    (r"\bacad\b", "academy"),
    (r"\bsch\b", "school"),
]
_PHRASES = [(re.compile(p), r) for p, r in _PHRASES]
_STOPWORDS = {"the", "school", "and", "of"}

# Scores are 0-100. A line is added automatically only when its best match is
# strong and clearly ahead of the next one.
AUTO_ADD_SCORE = 85
AUTO_ADD_MARGIN = 5
CANDIDATE_SCORE = 55


def normalise(text: str) -> str:
    s = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    s = s.replace("&", " and ")
    s = re.sub(r"['`]", "", s)
    s = re.sub(r"[^a-z0-9]+", " ", s)
    for pattern, repl in _PHRASES:
        s = pattern.sub(repl, s)
    return " ".join(t for t in s.split() if t not in _STOPWORDS)


def normalise_postcode(text: str) -> str | None:
    m = POSTCODE_RE.search(text)
    if not m:
        return None
    return f"{m.group(1)} {m.group(2)}".upper()


@dataclass
class Query:
    raw: str
    name: str
    hints: list[str] = field(default_factory=list)
    postcode: str | None = None
    outcode: str | None = None
    urn: int | None = None


def parse_query(line: str) -> Query:
    """Split a line like "St Mary's CofE Primary, Hampstead (NW3 6PG)" into its parts."""
    raw = line.strip()
    text = re.sub(r"^\s*(?:[-*•·]+|\d{1,3}[.)])\s+", "", raw)  # bullets / numbering

    urn = None
    if m := URN_RE.search(text):
        urn = int(m.group(1))
        text = (text[: m.start()] + " " + text[m.end() :]).strip()

    postcode = None
    if m := POSTCODE_RE.search(text):
        postcode = f"{m.group(1)} {m.group(2)}".upper()
        text = (text[: m.start()] + " " + text[m.end() :]).strip()

    parts = [p.strip() for p in re.split(r"[,;|()\[\]\t]| - ", text) if p.strip()]
    name = parts[0] if parts else ""
    hints = parts[1:]

    words = name.split()
    if len(words) > 1 and OUTCODE_RE.match(words[-1]) and any(ch.isdigit() for ch in words[-1]):
        hints.append(words[-1])
        name = " ".join(words[:-1])

    outcode = postcode.split()[0] if postcode else None
    for h in list(hints):
        if OUTCODE_RE.match(h):
            outcode = outcode or h.upper()
            hints.remove(h)

    return Query(raw=raw, name=name, hints=hints, postcode=postcode, outcode=outcode, urn=urn)


# Words that say little about which school is meant; missing ones cost less.
_GENERIC = {
    "primary", "secondary", "school", "academy", "college", "infant", "infants", "junior", "juniors",
    "nursery", "ce", "rc", "church", "catholic", "community", "high", "grammar", "girls", "boys",
    "prep", "preparatory", "free", "upper", "lower", "sixth", "form", "centre", "voluntary", "aided",
    "foundation", "jmi", "mixed", "st", "london", "trust",
}


def _weight(token: str) -> float:
    return 0.3 if token in _GENERIC else 1.0


def _token_sim(a: str, b: str) -> float:
    if a == b:
        return 100.0
    if len(a) >= 3 and b.startswith(a):  # typing a prefix: "hamp" -> "hampstead"
        return 95.0
    return fuzz.ratio(a, b)


def _coverage(src: list[str], dst: list[str]) -> float:
    total = sum(_weight(t) for t in src)
    got = sum(_weight(t) * max(_token_sim(t, d) for d in dst) for t in src)
    return got / total if total else 0.0


def name_score(query: str, choice: str) -> float:
    """How well a typed name fits a school name (both normalised), 0-100.

    Asymmetric on purpose: words the user typed must be in the name, while words the
    user left out ("Church of England Primary School") cost much less.
    """
    q, c = query.split(), choice.split()
    if not q or not c:
        return 0.0
    return 0.7 * _coverage(q, c) + 0.2 * _coverage(c, q) + 0.1 * fuzz.ratio(query, choice)


def initials(name: str) -> set[str]:
    """Acronyms people use for schools, e.g. "James Allen's Girls' School" -> "jags"."""
    words = re.sub(r"[^a-z ]", "", re.sub(r"['`\u2019]", "", name.lower())).split()
    variants = set()
    for drop in (set(), {"the"}, {"school"}, {"the", "school"}, {"the", "of", "and"}):
        letters = "".join(w[0] for w in words if w not in drop)
        if len(letters) >= 3:
            variants.add(letters)
    return variants


@dataclass
class Match:
    urn: int
    score: float


class SchoolMatcher:
    def __init__(self, schools: Iterable[dict]):
        self._urns: list[int] = []
        self._names: list[str] = []
        self._context: list[str] = []
        self._postcodes: list[str] = []
        self._by_urn: dict[int, int] = {}
        self._acronyms: dict[str, list[int]] = {}
        for s in schools:
            idx = len(self._urns)
            self._by_urn[s["urn"]] = idx
            self._urns.append(s["urn"])
            self._names.append(normalise(s["name"]))
            for acronym in initials(s["name"]):
                self._acronyms.setdefault(acronym, []).append(idx)
            context = [s.get("la"), s.get("town"), s.get("locality"), s.get("address3"), s.get("street"), s.get("ward")]
            self._context.append(normalise(" ".join(c for c in context if c)))
            self._postcodes.append((s.get("postcode") or "").upper())

    def search(self, text: str, limit: int = 10) -> list[Match]:
        q = parse_query(text)
        if q.urn is not None and q.urn in self._by_urn:
            return [Match(q.urn, 100.0)]

        qname = normalise(q.name)
        if not qname:
            if q.postcode or q.outcode:
                return self._by_postcode(q, limit)
            return []

        # Shortlist broadly with a fast scorer, then rank with the stricter one.
        pool = {idx for _, _, idx in process.extract(qname, self._names, scorer=fuzz.WRatio, limit=250)}
        acronym = qname.replace(" ", "")
        pool.update(self._acronyms.get(acronym, []))
        hints = [h for h in (normalise(h) for h in q.hints) if h]
        # A trailing hint may really be part of the name ("Grey Coat Hospital, Westminster").
        whole = normalise(" ".join([q.name, *q.hints])) if hints else None

        results: list[Match] = []
        for idx in pool:
            name = self._names[idx]
            score = name_score(qname, name)
            if whole:
                score = max(score, name_score(whole, name))
            if idx in self._acronyms.get(acronym, ()):
                score = max(score, 95.0)
            score += self._hint_bonus(q, hints, idx)
            # Not capped at 100, so a matching hint can still separate two identical names.
            results.append(Match(self._urns[idx], round(score, 1)))
        results.sort(key=lambda m: (-m.score, self._names[self._by_urn[m.urn]]))
        return results[:limit]

    def _hint_bonus(self, q: Query, hints: list[str], idx: int) -> float:
        bonus = 0.0
        pc = self._postcodes[idx]
        if q.postcode and pc == q.postcode:
            bonus += 20
        elif q.outcode and pc.split(" ")[0] == q.outcode:
            bonus += 10
        context = self._context[idx]
        if hints and context and any(fuzz.partial_ratio(h, context) >= 90 for h in hints):
            bonus += 10
        return bonus

    def _by_postcode(self, q: Query, limit: int) -> list[Match]:
        out = []
        for idx, pc in enumerate(self._postcodes):
            if q.postcode and pc == q.postcode:
                out.append(Match(self._urns[idx], 90.0))
            elif q.outcode and pc.split(" ")[0] == q.outcode:
                out.append(Match(self._urns[idx], 70.0))
        out.sort(key=lambda m: -m.score)
        return out[:limit]

    def resolve(self, line: str) -> tuple[str, list[Match]]:
        """Decide what to do with one pasted line: ('matched'|'ambiguous'|'not_found', candidates)."""
        matches = self.search(line, limit=6)
        if not matches:
            return "not_found", []
        best = matches[0]
        runner_up = matches[1].score if len(matches) > 1 else 0.0
        if best.score >= AUTO_ADD_SCORE and best.score - runner_up >= AUTO_ADD_MARGIN:
            return "matched", [best]
        good = [m for m in matches if m.score >= CANDIDATE_SCORE]
        if good:
            return "ambiguous", good[:5]
        return "not_found", matches[:3]
