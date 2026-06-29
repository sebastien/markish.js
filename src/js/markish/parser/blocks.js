import {
	BlockParser,
	ContainerParser,
	escapeRegExp,
	matchDelimiter,
	parseAttributes,
	RegionParser,
} from "./engine.js";

function trimRange(context, start, end) {
	let from = start;
	let to = end;
	while (from < to && /\s/.test(context.source[from])) {
		from += 1;
	}
	while (to > from && /\s/.test(context.source[to - 1])) {
		to -= 1;
	}
	return { start: from, end: to };
}

function stripListItemMarker(line) {
	const unordered = line.match(/^(\s{0,3})([-+*])(?:\s+|$)(.*)$/);
	if (unordered) {
		return {
			ordered: false,
			marker: unordered[2],
			indent: unordered[1].length,
			content: unordered[3],
			padding: unordered[0].length - unordered[3].length,
		};
	}

	const ordered = line.match(/^(\s{0,3})(\d{1,9})([.)])(?:\s+|$)(.*)$/);
	if (!ordered) {
		return null;
	}

	return {
		ordered: true,
		marker: `${ordered[2]}${ordered[3]}`,
		start: Number(ordered[2]),
		indent: ordered[1].length,
		content: ordered[4],
		padding: ordered[0].length - ordered[4].length,
	};
}

function normalizeParagraphChildren(context, engine, content, startOffset) {
	if (!content.trim()) {
		return [];
	}
	return [
		{
			type: "paragraph",
			attributes: {},
			start: startOffset,
			end: startOffset + content.length,
			children: engine.parseInlineNodes(context, content, startOffset),
		},
	];
}

function parseInlineParagraphs(context, engine, items) {
	const blocks = [];
	for (const item of items) {
		const text = item.lines.join("\n").trim();
		if (!text) {
			continue;
		}
		blocks.push(...normalizeParagraphChildren(context, engine, text, item.offset));
	}
	return blocks;
}

class DelimitedRegionParser extends RegionParser {
	constructor(options) {
		super();
		this.kind = options.kind || "literal";
		this.name = options.name || this.kind;
		this.open = options.open;
		this.close = options.close;
		this.parseContent = options.parseContent ?? false;
		this.allowOpen = options.allowOpen ?? true;
		this.requireLineStart = options.requireLineStart ?? false;
	}

	findStart(context) {
		const start = matchDelimiter(context, this.open, context.offset, context.limit);
		if (!start) {
			return null;
		}
		if (this.requireLineStart && !context.isLineStart(start.start)) {
			const nextScope = { ...context, offset: start.end };
			return this.findStart(nextScope);
		}
		return {
			kind: this.kind,
			start: start.start,
			end: start.end,
			contentStart: start.end,
			parseContent: this.parseContent,
		};
	}

	matchStart(context) {
		const start = this.findStart(context);
		if (!start || start.start !== context.offset) {
			return null;
		}
		return start;
	}

	matchEnd(context, start) {
		const end = matchDelimiter(context, this.close, start.end, context.limit);
		if (!end) {
			if (!this.allowOpen) {
				return null;
			}
			return {
				kind: this.kind,
				start: context.limit,
				end: context.limit,
				contentEnd: context.limit,
				closed: false,
				parseContent: this.parseContent,
			};
		}
		return {
			kind: this.kind,
			start: end.start,
			end: end.end,
			contentEnd: end.start,
			closed: true,
			parseContent: this.parseContent,
		};
	}

	createRegion(_context, start, end) {
		return {
			kind: this.kind,
			name: this.name,
			start: start.start,
			end: end.end,
			contentStart: start.contentStart,
			contentEnd: end.contentEnd,
			closed: end.closed,
			parseContent: this.parseContent,
			attributes: {},
		};
	}
}

class FencedCodeRegionParser extends RegionParser {
	constructor(options = undefined) {
		super();
		this.options = options || {};
		this.kind = this.options.kind || "literal";
		this.name = this.options.name || "code";
		this.allowOpen = this.options.allowOpen ?? true;
		this.parseContent = this.options.parseContent ?? false;
	}

	findStart(context) {
		let cursor = context.offset;
		while (cursor < context.limit) {
			const line = context.readLine(cursor, context.limit);
			const match = line.text.match(/^( {0,3})(`{3,}|~{3,})([^`]*)$/);
			if (match) {
				const info = match[3].trim();
				return {
					kind: this.kind,
					start: line.start,
					end: line.next,
					contentStart: line.next,
					marker: match[2][0],
					fenceLength: match[2].length,
					info,
					parseContent: this.parseContent,
				};
			}
			if (line.next <= cursor) {
				break;
			}
			cursor = line.next;
		}
		return null;
	}

	matchStart(context) {
		const start = this.findStart(context);
		if (!start || start.start !== context.offset) {
			return null;
		}
		return start;
	}

	matchEnd(context, start) {
		let cursor = start.end;
		while (cursor < context.limit) {
			const line = context.readLine(cursor, context.limit);
			const matcher = new RegExp(`^( {0,3})${escapeRegExp(start.marker.repeat(start.fenceLength))}${start.marker}*\\s*$`);
			if (matcher.test(line.text)) {
				return {
					kind: this.kind,
					start: line.start,
					end: line.next,
					contentEnd: line.start,
					closed: true,
					parseContent: this.parseContent,
				};
			}
			if (line.next <= cursor) {
				break;
			}
			cursor = line.next;
		}

		if (!this.allowOpen) {
			return null;
		}

		return {
			kind: this.kind,
			start: context.limit,
			end: context.limit,
			contentEnd: context.limit,
			closed: false,
			parseContent: this.parseContent,
		};
	}

	createRegion(_context, start, end) {
		const attributes = {};
		if (start.info) {
			attributes.info = start.info;
			attributes.language = start.info.split(/\s+/, 1)[0];
		}
		attributes.fence = start.marker.repeat(start.fenceLength);
		return {
			kind: this.kind,
			name: this.name,
			start: start.start,
			end: end.end,
			contentStart: start.contentStart,
			contentEnd: end.contentEnd,
			closed: end.closed,
			parseContent: this.parseContent,
			attributes,
		};
	}
}

class HtmlXmlTagParser extends ContainerParser {
	constructor(options = undefined) {
		super();
		this.options = options || {};
		this.allowOpen = this.options.allowOpen ?? true;
		this.voidTags = new Set((this.options.voidTags || [
			"area",
			"base",
			"br",
			"col",
			"embed",
			"hr",
			"img",
			"input",
			"link",
			"meta",
			"param",
			"source",
			"track",
			"wbr",
		]).map((_) => _.toLowerCase()));
		this.rawTags = new Set((this.options.rawTags || ["script", "style"]).map((_) => _.toLowerCase()));
	}

	findStart(context) {
		const source = context.slice(context.offset, context.limit);
		const match = source.match(/<([A-Za-z_][\w:.-]*)(?:\s+([^<>]*?))?\s*(\/?)>/);
		if (!match) {
			return null;
		}
		const start = context.offset + match.index;
		const end = start + match[0].length;
		const name = match[1];
		const normalizedName = name.toLowerCase();
		const selfClosing = match[3] === "/" || this.voidTags.has(normalizedName);
		const parseContent = !this.rawTags.has(normalizedName);
		return {
			kind: "container",
			name,
			start,
			end,
			contentStart: end,
			attributes: parseAttributes(match[2] || ""),
			selfClosing,
			parseContent,
		};
	}

	matchOpen(context) {
		const start = this.findStart(context);
		if (!start || start.start !== context.offset) {
			return null;
		}
		return start;
	}

	matchClose(context, open) {
		if (open.selfClosing) {
			return {
				kind: "container",
				name: open.name,
				start: open.end,
				end: open.end,
				contentEnd: open.end,
				closed: true,
				parseContent: open.parseContent,
			};
		}

		const source = context.slice(open.end, context.limit);
		const name = escapeRegExp(open.name);
		const matcher = new RegExp(`<(/?)(${name})(?:\\s+[^<>]*?)?\\s*(/?)>`, "gi");
		let depth = 1;

		for (const match of source.matchAll(matcher)) {
			const start = open.end + match.index;
			const end = start + match[0].length;
			const isClosing = match[1] === "/";
			const isSelfClosing = match[3] === "/" || this.voidTags.has(match[2].toLowerCase());

			if (isClosing) {
				depth -= 1;
				if (depth === 0) {
					return {
						kind: "container",
						name: open.name,
						start,
						end,
						contentEnd: start,
						closed: true,
						parseContent: open.parseContent,
					};
				}
				continue;
			}

			if (!isSelfClosing) {
				depth += 1;
			}
		}

		if (!this.allowOpen) {
			return null;
		}

		return {
			kind: "container",
			name: open.name,
			start: context.limit,
			end: context.limit,
			contentEnd: context.limit,
			closed: false,
			parseContent: open.parseContent,
		};
	}

	createContainer(_context, open, close) {
		return {
			kind: "container",
			name: open.name,
			attributes: open.attributes || {},
			start: open.start,
			end: close.end,
			contentStart: open.contentStart,
			contentEnd: close.contentEnd,
			closed: close.closed,
			parseContent: close.parseContent ?? open.parseContent ?? true,
		};
	}
}

class HeadingBlockParser extends BlockParser {
	matchStart(context) {
		const line = context.readLine(context.offset, context.limit);
		const atx = line.text.match(/^( {0,3})(#{1,6})(?:[ \t]+|$)(.*?)(?:[ \t]+#+[ \t]*)?$/);
		if (atx) {
			const contentStart = line.start + atx[0].indexOf(atx[3]);
			const content = atx[3].trim();
			const leading = atx[3].length - atx[3].trimStart().length;
			return {
				kind: "heading",
				style: "atx",
				level: atx[2].length,
				start: line.start,
				end: line.start + line.text.length,
				contentStart: contentStart + leading,
				contentEnd: contentStart + leading + content.length,
			};
		}

		if (!line.text.trim()) {
			return null;
		}

		const next = line.next < context.limit ? context.readLine(line.next, context.limit) : null;
		if (!next) {
			return null;
		}
		const setext = next.text.match(/^( {0,3})(=+|-+)\s*$/);
		if (!setext) {
			return null;
		}
		const content = trimRange(context, line.start, line.end);
		if (content.end <= content.start) {
			return null;
		}
		return {
			kind: "heading",
			style: "setext",
			level: setext[2][0] === "=" ? 1 : 2,
			start: line.start,
			end: next.next,
			contentStart: content.start,
			contentEnd: content.end,
			nextLine: next,
		};
	}

	matchEnd(_context, start) {
		return {
			start: start.style === "setext" ? start.nextLine.start : start.start,
			end: start.end,
		};
	}

	process(_context, start) {
		return {
			type: "heading",
			attributes: { level: start.level, style: start.style },
			start: start.contentStart,
			end: start.contentEnd,
		};
	}
}

class ThematicBreakBlockParser extends BlockParser {
	matchStart(context) {
		const line = context.readLine(context.offset, context.limit);
		if (!/^( {0,3})(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(line.text)) {
			return null;
		}
		return { start: line.start, end: line.next };
	}

	matchEnd(_context, start) {
		return { start: start.start, end: start.end };
	}

	process(_context, start) {
		return {
			type: "thematicBreak",
			attributes: {},
			start: start.start,
			end: start.end,
			parseInline: false,
			children: [],
		};
	}
}

class IndentedCodeBlockParser extends BlockParser {
	matchStart(context) {
		const line = context.readLine(context.offset, context.limit);
		if (!/^(?: {4}|\t)/.test(line.text)) {
			return null;
		}
		return { start: line.start, end: line.next };
	}

	matchEnd(context, start) {
		let cursor = start.start;
		let end = start.end;
		while (cursor < context.limit) {
			const line = context.readLine(cursor, context.limit);
			if (line.text.trim() && !/^(?: {4}|\t)/.test(line.text)) {
				break;
			}
			end = line.next;
			if (line.next <= cursor) {
				break;
			}
			cursor = line.next;
		}
		return { start: start.start, end };
	}

	process(context, start, end) {
		const lines = [];
		let cursor = start.start;
		while (cursor < end.end) {
			const line = context.readLine(cursor, end.end);
			lines.push(line.text.replace(/^(?: {4}|\t)/, ""));
			if (line.next <= cursor) {
				break;
			}
			cursor = line.next;
		}
		return {
			type: "code",
			attributes: { block: true, style: "indented" },
			start: start.start,
			end: end.end,
			parseInline: false,
			children: [context.factory.createTextNode(lines.join("\n"))],
		};
	}
}

class BlockquoteBlockParser extends BlockParser {
	matchStart(context) {
		const line = context.readLine(context.offset, context.limit);
		if (!/^( {0,3})> ?/.test(line.text)) {
			return null;
		}
		return { start: line.start, end: line.next };
	}

	matchEnd(context, start) {
		let cursor = start.start;
		let end = start.end;
		let sawQuotedLine = false;
		while (cursor < context.limit) {
			const line = context.readLine(cursor, context.limit);
			if (/^( {0,3})> ?/.test(line.text)) {
				sawQuotedLine = true;
				end = line.next;
				cursor = line.next;
				continue;
			}
			if (!line.text.trim() && sawQuotedLine) {
				end = line.next;
				cursor = line.next;
				continue;
			}
			break;
		}
		return { start: start.start, end };
	}

	process(context, start, end) {
		const groups = [];
		let current = null;
		let cursor = start.start;
		while (cursor < end.end) {
			const line = context.readLine(cursor, end.end);
			const match = line.text.match(/^( {0,3})> ?(.*)$/);
			if (!match) {
				if (current) {
					current.lines.push("");
				}
				cursor = line.next;
				continue;
			}
			if (!match[2].trim()) {
				if (current) {
					current.lines.push("");
				}
			} else {
				current ||= { offset: line.start + match[0].indexOf(match[2]), lines: [] };
				current.lines.push(match[2]);
			}
			if (line.next <= cursor) {
				break;
			}
			if (!match[2].trim() && current) {
				groups.push(current);
				current = null;
			}
			cursor = line.next;
		}
		if (current) {
			groups.push(current);
		}

		return {
			type: "blockquote",
			attributes: {},
			start: start.start,
			end: end.end,
			parseInline: false,
			children: parseInlineParagraphs(context, context.engine, groups),
		};
	}
}

class ListBlockParser extends BlockParser {
	constructor(options = undefined) {
		super();
		this.options = options || {};
		this.ordered = this.options.ordered;
	}

	matchStart(context) {
		const line = context.readLine(context.offset, context.limit);
		const marker = stripListItemMarker(line.text);
		if (!marker || marker.ordered !== this.ordered) {
			return null;
		}
		return { start: line.start, end: line.next, marker };
	}

	matchEnd(context, start) {
		let cursor = start.start;
		let end = start.end;
		while (cursor < context.limit) {
			const line = context.readLine(cursor, context.limit);
			const marker = stripListItemMarker(line.text);
			if (marker && marker.ordered === this.ordered) {
				end = line.next;
				cursor = line.next;
				continue;
			}
			if (!line.text.trim()) {
				end = line.next;
				cursor = line.next;
				continue;
			}
			if (/^(?: {2,}|\t)/.test(line.text)) {
				end = line.next;
				cursor = line.next;
				continue;
			}
			break;
		}
		return { start: start.start, end };
	}

	process(context, start, end) {
		const items = [];
		let current = null;
		let cursor = start.start;
		while (cursor < end.end) {
			const line = context.readLine(cursor, end.end);
			const marker = stripListItemMarker(line.text);
			if (marker && marker.ordered === this.ordered) {
				if (current) {
					items.push(current);
				}
				current = {
					offset: line.start + line.text.indexOf(marker.content),
					lines: [marker.content],
					marker,
				};
				cursor = line.next;
				continue;
			}
			if (!current) {
				cursor = line.next;
				continue;
			}
			if (!line.text.trim()) {
				current.lines.push("");
				cursor = line.next;
				continue;
			}
			current.lines.push(line.text.replace(/^(?: {2,}|\t)/, ""));
			if (line.next <= cursor) {
				break;
			}
			cursor = line.next;
		}
		if (current) {
			items.push(current);
		}

		return {
			type: this.ordered ? "orderedList" : "bulletList",
			attributes: this.ordered ? { ordered: true, start: start.marker.start || 1 } : { ordered: false },
			start: start.start,
			end: end.end,
			parseInline: false,
			children: items.map((item) => ({
				type: "listItem",
				attributes: { marker: item.marker.marker },
				start: item.offset,
				end: item.offset + item.lines.join("\n").length,
				parseInline: false,
				children: parseInlineParagraphs(context, context.engine, [item]),
			})),
		};
	}
}

class ParagraphBlockParser extends BlockParser {
	constructor() {
		super();
		this.interruptsParagraph = false;
	}

	matchStart(context) {
		const line = context.readLine(context.offset, context.limit);
		if (!line.text.trim()) {
			return null;
		}
		return { start: context.offset };
	}

	matchEnd(context, start) {
		const end = context.engine.findNextBlockBoundary(context, start.start, context.limit);
		return { start: start.start, end };
	}

	process(context, start, end) {
		const content = trimRange(context, start.start, end.end);
		if (content.end <= content.start) {
			return null;
		}
		return {
			type: "paragraph",
			attributes: {},
			start: content.start,
			end: content.end,
		};
	}
}

function createFencedRegionParser(options = undefined) {
	const normalized = options || {};
	if (normalized.open || normalized.close) {
		return new DelimitedRegionParser({
			kind: normalized.kind || "literal",
			name: normalized.name || "code",
			open: normalized.open || /^```[^\n]*\n?/m,
			close: normalized.close || /^```\s*(?:\n|$)/m,
			parseContent: normalized.parseContent ?? false,
			allowOpen: normalized.allowOpen ?? true,
			requireLineStart: normalized.requireLineStart ?? true,
		});
	}
	return new FencedCodeRegionParser(normalized);
}

function createHtmlXmlTagParser(options = undefined) {
	return new HtmlXmlTagParser(options);
}

function createHeadingBlockParser() {
	return new HeadingBlockParser();
}

function createThematicBreakBlockParser() {
	return new ThematicBreakBlockParser();
}

function createIndentedCodeBlockParser() {
	return new IndentedCodeBlockParser();
}

function createBlockquoteBlockParser() {
	return new BlockquoteBlockParser();
}

function createOrderedListBlockParser() {
	return new ListBlockParser({ ordered: true });
}

function createUnorderedListBlockParser() {
	return new ListBlockParser({ ordered: false });
}

function createParagraphBlockParser() {
	return new ParagraphBlockParser();
}

function createMarkdownRegionParsers(options = undefined) {
	return [createFencedRegionParser(options)];
}

function createMarkdownBlockParsers() {
	return [
		createHeadingBlockParser(),
		createThematicBreakBlockParser(),
		createIndentedCodeBlockParser(),
		createBlockquoteBlockParser(),
		createOrderedListBlockParser(),
		createUnorderedListBlockParser(),
	];
}

export {
	DelimitedRegionParser,
	FencedCodeRegionParser,
	HtmlXmlTagParser,
	HeadingBlockParser,
	ThematicBreakBlockParser,
	IndentedCodeBlockParser,
	BlockquoteBlockParser,
	ListBlockParser,
	ParagraphBlockParser,
	createBlockquoteBlockParser,
	createFencedRegionParser,
	createHeadingBlockParser,
	createHtmlXmlTagParser,
	createIndentedCodeBlockParser,
	createMarkdownBlockParsers,
	createMarkdownRegionParsers,
	createOrderedListBlockParser,
	createParagraphBlockParser,
	createThematicBreakBlockParser,
	createUnorderedListBlockParser,
};
