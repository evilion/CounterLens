"""Parser for the text form of KeyValues3 (as written by Source2Viewer when decompiling .vdata_c).

Supported: header comment, // and /* */ comments, objects, arrays, quoted / bare keys,
strings (incl. triple-quoted multi-line), numbers, true/false/null, typed values such as
resource_name:"..." (the type prefix is dropped, the value kept), binary blobs #[..] (kept as hex text).
"""

from __future__ import annotations

from typing import Any

__all__ = ["KV3Error", "loads", "load"]


class KV3Error(ValueError):
    pass


_BARE_END = set(" \t\r\n=,[]{}:\"")


class _Parser:
    def __init__(self, text: str) -> None:
        self.s = text
        self.i = 0
        self.n = len(text)

    # -- helpers -----------------------------------------------------------------
    def error(self, msg: str) -> KV3Error:
        line = self.s.count("\n", 0, self.i) + 1
        return KV3Error(f"{msg} (line {line})")

    def skip_ws(self) -> None:
        s, n = self.s, self.n
        while self.i < n:
            c = s[self.i]
            if c in " \t\r\n,":  # commas are separators in arrays; tolerated anywhere
                self.i += 1
            elif s.startswith("//", self.i):
                j = s.find("\n", self.i)
                self.i = n if j < 0 else j + 1
            elif s.startswith("/*", self.i):
                j = s.find("*/", self.i + 2)
                if j < 0:
                    raise self.error("unterminated block comment")
                self.i = j + 2
            elif s.startswith("<!--", self.i):
                j = s.find("-->", self.i)
                if j < 0:
                    raise self.error("unterminated header")
                self.i = j + 3
            else:
                return

    def expect(self, ch: str) -> None:
        self.skip_ws()
        if self.i >= self.n or self.s[self.i] != ch:
            raise self.error(f"expected {ch!r}")
        self.i += 1

    # -- grammar -----------------------------------------------------------------
    def parse_document(self) -> Any:
        self.skip_ws()
        value = self.parse_value()
        self.skip_ws()
        if self.i != self.n:
            raise self.error("trailing data after root value")
        return value

    def parse_value(self) -> Any:
        self.skip_ws()
        if self.i >= self.n:
            raise self.error("unexpected end of input")
        c = self.s[self.i]
        if c == "{":
            return self.parse_object()
        if c == "[":
            return self.parse_array()
        if c == '"':
            return self.parse_string()
        if c == "#" and self.s.startswith("#[", self.i):
            return self.parse_blob()
        token = self.parse_bare()
        # typed value: prefix:"..." / prefix:{...} etc.
        if self.i < self.n and self.s[self.i] == ":":
            self.i += 1
            return self.parse_value()
        return self.convert_bare(token)

    def parse_object(self) -> dict[str, Any]:
        self.expect("{")
        obj: dict[str, Any] = {}
        while True:
            self.skip_ws()
            if self.i >= self.n:
                raise self.error("unterminated object")
            if self.s[self.i] == "}":
                self.i += 1
                return obj
            key = self.parse_string() if self.s[self.i] == '"' else self.parse_bare()
            if not key:
                raise self.error("expected key")
            self.expect("=")
            obj[key] = self.parse_value()

    def parse_array(self) -> list[Any]:
        self.expect("[")
        arr: list[Any] = []
        while True:
            self.skip_ws()
            if self.i >= self.n:
                raise self.error("unterminated array")
            if self.s[self.i] == "]":
                self.i += 1
                return arr
            arr.append(self.parse_value())

    def parse_string(self) -> str:
        s = self.s
        if s.startswith('"""', self.i):
            j = s.find('"""', self.i + 3)
            if j < 0:
                raise self.error("unterminated multi-line string")
            body = s[self.i + 3 : j]
            self.i = j + 3
            # KV3 strips the newline right after the opening and before the closing quotes
            if body.startswith("\r\n"):
                body = body[2:]
            elif body.startswith("\n"):
                body = body[1:]
            if body.endswith("\r\n"):
                body = body[:-2]
            elif body.endswith("\n"):
                body = body[:-1]
            return body
        self.i += 1  # opening quote
        out: list[str] = []
        while True:
            if self.i >= self.n:
                raise self.error("unterminated string")
            c = s[self.i]
            if c == '"':
                self.i += 1
                return "".join(out)
            if c == "\\" and self.i + 1 < self.n:
                nxt = s[self.i + 1]
                out.append({"n": "\n", "t": "\t", '"': '"', "\\": "\\"}.get(nxt, "\\" + nxt))
                self.i += 2
                continue
            out.append(c)
            self.i += 1

    def parse_bare(self) -> str:
        start = self.i
        while self.i < self.n and self.s[self.i] not in _BARE_END:
            self.i += 1
        return self.s[start : self.i]

    def parse_blob(self) -> str:
        j = self.s.find("]", self.i)
        if j < 0:
            raise self.error("unterminated blob")
        body = "".join(self.s[self.i + 2 : j].split())
        self.i = j + 1
        return body

    def convert_bare(self, token: str) -> Any:
        if token == "":
            raise self.error("expected value")
        if token == "true":
            return True
        if token == "false":
            return False
        if token == "null":
            return None
        try:
            return int(token)
        except ValueError:
            pass
        try:
            return float(token)
        except ValueError:
            return token


def loads(text: str) -> Any:
    """Parse KV3 text and return plain Python objects (dict/list/str/int/float/bool/None)."""
    return _Parser(text).parse_document()


def load(path: str) -> Any:
    with open(path, encoding="utf-8") as fh:
        return loads(fh.read())
