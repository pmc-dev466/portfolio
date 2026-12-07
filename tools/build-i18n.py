#!/usr/bin/env python3
"""
Hornea los textos en español dentro del HTML.

    python tools/build-i18n.py            # reescribe index.html y 404.html
    python tools/build-i18n.py --check    # solo comprueba; sale con 1 si hay desfase

Por qué existe: los textos viven en assets/i18n.js y app.js los inyecta al
cargar. Eso permite cambiar de idioma sin recargar, pero deja el HTML con
huecos vacíos, y un buscador o un lector sin JavaScript no ve el contenido.

Este script lee el bloque `es` de i18n.js y copia cada texto en su sitio del
HTML, según los mismos atributos que usa app.js:

    data-i18n="clave"         → contenido del elemento, como texto escapado
    data-i18n-html="clave"    → contenido del elemento, como HTML
    data-i18n-ph="clave"      → atributo placeholder
    data-i18n-title="clave"   → atributos title y aria-label

Además fija <html lang>, el <title> (desde 'meta.title') y el primer rol del
rotativo (#role-slot, desde 'roles').

i18n.js sigue siendo la única fuente de verdad: lo que haya en el HTML se
sobrescribe. El cambio de idioma por JavaScript no se toca.

Solo modifica el interior de esos elementos y esos atributos; el resto del
archivo se conserva byte a byte. Es idempotente: ejecutarlo dos veces seguidas
no produce cambios.

Sin dependencias: solo la biblioteca estándar de Python.
"""

import argparse
import html
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
I18N_JS = ROOT / "assets" / "i18n.js"
PAGES = [ROOT / "index.html", ROOT / "404.html"]
LANG = "es"

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input",
        "link", "meta", "source", "track", "wbr"}


# ─────────────────────────────────────────────────────────────────────────────
# Lectura de i18n.js
#
# No es JSON: comillas simples, comentarios y comas finales. En lugar de
# depender de Node, se analiza el subconjunto de literales de JavaScript que usa
# el archivo (objetos, arrays y cadenas). Cualquier otra cosa aborta con error,
# para no hornear un texto mal leído.
# ─────────────────────────────────────────────────────────────────────────────

class JsLiteralError(ValueError):
    pass


class JsLiteralReader:
    ESCAPES = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f",
               "v": "\v", "0": "\0", "'": "'", '"': '"', "\\": "\\", "\n": ""}

    def __init__(self, src: str):
        self.src = src
        self.i = 0

    def error(self, msg: str):
        line = self.src.count("\n", 0, self.i) + 1
        raise JsLiteralError(f"i18n.js, línea {line}: {msg}")

    def skip(self):
        s = self.src
        while self.i < len(s):
            c = s[self.i]
            if c.isspace():
                self.i += 1
            elif s.startswith("//", self.i):
                end = s.find("\n", self.i)
                self.i = len(s) if end < 0 else end
            elif s.startswith("/*", self.i):
                end = s.find("*/", self.i + 2)
                if end < 0:
                    self.error("comentario sin cerrar")
                self.i = end + 2
            else:
                break

    def peek(self) -> str:
        self.skip()
        return self.src[self.i] if self.i < len(self.src) else ""

    def expect(self, ch: str):
        if self.peek() != ch:
            self.error(f"se esperaba {ch!r} y hay {self.peek()!r}")
        self.i += 1

    def value(self):
        c = self.peek()
        if c == "{":
            return self.obj()
        if c == "[":
            return self.arr()
        if c in "'\"":
            return self.string()
        self.error(f"valor no soportado: {c!r}")

    def obj(self) -> dict:
        self.expect("{")
        out = {}
        while self.peek() != "}":
            c = self.peek()
            if c in "'\"":
                key = self.string()
            else:
                m = re.compile(r"[A-Za-z_$][\w$]*").match(self.src, self.i)
                if not m:
                    self.error(f"clave no válida: {c!r}")
                key, self.i = m.group(0), m.end()
            if key in out:
                self.error(f"clave duplicada: {key!r}")
            self.expect(":")
            out[key] = self.value()
            if self.peek() == ",":
                self.i += 1
            elif self.peek() != "}":
                self.error("falta una coma")
        self.i += 1
        return out

    def arr(self) -> list:
        self.expect("[")
        out = []
        while self.peek() != "]":
            out.append(self.value())
            if self.peek() == ",":
                self.i += 1
            elif self.peek() != "]":
                self.error("falta una coma")
        self.i += 1
        return out

    def string(self) -> str:
        s, q = self.src, self.src[self.i]
        self.i += 1
        buf = []
        while True:
            if self.i >= len(s) or s[self.i] == "\n":
                self.error("cadena sin cerrar")
            c = s[self.i]
            if c == q:
                self.i += 1
                return "".join(buf)
            if c == "\\":
                nxt = s[self.i + 1]
                if nxt == "u":
                    buf.append(chr(int(s[self.i + 2:self.i + 6], 16)))
                    self.i += 6
                    continue
                if nxt not in self.ESCAPES:
                    self.error(f"escape no soportado: \\{nxt}")
                buf.append(self.ESCAPES[nxt])
                self.i += 2
                continue
            buf.append(c)
            self.i += 1


def load_dict(lang: str) -> dict:
    src = I18N_JS.read_text(encoding="utf-8")
    m = re.search(r"window\.I18N\s*=\s*", src)
    if not m:
        sys.exit("No encuentro 'window.I18N =' en assets/i18n.js")
    reader = JsLiteralReader(src)
    reader.i = m.end()
    try:
        data = reader.value()
    except JsLiteralError as e:
        sys.exit(str(e))
    if lang not in data:
        sys.exit(f"assets/i18n.js no tiene el idioma {lang!r}")
    return data[lang]


# ─────────────────────────────────────────────────────────────────────────────
# Localización de los huecos en el HTML
#
# HTMLParser da la posición de cada etiqueta; con ella se calculan rangos de
# caracteres sobre el texto original y se sustituyen al final, de atrás hacia
# delante. Así no se reserializa el documento y el diff queda limpio.
# ─────────────────────────────────────────────────────────────────────────────

class SlotFinder(HTMLParser):
    def __init__(self, src: str):
        super().__init__(convert_charrefs=True)
        self.src = src
        self.line_starts = [0] + [m.end() for m in re.finditer("\n", src)]
        self.content_slots = []   # (inicio, fin, clave, es_html, etiqueta)
        self.attr_slots = []      # (inicio, fin, texto_etiqueta, attrs)
        self.open = []            # pila de [etiqueta, inicio_contenido, clave, es_html, profundidad]
        self.title_range = None
        self._title_start = None
        self.html_tag = None

    def pos(self) -> int:
        line, col = self.getpos()
        return self.line_starts[line - 1] + col

    def handle_starttag(self, tag, attrs):
        start = self.pos()
        text = self.get_starttag_text()
        a = dict(attrs)

        for slot in self.open:
            if slot[0] == tag:
                slot[4] += 1

        if tag == "html":
            self.html_tag = (start, start + len(text), text)
        if tag == "title" and self.title_range is None:
            self._title_start = start + len(text)

        if any(k in a for k in ("data-i18n-ph", "data-i18n-title")):
            self.attr_slots.append((start, start + len(text), text, a))

        key, is_html = None, False
        if "data-i18n" in a:
            key = a["data-i18n"]
        elif "data-i18n-html" in a:
            key, is_html = a["data-i18n-html"], True
        elif a.get("id") == "role-slot":
            key = "roles"

        if key is not None:
            if tag in VOID:
                raise SystemExit(f"<{tag}> es un elemento vacío y no puede llevar data-i18n")
            self.open.append([tag, start + len(text), key, is_html, 0])

    def handle_endtag(self, tag):
        end = self.pos()
        if tag == "title" and self._title_start is not None and self.title_range is None:
            self.title_range = (self._title_start, end)
        for idx in range(len(self.open) - 1, -1, -1):
            slot = self.open[idx]
            if slot[0] != tag:
                continue
            if slot[4] > 0:
                slot[4] -= 1
            else:
                self.content_slots.append((slot[1], end, slot[2], slot[3], tag))
                del self.open[idx]
            break


def set_attr(tag_text: str, name: str, value: str) -> str:
    """Pone o sustituye un atributo en el texto de una etiqueta de apertura."""
    escaped = html.escape(value, quote=True)
    pattern = re.compile(r'(\s' + re.escape(name) + r')\s*=\s*("[^"]*"|\'[^\']*\'|[^\s>]+)')
    if pattern.search(tag_text):
        return pattern.sub(lambda m: f'{m.group(1)}="{escaped}"', tag_text, count=1)
    close = re.search(r"\s*/?>$", tag_text)
    return f'{tag_text[:close.start()]} {name}="{escaped}"{tag_text[close.start():]}'


def bake(path: Path, d: dict) -> tuple[str, str, int]:
    # newline="" conserva los finales de línea tal cual (CRLF en Windows)
    with open(path, encoding="utf-8", newline="") as f:
        src = f.read()
    finder = SlotFinder(src)
    finder.feed(src)
    finder.close()
    if finder.open:
        unclosed = ", ".join(f"<{s[0]} {s[2]}>" for s in finder.open)
        sys.exit(f"{path.name}: elementos sin cerrar: {unclosed}")

    missing = set()

    def t(key):
        if key not in d:
            missing.add(key)
            return key
        return d[key]

    edits = []  # (inicio, fin, nuevo)

    for start, end, key, is_html, _tag in finder.content_slots:
        value = t(key)
        if key == "roles":
            value = value[0]
        new = value if is_html else html.escape(value, quote=False)
        edits.append((start, end, new))

    for start, end, text, a in finder.attr_slots:
        new = text
        if "data-i18n-ph" in a:
            new = set_attr(new, "placeholder", t(a["data-i18n-ph"]))
        if "data-i18n-title" in a:
            v = t(a["data-i18n-title"])
            new = set_attr(new, "title", v)
            new = set_attr(new, "aria-label", v)
        edits.append((start, end, new))

    if finder.html_tag and "html.lang" in d:
        start, end, text = finder.html_tag
        edits.append((start, end, set_attr(text, "lang", d["html.lang"])))

    # El <title> solo se sincroniza en la página que comparte título con
    # i18n.js; la 404 tiene uno propio.
    if path.name == "index.html" and finder.title_range and "meta.title" in d:
        start, end = finder.title_range
        edits.append((start, end, html.escape(d["meta.title"], quote=False)))

    if missing:
        sys.exit(f"{path.name}: claves que no existen en i18n.js ({LANG}): "
                 + ", ".join(sorted(missing)))

    # Ninguna edición puede solaparse con otra
    edits.sort()
    for (s1, e1, _), (s2, _e2, _) in zip(edits, edits[1:]):
        if s2 < e1:
            sys.exit(f"{path.name}: huecos anidados en la posición {s2}; "
                     "un elemento con data-i18n no puede contener otro")

    out = src
    for start, end, new in reversed(edits):
        out = out[:start] + new + out[end:]
    return src, out, len(edits)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--check", action="store_true",
                    help="no escribe nada; sale con código 1 si algún HTML está desfasado")
    args = ap.parse_args()

    d = load_dict(LANG)
    stale = []
    for page in PAGES:
        if not page.exists():
            continue
        before, after, n = bake(page, d)
        rel = page.relative_to(ROOT)
        if before == after:
            print(f"  {rel}: al día ({n} huecos)")
            continue
        stale.append(rel)
        if args.check:
            print(f"  {rel}: DESFASADO respecto a i18n.js")
        else:
            with open(page, "w", encoding="utf-8", newline="") as f:
                f.write(after)
            print(f"  {rel}: actualizado ({n} huecos)")

    if args.check and stale:
        print("\nEjecuta:  python tools/build-i18n.py")
        sys.exit(1)


if __name__ == "__main__":
    main()
