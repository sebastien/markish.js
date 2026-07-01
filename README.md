```
                          __   _      __        _
   ____ ___  ____ ______/ /__(_)____/ /_      (_)____
  / __ `__ \/ __ `/ ___/ //_/ / ___/ __ \    / / ___/
 / / / / / / /_/ / /  / ,< / (__  ) / / /   / (__  )
/_/ /_/ /_/\__,_/_/  /_/|_/_/____/_/ /_(_)_/ /____/
                                        /___/
```

*Markish* is a pure JavaScript, dependency-free, browser-usable text markup
parsing and rendering engine designed for interactive and incremental use cases.
It ships with a baseline Markdown profile and can be extended to parse anything
from reStructuredText to custom markup, including embedded XML blocks.

The engine separates large spans (regions), nested containers, structural blocks,
and inline spans into distinct parser layers. Each layer is configurable through
a profile, making it straightforward to mix and match parsers for new markup
languages. The default entry point is `markish/index.js`, which re-exports all
public APIs and adds the top-level `parse()` and `format()` convenience functions.

A key design goal is incremental reparsing: after an edit, only the affected
region is re-parsed rather than the entire document. This makes Markish
suitable for embedded editors, real-time previews, and runtime use where
latency matters.

## In a nutshell

```js
import { parse, format, profile } from "./markish/index.js"

const md = profile("md")

const doc = parse("# Hello\n\nThis is **Markish**!", md)
// -> { type: "document", children: [...], regions: [...] }

console.log(JSON.stringify(doc, null, 2))
```

### API

- `parse(text, profile?, options?)` — parses text with a profile (defaults to Markdown), returns an AST document.
- `format(document, profile?)` — formats a document using the profile's `format` function.
- `profile(nameOrConfig?, overrides?)` — returns a normalized profile. Accepts `"md"`, `"markdown"`, or a config object. `profile({...})` without a name yields a minimal profile.
- `text(value)`, `comment(value)`, `node(name, attributes?, ...children)`, `region(kind, attributes?, children?)`, `document(children?, regions?)` — AST node constructors from `model.js`.
- `DocumentFactory` — wraps the node constructors as methods; replaceable in profiles for custom ASTs.
- `ParserEngine` — the core parsing orchestrator, with `parse()`, `step()`, `createContext()`.
- `ParserContext` — stateful context with cursor, region stack, dirty-region tracking, and incremental editing support (`replace()`, `invalidate()`, `append()`).
- `BlockParser`, `InlineParser`, `RegionParser`, `ContainerParser`, `TagParser` — base classes for custom parsers.
- Block parsers: `HeadingBlockParser`, `ThematicBreakBlockParser`, `IndentedCodeBlockParser`, `BlockquoteBlockParser`, `ListBlockParser`, `ParagraphBlockParser`, and their corresponding factory functions.
- Region parsers: `DelimitedRegionParser`, `FencedCodeRegionParser`, `HtmlXmlTagParser`, and factory functions.
- Inline parsers: `EscapeInlineParser`, `HardBreakInlineParser`, `CodeSpanInlineParser`, `EmphasisInlineParser`, `LinkInlineParser`, `ImageInlineParser`, `AutolinkInlineParser`, `DelimitedInlineParser`, and factory functions.

### Modules

- [`src/js/markish/parser/engine.js`](src/js/markish/parser/engine.js): core parser engine, context, and base parser classes.
- [`src/js/markish/parser/blocks.js`](src/js/markish/parser/blocks.js): block-level parsers (headings, lists, quotes, code, etc.) and region parsers.
- [`src/js/markish/parser/inlines.js`](src/js/markish/parser/inlines.js): inline parsers (emphasis, links, images, code spans, escapes, hard breaks).
- [`src/js/markish/frontend/markdown.js`](src/js/markish/frontend/markdown.js): the baseline Markdown profile definition.
- [`src/js/markish/model.js`](src/js/markish/model.js): AST node constructors and `DocumentFactory`.
- [`src/js/markish/profile.js`](src/js/markish/profile.js): profile normalization and defaults.

# Features

- *Profile-driven*: parsing behavior is fully defined by a profile — swap parsers, factories, and options to support new markup languages.
- *Incremental parsing*: edit-aware with dirty-region tracking; only changed regions are re-parsed.
- *Plain-object AST*: output is serializable, framework-agnostic, and easy to traverse or render.
- *No dependencies*: pure vanilla JavaScript with native ESM, works in browsers and Node.js without a build step.
- *Layered parser architecture*: regions, containers, blocks, and inlines each have dedicated parser interfaces.
- *Composable and embeddable*: compact enough for embedded UIs, small tools, and incremental editing surfaces.
