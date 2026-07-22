import {
	InlineParser,
	matchDelimiter,
	normalizeReferenceLabel,
	parseAttributes,
} from "../parser.js";
import {
	defaultBlockTags,
	defaultRawTags,
	defaultVoidTags,
} from "./blocks.js";

function createTextOrBreak(factory, value) {
	if (value === "\n") {
		return factory.createNode("hardBreak", {});
	}
	return factory.createTextNode(value);
}

function readBracketed(source, offset, openChar, closeChar) {
	if (source[offset] !== openChar) {
		return null;
	}
	let depth = 0;
	for (let index = offset; index < source.length; index += 1) {
		const char = source[index];
		if (char === "\\") {
			index += 1;
			continue;
		}
		if (char === openChar) {
			depth += 1;
			continue;
		}
		if (char === closeChar) {
			depth -= 1;
			if (depth === 0) {
				return {
					start: offset,
					end: index + 1,
					contentStart: offset + 1,
					contentEnd: index,
				};
			}
		}
	}
	return null;
}

function parseLinkTarget(source, offset) {
	if (source[offset] !== "(") {
		return null;
	}
	let index = offset + 1;
	while (index < source.length && /\s/.test(source[index])) {
		index += 1;
	}
	const hrefStart = index;
	while (
		index < source.length &&
		source[index] !== ")" &&
		!/\s/.test(source[index])
	) {
		index += 1;
	}
	if (index <= hrefStart) {
		return null;
	}
	const href = source.slice(hrefStart, index);
	while (index < source.length && /\s/.test(source[index])) {
		index += 1;
	}
	let title;
	if (source[index] === '"' || source[index] === "'") {
		const quote = source[index];
		const titleStart = index + 1;
		index += 1;
		while (index < source.length && source[index] !== quote) {
			index += 1;
		}
		if (index >= source.length) {
			return null;
		}
		title = source.slice(titleStart, index);
		index += 1;
		while (index < source.length && /\s/.test(source[index])) {
			index += 1;
		}
	}
	if (source[index] !== ")") {
		return null;
	}
	return { href, title, end: index + 1 };
}

function readReferenceTail(source, offset) {
	if (source[offset] !== "[") {
		return null;
	}
	const label = readBracketed(source, offset, "[", "]");
	if (!label) {
		return null;
	}
	return {
		end: label.end,
		label: source.slice(label.contentStart, label.contentEnd),
		explicit: true,
	};
}

function resolveReference(context, label, fallback = undefined) {
	const normalized = normalizeReferenceLabel(label || fallback || "");
	if (!normalized) {
		return null;
	}
	return context.references?.get(normalized) || null;
}

class DelimitedInlineParser extends InlineParser {
	constructor(options) {
		super();
		this.name = options.name;
		this.open = options.open;
		this.close = options.close || options.open;
		this.parseContent = options.parseContent ?? true;
	}

	match(context) {
		const open = matchDelimiter(
			context,
			this.open,
			context.offset,
			context.limit,
		);
		if (!open || open.start !== context.offset) {
			return null;
		}
		const close = matchDelimiter(context, this.close, open.end, context.limit);
		if (!close || close.end <= open.end) {
			return null;
		}
		return {
			name: this.name,
			start: open.start,
			end: close.end,
			contentStart: open.end,
			contentEnd: close.start,
			parseContent: this.parseContent,
		};
	}

	process(context, match) {
		const source = context.slice(match.contentStart, match.contentEnd);
		const children =
			this.parseContent && context.engine
				? context.engine.parseInlineNodes(context, source, match.contentStart)
				: [context.factory.createTextNode(source)];
		return context.factory.createNode(this.name, {}, ...children);
	}
}

class EscapeInlineParser extends InlineParser {
	match(context) {
		if (context.peek(1) !== "\\" || context.offset + 1 >= context.limit) {
			return null;
		}
		return {
			start: context.offset,
			end: context.offset + 2,
			value: context.peek(1, context.offset + 1),
		};
	}

	process(context, match) {
		return createTextOrBreak(context.factory, match.value);
	}
}

class HardBreakInlineParser extends InlineParser {
	match(context) {
		if (context.peek(3) === "  \n") {
			return { start: context.offset, end: context.offset + 3 };
		}
		return null;
	}

	process(context) {
		return context.factory.createNode("hardBreak", {});
	}
}

class CodeSpanInlineParser extends InlineParser {
	match(context) {
		const source = context.source;
		let length = 0;
		while (
			context.offset + length < context.limit &&
			source[context.offset + length] === "`"
		) {
			length += 1;
		}
		if (!length) {
			return null;
		}
		const fence = "`".repeat(length);
		const close = source.indexOf(fence, context.offset + length);
		if (close === -1 || close >= context.limit) {
			return null;
		}
		return {
			start: context.offset,
			end: close + length,
			contentStart: context.offset + length,
			contentEnd: close,
		};
	}

	process(context, match) {
		return context.factory.createNode(
			"code",
			{},
			context.factory.createTextNode(
				context.slice(match.contentStart, match.contentEnd),
			),
		);
	}
}

class EmphasisInlineParser extends InlineParser {
	constructor(options) {
		super();
		this.name = options.name;
		this.marker = options.marker;
		this.parseContent = options.parseContent ?? true;
	}

	match(context) {
		if (context.peek(this.marker.length) !== this.marker) {
			return null;
		}
		const close = context.source.indexOf(
			this.marker,
			context.offset + this.marker.length,
		);
		if (
			close === -1 ||
			close >= context.limit ||
			close === context.offset + this.marker.length
		) {
			return null;
		}
		return {
			start: context.offset,
			end: close + this.marker.length,
			contentStart: context.offset + this.marker.length,
			contentEnd: close,
		};
	}

	process(context, match) {
		const source = context.slice(match.contentStart, match.contentEnd);
		const children = this.parseContent
			? context.engine.parseInlineNodes(context, source, match.contentStart)
			: [context.factory.createTextNode(source)];
		return context.factory.createNode(this.name, {}, ...children);
	}
}

class LinkInlineParser extends InlineParser {
	match(context) {
		const label = readBracketed(context.source, context.offset, "[", "]");
		if (!label) {
			return null;
		}
		const target = parseLinkTarget(context.source, label.end);
		if (!target || label.end >= context.limit || target.end > context.limit) {
			return null;
		}
		return {
			start: context.offset,
			end: target.end,
			contentStart: label.contentStart,
			contentEnd: label.contentEnd,
			href: target.href,
			title: target.title,
		};
	}

	process(context, match) {
		const label = context.slice(match.contentStart, match.contentEnd);
		const children = context.engine.parseInlineNodes(
			context,
			label,
			match.contentStart,
		);
		return context.factory.createNode(
			"link",
			{ href: match.href, title: match.title },
			...children,
		);
	}
}

class ReferenceLinkInlineParser extends InlineParser {
	match(context) {
		const label = readBracketed(context.source, context.offset, "[", "]");
		if (!label) {
			return null;
		}

		let referenceLabel = context.slice(label.contentStart, label.contentEnd);
		let end = label.end;

		if (context.source[end] === "[") {
			const tail = readReferenceTail(context.source, end);
			if (!tail) {
				return null;
			}
			referenceLabel = tail.label || referenceLabel;
			end = tail.end;
		}

		const reference = resolveReference(
			context,
			referenceLabel,
			context.slice(label.contentStart, label.contentEnd),
		);
		if (!reference) {
			return null;
		}

		return {
			start: context.offset,
			end,
			contentStart: label.contentStart,
			contentEnd: label.contentEnd,
			reference,
		};
	}

	process(context, match) {
		const label = context.slice(match.contentStart, match.contentEnd);
		const children = context.engine.parseInlineNodes(
			context,
			label,
			match.contentStart,
		);
		return context.factory.createNode(
			"link",
			{ href: match.reference.href, title: match.reference.title },
			...children,
		);
	}
}

class ImageInlineParser extends InlineParser {
	match(context) {
		if (context.peek(2, context.offset) !== "![") {
			return null;
		}
		const label = readBracketed(context.source, context.offset + 1, "[", "]");
		if (!label) {
			return null;
		}
		const target = parseLinkTarget(context.source, label.end);
		if (!target || target.end > context.limit) {
			return null;
		}
		return {
			start: context.offset,
			end: target.end,
			alt: context.slice(label.contentStart, label.contentEnd),
			href: target.href,
			title: target.title,
		};
	}

	process(context, match) {
		return context.factory.createNode("image", {
			src: match.href,
			alt: match.alt,
			title: match.title,
		});
	}
}

class ReferenceImageInlineParser extends InlineParser {
	match(context) {
		if (context.peek(2, context.offset) !== "![") {
			return null;
		}
		const label = readBracketed(context.source, context.offset + 1, "[", "]");
		if (!label) {
			return null;
		}

		let referenceLabel = context.slice(label.contentStart, label.contentEnd);
		let end = label.end;

		if (context.source[end] === "[") {
			const tail = readReferenceTail(context.source, end);
			if (!tail) {
				return null;
			}
			referenceLabel = tail.label || referenceLabel;
			end = tail.end;
		}

		const reference = resolveReference(
			context,
			referenceLabel,
			context.slice(label.contentStart, label.contentEnd),
		);
		if (!reference) {
			return null;
		}

		return {
			start: context.offset,
			end,
			alt: context.slice(label.contentStart, label.contentEnd),
			reference,
		};
	}

	process(context, match) {
		return context.factory.createNode("image", {
			src: match.reference.href,
			alt: match.alt,
			title: match.reference.title,
		});
	}
}

class AutolinkInlineParser extends InlineParser {
	match(context) {
		if (context.peek(1) !== "<") {
			return null;
		}
		const end = context.source.indexOf(">", context.offset + 1);
		if (end === -1 || end >= context.limit) {
			return null;
		}
		const value = context.slice(context.offset + 1, end);
		if (!/^(?:https?:\/\/|mailto:|[^\s@]+@[^\s@]+\.[^\s@]+$)/.test(value)) {
			return null;
		}
		return { start: context.offset, end: end + 1, value };
	}

	process(context, match) {
		const href = match.value.includes(":")
			? match.value
			: `mailto:${match.value}`;
		return context.factory.createNode(
			"link",
			{ href },
			context.factory.createTextNode(match.value),
		);
	}
}

class HtmlXmlInlineParser extends InlineParser {
	constructor(options = undefined) {
		super();
		this.options = options || {};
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

	match(context) {
		const source = context.slice(context.offset, context.limit);
		const openMatch = source.match(
			/^<([A-Za-z_][\w:.-]*)(?:\s+([^<>]*?))?\s*(\/?)>/,
		);
		if (!openMatch) {
			return null;
		}

		const start = context.offset;
		const end = start + openMatch[0].length;
		const name = openMatch[1];
		const normalizedName = name.toLowerCase();
		const selfClosing =
			openMatch[3] === "/" || this.voidTags.has(normalizedName);
		const parseContent = !this.rawTags.has(normalizedName);

		if (this.blockTags.has(normalizedName)) {
			return null;
		}

		const open = {
			name,
			normalizedName,
			attributes: parseAttributes(openMatch[2] || ""),
			start,
			end,
			contentStart: end,
			selfClosing,
			parseContent,
		};

		if (selfClosing) {
			return { ...open, contentEnd: end };
		}

		const close = this.matchClose(context, open);
		if (!close?.closed) {
			return null;
		}
		if (/\r?\n/.test(context.slice(open.contentStart, close.contentEnd))) {
			return null;
		}

		return {
			...open,
			end: close.end,
			contentEnd: close.contentEnd,
		};
	}

	matchClose(context, open) {
		const source = context.slice(open.end, context.limit);
		const name = open.normalizedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		const matcher = new RegExp(
			`<(/?)(${name})(?:\\s+[^<>]*?)?\\s*(/?)>`,
			"gi",
		);
		let depth = 1;

		for (const match of source.matchAll(matcher)) {
			const start = open.end + match.index;
			const end = start + match[0].length;
			const isClosing = match[1] === "/";
			const isSelfClosing =
				match[3] === "/" || this.voidTags.has(match[2].toLowerCase());

			if (isClosing) {
				depth -= 1;
				if (depth === 0) {
					return {
						start,
						end,
						contentEnd: start,
						closed: true,
					};
				}
				continue;
			}

			if (!isSelfClosing) {
				depth += 1;
			}
		}

		return null;
	}

	process(context, match) {
		if (match.selfClosing) {
			return context.factory.createNode(match.name, match.attributes);
		}

		const source = context.slice(match.contentStart, match.contentEnd);
		const children = match.parseContent
			? context.engine.parseInlineNodes(context, source, match.contentStart)
			: [context.factory.createTextNode(source)];

		return context.factory.createNode(match.name, match.attributes, ...children);
	}
}

function createMarkdownInlineParsers() {
	return [
		new EscapeInlineParser(),
		new HardBreakInlineParser(),
		new CodeSpanInlineParser(),
		new ImageInlineParser(),
		new ReferenceImageInlineParser(),
		new LinkInlineParser(),
		new ReferenceLinkInlineParser(),
		new AutolinkInlineParser(),
		new HtmlXmlInlineParser(),
		new EmphasisInlineParser({ name: "strong", marker: "**" }),
		new EmphasisInlineParser({ name: "strong", marker: "__" }),
		new EmphasisInlineParser({ name: "delete", marker: "~~" }),
		new EmphasisInlineParser({ name: "em", marker: "*" }),
		new EmphasisInlineParser({ name: "em", marker: "_" }),
	];
}

export {
	AutolinkInlineParser,
	CodeSpanInlineParser,
	createMarkdownInlineParsers,
	DelimitedInlineParser,
	EmphasisInlineParser,
	EscapeInlineParser,
	HardBreakInlineParser,
	HtmlXmlInlineParser,
	ImageInlineParser,
	LinkInlineParser,
	ReferenceImageInlineParser,
	ReferenceLinkInlineParser,
};
