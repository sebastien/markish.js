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
import { parse, format, createProfile } from "./markish/index.js"

const md = createProfile("md")

const doc = parse("# Hello\n\nThis is **Markish**!", md)
// -> { type: "document", children: [...], regions: [...] }

console.log(JSON.stringify(doc, null, 2))
```

### API

- `parse(text, profile?, options?)` — parses text with a profile (defaults to Markdown), returns an AST document.
- `format(document, profile?)` — formats a document using the profile's `format` function.
- `createProfile(nameOrConfig?, overrides?)` — returns a normalized profile. Accepts `"md"`, `"markdown"`, or a config object. Calling it without a name creates the default Markdown profile.
- `createTextNode(value)`, `createCommentNode(value)`, `createNode(name, attributes?, ...children)`, `createRegion(kind, attributes?, children?)`, `createDocument(attributes?, children?, regions?)` — AST node constructors.
- `DocumentFactory` — wraps the node constructors as methods; replaceable in profiles for custom ASTs.
- `createMarkdownProfile(overrides?)` — creates the built-in Markdown profile with region, container, block, and inline parsers.
- `ParserEngine` — the core parsing orchestrator, with `parse()`, `step()`, `createContext()`.
- `ParserContext` — stateful context with cursor, region stack, dirty-region tracking, and incremental editing support (`replace()`, `invalidate()`, `append()`).
- `BlockParser`, `InlineParser`, `RegionParser`, `ContainerParser`, `TagParser` — base classes for custom parsers.
- `toHTML(document)`, `toDOM(document)` — serialize a document to HTML or create DOM nodes.
- `buildDOMNode(node)` — build a DOM node for an individual AST node.
- `IncrementalRenderer`, `MarkishHTMLRenderer`, `HTMLRendererStrategy`, and `RendererStrategy` — render and update documents incrementally in a DOM container.
- Parser implementations are available through the `parsers` namespace or the dedicated parser modules. Markdown includes `HeadingBlockParser`, `ThematicBreakBlockParser`, `ReferenceDefinitionBlockParser`, `FencedCodeBlockParser`, `IndentedCodeBlockParser`, `BlockquoteBlockParser`, `ListBlockParser`, and `ParagraphBlockParser`; its region and container parsers include `DelimitedRegionParser`, `FencedCodeRegionParser`, and `HtmlXmlTagParser`.
- Inline parsers include `EscapeInlineParser`, `HardBreakInlineParser`, `CodeSpanInlineParser`, `EmphasisInlineParser`, `LinkInlineParser`, `ReferenceLinkInlineParser`, `ImageInlineParser`, `ReferenceImageInlineParser`, `AutolinkInlineParser`, `HtmlXmlInlineParser`, and `DelimitedInlineParser`.

### Modules

- [`src/js/markish/parser.js`](src/js/markish/parser.js): parser engine, contexts, and base parser classes.
- [`src/js/markish/parser/blocks.js`](src/js/markish/parser/blocks.js): block-level and region parser implementations.
- [`src/js/markish/parser/inlines.js`](src/js/markish/parser/inlines.js): inline parser implementations.
- [`src/js/markish/profile.js`](src/js/markish/profile.js): profile normalization and the built-in Markdown profile.
- [`src/js/markish/model.js`](src/js/markish/model.js): AST node constructors and `DocumentFactory`.
- [`src/js/markish/render.js`](src/js/markish/render.js): HTML, DOM, and shared rendering rules.
- [`src/js/markish/ui.js`](src/js/markish/ui.js): incremental rendering entry points and renderer strategies.

# Features

- *Profile-driven*: parsing behavior is fully defined by a profile — swap parsers, factories, and options to support new markup languages.
- *Incremental parsing*: edit-aware with dirty-region tracking; only changed regions are re-parsed.
- *Plain-object AST*: output is serializable, framework-agnostic, and easy to traverse or render.
- *No dependencies*: pure vanilla JavaScript with native ESM, works in browsers and Node.js without a build step.
- *Layered parser architecture*: regions, containers, blocks, and inlines each have dedicated parser interfaces.
- *Composable and embeddable*: compact enough for embedded UIs, small tools, and incremental editing surfaces.

## Demo

The browser renderer example is available at
[`examples/markdown-renderer.example.html`](examples/markdown-renderer.example.html).

## Incremental regions

Markish first divides the source stream into regions. Regions may contain raw,
embedded, or recursively parsed content. Edits mark only the owning region dirty;
unchanged regions retain their identity using a source-content signature while
their offsets are updated by the surrounding scan. The parser then reparses dirty
regions and reconciles their children.
