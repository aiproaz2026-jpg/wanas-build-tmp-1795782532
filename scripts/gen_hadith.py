"""Shared extraction helpers for gen_hadith_books.py: reads Bukhari/Muslim JSON (/downloads/adhkar), isnad-trimmed exact substrings."""
import json, re
SRC = "/downloads/adhkar/"
PBUH = "صلى الله عليه وسلم"
def clean(t):
    t = t.replace("\u200f", "").replace("‏", "")
    t = re.sub(r"\s+", " ", t)
    return t.strip()
def load(book):
    d = json.load(open(SRC + book + ".json"))
    return d["metadata"]["sections"], d["hadiths"]
def num_of(book, h):
    if book == "bukhari": return str(h["hadithnumber"])
    a = str(h["arabicnumber"]); return a.split(".")[0]
def trim(text):
    """Exact substring of source (after whitespace/mark normalisation), isnad dropped."""
    t = clean(text)
    i = t.find(PBUH)
    if i < 0: return t
    j = t.rfind("،", 0, i)
    j2 = t.rfind(" ـ ", 0, i)
    start = max(j + 1, 0)
    seg = t[start:].strip()
    return seg
def norm(t):
    return re.sub(r"\s+", " ", t.replace("\u200f","").replace("‏","")).strip()
