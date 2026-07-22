import {
	BlockParser,
	ContainerParser,
	escapeRegExp,
	matchDelimiter,
	normalizeReferenceLabel,
	parseAttributes,
	RegionParser,
} from "../parser.js";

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

function countLeadingIndent(line) {
	const match = line.match(/^[ \t]*/);
	return match ? match[0].length : 0;
}

function stripListItemMarker(line) {
	const unordered = line.match(/^(\s{0,3})([-+*])(?:\s+|$)(.*)$/);
	if (unordered) {
		return {
			ordered: false,
			marker: unordered[2],
			indent: unordered[1].length,
			contentIndent: unordered[0].length - unordered[3].length,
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
		contentIndent: ordered[0].length - ordered[4].length,
		content: ordered[4],
		padding: ordered[0].length - ordered[4].length,
	};
}

function parseNestedBlocks(context, engine, items) {
	const blocks = [];
	for (const item of items) {
		const text = item.lines.map((line) => line.text).join("\n");
		if (!text.trim()) {
			continue;
		}
		blocks.push(...engine.parseVirtualBlocks(context, text, item.baseOffset));
	}
	return blocks;
}

function parseReferenceDefinitionLine(line) {
	const match = line.match(/^ {0,3}\[([^\]]+)\]:\s*(?:<([^>\n]+)>|(\S+))(?:\s+(?:"([^"]*)"|'([^']*)'|\(([^)]*)\)))?\s*$/);
	if (!match) {
		return null;
	}
	const label = normalizeReferenceLabel(match[1]);
	if (!label) {
		return null;
	}
	return {
		label,
		href: match[2] ?? match[3],
		title: match[4] ?? match[5] ?? match[6],
	};
}

const defaultVoidTags = [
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
];

const defaultRawTags = ["script", "style"];

const defaultBlockTags = [
	"address",
	"article",
	"aside",
	"blockquote",
	"body",
	"caption",
	"center",
	"colgroup",
	"dd",
	"details",
	"dialog",
	"dir",
	"div",
	"dl",
	"dt",
	"fieldset",
	"figcaption",
	"figure",
	"footer",
	"form",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"head",
	"header",
	"hgroup",
	"hr",
	"html",
	"legend",
	"li",
	"main",
	"menu",
	"nav",
	"ol",
	"p",
	"pre",
	"section",
	"summary",
	"table",
	"tbody",
	"td",
	"tfoot",
	"th",
	"thead",
	"tr",
	"ul",
];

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
		this.voidTags = new Set(
			(this.options.voidTags || defaultVoidTags).map((_) => _.toLowerCase()),
		);
		this.rawTags = new Set(
			(this.options.rawTags || defaultRawTags).map((_) => _.toLowerCase()),
		);
		this.blockTags = new Set(
			(this.options.blockTags || defaultBlockTags).map((_) => _.toLowerCase()),
		);
	}

	isKnownBlockTag(name) {
		return this.blockTags.has(name);
	}

	shouldTreatAsBlock(context, open) {
		if (this.isKnownBlockTag(open.normalizedName)) {
			return true;
		}
		if (open.selfClosing) {
			return false;
		}
		const close = this.matchClose(
			this.createInnerScope(context, open.end, context.limit),
			open,
		);
		if (!close) {
			return false;
		}
		return /\r?\n/.test(context.slice(open.contentStart, close.contentEnd));
	}

	createInnerScope(context, offset, limit) {
		return {
			...context,
			offset,
			limit,
			peek(length = 1, at = offset) {
				return context.peek(length, at);
			},
			slice(start, end) {
				return context.slice(start, end);
			},
		};
	}

	findStart(context) {
		const source = context.slice(context.offset, context.limit);
		const matcher = /<([A-Za-z_][\w:.-]*)(?:\s+([^<>]*?))?\s*(\/?)>/g;
		for (const match of source.matchAll(matcher)) {
			const start = context.offset + match.index;
			const end = start + match[0].length;
			const name = match[1];
			const normalizedName = name.toLowerCase();
			const open = {
				kind: "container",
				name,
				normalizedName,
				start,
				end,
				contentStart: end,
				attributes: parseAttributes(match[2] || ""),
				selfClosing: match[3] === "/" || this.voidTags.has(normalizedName),
				parseContent: !this.rawTags.has(normalizedName),
			};
			if (this.shouldTreatAsBlock(context, open)) {
				return open;
			}
		}
		return null;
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

class ReferenceDefinitionBlockParser extends BlockParser {
	collectReferences(context, engine) {
		let cursor = 0;
		while (cursor < context.source.length) {
			const line = engine.readLine(context, cursor, context.source.length);
			const definition = parseReferenceDefinitionLine(line.text);
			if (definition) {
				context.references.set(definition.label, {
					href: definition.href,
					title: definition.title,
				});
			}
			if (line.next <= cursor) {
				break;
			}
			cursor = line.next;
		}
	}

	matchStart(context) {
		const line = context.readLine(context.offset, context.limit);
		if (!parseReferenceDefinitionLine(line.text)) {
			return null;
		}
		return { start: line.start, end: line.next };
	}

	matchEnd(_context, start) {
		return { start: start.start, end: start.end };
	}

	process() {
		return [];
	}
}

class FencedCodeBlockParser extends BlockParser {
	matchStart(context) {
		const line = context.readLine(context.offset, context.limit);
		const match = line.text.match(/^( {0,3})(`{3,}|~{3,})(.*)$/);
		if (!match) {
			return null;
		}
		return {
			start: line.start,
			end: line.next,
			fence: match[2],
			marker: match[2][0],
			info: match[3].trim(),
		};
	}

	matchEnd(context, start) {
		const matcher = new RegExp(`^( {0,3})${escapeRegExp(start.fence)}${start.marker}*\\s*$`);
		let cursor = start.end;
		while (cursor < context.limit) {
			const line = context.readLine(cursor, context.limit);
			if (matcher.test(line.text)) {
				return { start: start.start, end: line.next, contentStart: start.end, contentEnd: line.start };
			}
			if (line.next <= cursor) {
				break;
			}
			cursor = line.next;
		}
		return { start: start.start, end: context.limit, contentStart: start.end, contentEnd: context.limit };
	}

	process(context, start, end) {
		const attributes = { fence: start.fence };
		if (start.info) {
			attributes.info = start.info;
			attributes.language = start.info.split(/\s+/, 1)[0];
		}
		return {
			type: "code",
			attributes,
			start: end.contentStart,
			end: end.contentEnd,
			parseInline: false,
			children: [context.factory.createTextNode(context.slice(end.contentStart, end.contentEnd))],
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
					current.lines.push({ text: line.text });
				}
				cursor = line.next;
				continue;
			}
			if (!match[2].trim()) {
				if (current) {
					current.lines.push({ text: "" });
				}
			} else {
				const contentStart = line.start + match[0].length - match[2].length;
				current ||= { baseOffset: contentStart, lines: [] };
				current.lines.push({ text: match[2] });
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
			children: parseNestedBlocks(context, context.engine, groups),
		};
	}
}

class ListBlockParser extends BlockParser {
	constructor(options = undefined) {
		super();
		this.options = options || {};
		this.ordered = this.options.ordered;
	}

	isSiblingMarker(marker, baseIndent) {
		return marker && marker.ordered === this.ordered && marker.indent <= baseIndent;
	}

	canContinueListItem(context, line, baseIndent, contentIndent, afterBlankLine) {
		if (!line.text.trim()) {
			return true;
		}

		const marker = stripListItemMarker(line.text);
		const indent = countLeadingIndent(line.text);

		if (this.isSiblingMarker(marker, baseIndent)) {
			return true;
		}

		if (indent >= contentIndent || (marker && marker.indent > baseIndent)) {
			return true;
		}

		if (afterBlankLine) {
			return false;
		}

		return !context.engine.isBlockBoundary(context, line.start, context.limit);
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
		const baseIndent = start.marker.indent;
		const contentIndent = Math.max(start.marker.contentIndent, baseIndent + 1);
		let cursor = start.start;
		let end = start.end;
		let afterBlankLine = false;
		while (cursor < context.limit) {
			const line = context.readLine(cursor, context.limit);
			const marker = stripListItemMarker(line.text);
			if (this.isSiblingMarker(marker, baseIndent)) {
				end = line.next;
				afterBlankLine = false;
				cursor = line.next;
				continue;
			}
			if (!this.canContinueListItem(context, line, baseIndent, contentIndent, afterBlankLine)) {
				break;
			}
			if (!line.text.trim()) {
				end = line.next;
				afterBlankLine = true;
				cursor = line.next;
				continue;
			}
			end = line.next;
			afterBlankLine = false;
			cursor = line.next;
		}
		return { start: start.start, end };
	}

	process(context, start, end) {
		const baseIndent = start.marker.indent;
		const contentIndent = Math.max(start.marker.contentIndent, baseIndent + 1);
		const items = [];
		let current = null;
		let cursor = start.start;
		let afterBlankLine = false;
		while (cursor < end.end) {
			const line = context.readLine(cursor, end.end);
			const marker = stripListItemMarker(line.text);
			const indent = countLeadingIndent(line.text);
			if (this.isSiblingMarker(marker, baseIndent)) {
				if (current) {
					items.push(current);
				}
				const prefixLength = marker.contentIndent;
				current = {
					baseOffset: line.start + prefixLength,
					lines: [{ text: marker.content }],
					marker,
					hadBlankLine: false,
				};
				afterBlankLine = false;
				cursor = line.next;
				continue;
			}
			if (!current) {
				cursor = line.next;
				continue;
			}
			if (!this.canContinueListItem(context, line, baseIndent, contentIndent, afterBlankLine)) {
				break;
			}
			if (!line.text.trim()) {
				current.lines.push({ text: "" });
				current.hadBlankLine = true;
				afterBlankLine = true;
				cursor = line.next;
				continue;
			}
			if (indent >= contentIndent) {
				current.lines.push({ text: line.text.slice(contentIndent) });
				afterBlankLine = false;
				cursor = line.next;
				continue;
			}
			if (marker && marker.indent > baseIndent) {
				current.lines.push({ text: line.text.slice(contentIndent) });
				afterBlankLine = false;
				cursor = line.next;
				continue;
			}
			current.lines.push({ text: line.text });
			afterBlankLine = false;
			if (line.next <= cursor) {
				break;
			}
			cursor = line.next;
		}
		if (current) {
			items.push(current);
		}

		const children = items.map((item) => ({
			type: "listItem",
			attributes: { marker: item.marker.marker },
			start: item.baseOffset,
			end: item.baseOffset + item.lines.map((line) => line.text).join("\n").length,
			parseInline: false,
			children: parseNestedBlocks(context, context.engine, [item]),
		}));

		const tight = items.every((item) => !item.hadBlankLine);

		for (const child of children) {
			child.attributes = { ...child.attributes, tight };
		}

		return {
			type: this.ordered ? "orderedList" : "bulletList",
			attributes: this.ordered ? { ordered: true, start: start.marker.start || 1, tight } : { ordered: false, tight },
			start: start.start,
			end: end.end,
			parseInline: false,
			children,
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

function createMarkdownRegionParsers(options = undefined) {
	return [createFencedRegionParser(options)];
}

function createMarkdownBlockParsers() {
	return [
		new HeadingBlockParser(),
		new ThematicBreakBlockParser(),
		new ReferenceDefinitionBlockParser(),
		new FencedCodeBlockParser(),
		new IndentedCodeBlockParser(),
		new BlockquoteBlockParser(),
		new ListBlockParser({ ordered: true }),
		new ListBlockParser({ ordered: false }),
	];
}

export {
	DelimitedRegionParser,
	FencedCodeRegionParser,
	HtmlXmlTagParser,
	HeadingBlockParser,
	ThematicBreakBlockParser,
	ReferenceDefinitionBlockParser,
	FencedCodeBlockParser,
	IndentedCodeBlockParser,
	BlockquoteBlockParser,
	ListBlockParser,
	ParagraphBlockParser,
	defaultBlockTags,
	defaultRawTags,
	defaultVoidTags,
	createFencedRegionParser,
	createMarkdownBlockParsers,
	createMarkdownRegionParsers,
};
