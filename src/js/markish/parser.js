import { DocumentFactory } from "./model.js";
import { createProfile } from "./profile.js";

function escapeRegExp(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseAttributes(source) {
	const attributes = {};
	const matcher =
		/([A-Za-z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+)))?/g;
	for (const match of source.matchAll(matcher)) {
		attributes[match[1]] = match[2] ?? match[3] ?? match[4] ?? true;
	}
	return attributes;
}

function normalizeReferenceLabel(value) {
	return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function matchDelimiter(context, delimiter, start, limit) {
	if (!delimiter) {
		return null;
	}
	if (typeof delimiter === "string") {
		const index = context.source.indexOf(delimiter, start);
		if (index === -1 || index >= limit) {
			return null;
		}
		return { start: index, end: index + delimiter.length };
	}
	if (delimiter instanceof RegExp) {
		const source = context.slice(start, limit);
		const flags = delimiter.flags.includes("g")
			? delimiter.flags
			: `${delimiter.flags}g`;
		const matcher = new RegExp(delimiter.source, flags);
		const match = matcher.exec(source);
		if (!match) {
			return null;
		}
		const index = start + match.index;
		return { start: index, end: index + match[0].length, match };
	}
	return null;
}

class InlineParser {
	match(_context) {}
	process(_context, _match) {}
}

class BlockParser {
	matchStart(_context) {}
	matchEnd(_context, _start) {}
	process(_context, _start, _end) {}
}

class RegionParser {
	findStart(_context) {}
	matchStart(_context) {}
	matchEnd(_context, _start) {}
	createRegion(_context, _start, _end) {}
}

class ContainerParser extends RegionParser {
	matchOpen(context) {
		return this.matchStart(context);
	}

	matchClose(context, open) {
		return this.matchEnd(context, open);
	}

	parseAttributes(_context, open) {
		return open?.attributes || {};
	}

	createContainer(context, open, close) {
		return this.createRegion(context, open, close);
	}
}

class TagParser extends ContainerParser {}

class ParserContext {
	constructor(source = "", p = undefined, options = undefined) {
		this.profile = createProfile(p);
		this.factory = this.profile.factory || new DocumentFactory();
		this.engine = null;
		this.options = { ...this.profile.options, ...options };
		this.source = source;
		this.offset = 0;
		this.line = 1;
		this.column = 1;
		this.limit = source.length;
		this.document = this.factory.createDocument(
			{ root: this.profile.root },
			[],
			[],
		);
		this.regions = [];
		this.regionStack = [];
		this.currentRegion = null;
		this.currentBlock = null;
		this.committedOffset = 0;
		this.revision = 0;
		this.pendingRegionScan = true;
		this.pendingScanRegion = null;
		this.pendingReferenceScan = true;
		this.pendingContainerReconciliation = true;
		this.dirtyRegionIds = new Set();
		this.references = new Map();
	}

	eof() {
		return this.offset >= this.limit;
	}

	peek(length = 1, offset = this.offset) {
		return this.source.slice(offset, offset + length);
	}

	slice(start, end) {
		return this.source.slice(start, end);
	}

	advance(count = 1) {
		const start = this.offset;
		const value = this.source.slice(start, start + count);
		for (const char of value) {
			this.offset += 1;
			if (char === "\n") {
				this.line += 1;
				this.column = 1;
			} else {
				this.column += 1;
			}
		}
		return value;
	}

	moveTo(offset) {
		this.offset = Math.max(0, Math.min(offset, this.limit));
		this.line = 1;
		this.column = 1;
		for (let index = 0; index < this.offset; index += 1) {
			if (this.source[index] === "\n") {
				this.line += 1;
				this.column = 1;
			} else {
				this.column += 1;
			}
		}
	}

	mark() {
		return {
			offset: this.offset,
			line: this.line,
			column: this.column,
			limit: this.limit,
			currentRegion: this.currentRegion,
			currentBlock: this.currentBlock,
		};
	}

	restore(mark) {
		this.offset = mark.offset;
		this.line = mark.line;
		this.column = mark.column;
		this.limit = mark.limit;
		this.currentRegion = mark.currentRegion;
		this.currentBlock = mark.currentBlock;
	}

	enterRegion(region) {
		this.regionStack.push(region);
		this.currentRegion = region;
		this.offset = region.contentStart;
		this.limit = region.contentEnd;
	}

	leaveRegion() {
		this.regionStack.pop();
		this.currentRegion = this.regionStack[this.regionStack.length - 1] || null;
		if (this.currentRegion) {
			this.offset = this.currentRegion.contentStart;
			this.limit = this.currentRegion.contentEnd;
		} else {
			this.limit = this.source.length;
		}
	}

	append(text) {
		return this.replace(this.source.length, this.source.length, text);
	}

	replace(start, end, value) {
		this.source = `${this.source.slice(0, start)}${value}${this.source.slice(end)}`;
		this.limit = this.source.length;
		this.invalidate(start, Math.max(end, start + value.length));
		this.shiftOffsets(start, end, value.length - (end - start));
		return this;
	}

	shiftOffsets(start, end, delta, regions = this.regions) {
		if (!delta) return;
		for (const region of regions) {
			if (region.start >= end) region.start += delta;
			if (region.end >= end) region.end += delta;
			if (region.contentStart >= end) region.contentStart += delta;
			if (region.contentEnd >= end) region.contentEnd += delta;
			if (region.state !== "dirty") {
				region.children = this.shiftNodeOffsets(
					region.children || [],
					delta,
				);
			}
			this.shiftOffsets(start, end, delta, region.regions || []);
		}
	}

	shiftNodeOffsets(nodes, delta) {
		return nodes.map((node) => {
			if (!node || typeof node !== "object") return node;
			const shifted = { ...node };
			if (typeof shifted.start === "number" && shifted.start >= 0) {
				shifted.start += delta;
			}
			if (typeof shifted.end === "number" && shifted.end >= 0) {
				shifted.end += delta;
			}
			if (Array.isArray(shifted.children)) {
				shifted.children = this.shiftNodeOffsets(shifted.children, delta);
			}
			return shifted;
		});
	}

	invalidate(start = 0, end = this.source.length) {
		const ownership = this.findOwningRegionInfo(start, end);
		if (ownership) {
			const { region, parent } = ownership;
			this.markRegionDirty(region);
			if (region.kind === "text") {
				this.scheduleRegionScan(parent || null);
			} else if (region.kind === "container") {
				this.scheduleRegionScan(parent || null);
			} else {
				// Delimiter-based regions can open or close after an edit anywhere
				// in their content, so rescan their containing scope.
				this.scheduleRegionScan(parent || null);
			}
		} else {
			this.scheduleRegionScan(null);
		}
		return this;
	}

	findOwningRegion(start, end, regions = this.regions) {
		return this.findOwningRegionInfo(start, end, regions)?.region || null;
	}

	findOwningRegionInfo(start, end, regions = this.regions, parent = null) {
		for (const region of regions) {
			if (start >= region.start && end <= region.end) {
				const nested = this.findOwningRegionInfo(
					start,
					end,
					region.regions || [],
					region,
				);
				return nested || { region, parent };
			}
		}
		return null;
	}

	markRegionDirty(region) {
		region.state = "dirty";
		region.draftChildren = [];
		region.draftRegions = [];
		this.dirtyRegionIds.add(region.id);
	}

	scheduleRegionScan(region = null) {
		this.pendingRegionScan = true;
		this.pendingReferenceScan = true;
		this.pendingContainerReconciliation = true;
		if (region === null || this.pendingScanRegion === null) {
			this.pendingScanRegion = region;
			return;
		}
		if (this.pendingScanRegion !== region) {
			this.pendingScanRegion = null;
		}
	}

	clearPendingRegionScan() {
		this.pendingRegionScan = false;
		this.pendingScanRegion = null;
	}

	nextDirtyRegion(regions = this.regions) {
		for (const region of regions) {
			if (region.state === "dirty") {
				return region;
			}
			const nested = this.nextDirtyRegion(region.regions || []);
			if (nested) {
				return nested;
			}
		}
		return null;
	}

	commitRegion(region) {
		region.children = region.draftChildren;
		region.regions = region.draftRegions;
		region.state = region.closed ? "committed" : "open";
		region.revision += 1;
		this.dirtyRegionIds.delete(region.id);
		this.committedOffset = Math.max(this.committedOffset, region.end);
		this.revision += 1;
	}

	refreshDocumentChildren() {
		this.document.regions = this.regions;
		this.document.children = this.factory.flattenRegionChildren(this.regions);
	}
}

class ParserEngine {
	constructor(p = undefined) {
		this.profile = createProfile(p);
	}

	createContext(source = "", p = this.profile, options = undefined) {
		const context = new ParserContext(source, p, options);
		context.engine = this;
		return context;
	}

	parse(source, p = this.profile, options = undefined) {
		const context = this.createContext(source, p, options);
		while (this.step(context)) {
			// Continue until the pipeline reaches a stable state.
		}
		context.refreshDocumentChildren();
		return context.document;
	}

	step(context) {
		if (context.pendingReferenceScan) {
			this.rebuildReferences(context);
			return true;
		}

		if (context.pendingRegionScan) {
			const owner = context.pendingScanRegion;
			this.scanRegions(context, owner || undefined);
			context.clearPendingRegionScan();
			return true;
		}

		if (context.pendingContainerReconciliation) {
			this.reconcileContainers(context);
			return true;
		}

		const region = context.nextDirtyRegion();
		if (!region) {
			context.refreshDocumentChildren();
			return false;
		}

		this.parseRegion(context, region);
		return true;
	}

	scanRegions(context, owner = undefined, start = undefined, end = undefined) {
		const regionStart = start ?? (owner ? owner.contentStart : 0);
		const regionEnd = end ?? (owner ? owner.contentEnd : context.source.length);
		const previous = owner ? owner.regions || [] : context.regions || [];
		const scanned = [];
		let offset = regionStart;

		while (offset < regionEnd) {
			const match = this.matchRegion(context, offset, regionEnd);
			if (match) {
				scanned.push(this.createMatchedRegion(context, match));
				offset = match.end.end;
				continue;
			}

			const nextOffset = this.findNextRegionBoundary(
				context,
				offset + 1,
				regionEnd,
			);
			scanned.push(this.createTextRegion(context, offset, nextOffset));
			offset = nextOffset;
		}

		const stable = this.reuseRegionIds(context, previous, scanned);
		if (owner) {
			owner.regions = stable;
			owner.draftRegions = stable;
			owner.state = owner.closed ? "dirty" : "open";
		} else {
			context.regions = stable;
		}

		context.pendingScanRegion = null;
		context.pendingContainerReconciliation = true;
	}

	regionKey(context, region) {
		const source = context.slice(region.start, region.end);
		let hash = 2166136261;
		for (let index = 0; index < source.length; index += 1) {
			hash ^= source.charCodeAt(index);
			hash = Math.imul(hash, 16777619);
		}
		return `${region.kind}:${region.name || ""}:${(hash >>> 0).toString(36)}:${source.length}`;
	}

	reuseRegionIds(context, previous, scanned) {
		const candidates = new Map();
		for (const region of previous) {
			const key = region.sourceKey || `${region.kind}:${region.name || ""}`;
			const list = candidates.get(key) || [];
			list.push(region);
			candidates.set(key, list);
		}

		return scanned.map((region) => {
			const sourceKey = this.regionKey(context, region);
			const key = sourceKey;
			const list = candidates.get(key);
			const previousRegion = list?.shift();
			return {
				...region,
				sourceKey,
				id: previousRegion?.id || region.id,
				revision: previousRegion?.revision || region.revision,
			};
		});
	}

	matchRegion(context, offset, limit) {
		for (const parser of context.profile.regions) {
			const scope = this.createScanScope(context, offset, limit);
			const start = parser.matchStart(scope);
			if (!start) {
				continue;
			}
			const end = parser.matchEnd(scope, start);
			if (!end || end.end <= offset) {
				continue;
			}
			return { parser, start, end, kind: end.kind || start.kind };
		}
		return null;
	}

	findNextRegionBoundary(context, offset, limit) {
		let boundary = limit;
		for (const parser of context.profile.regions) {
			const scope = this.createScanScope(context, offset, limit);
			const start = parser.findStart
				? parser.findStart(scope)
				: parser.matchStart(scope);
			if (start && start.start < boundary) {
				boundary = start.start;
			}
		}
		return boundary;
	}

	createScanScope(context, offset, limit) {
		return {
			...context,
			offset,
			limit,
			lineStart: (at = offset) => this.lineStart(context, at),
			lineEnd: (at = offset, max = limit) => this.lineEnd(context, at, max),
			nextLine: (at = offset, max = limit) => this.nextLine(context, at, max),
			isLineStart: (at = offset) => this.isLineStart(context, at),
			readLine: (at = offset, max = limit) => this.readLine(context, at, max),
			skipBlankLines: (at = offset, max = limit) =>
				this.skipBlankLines(context, at, max),
			peek(length = 1, at = offset) {
				return context.peek(length, at);
			},
			slice(start, end) {
				return context.slice(start, end);
			},
		};
	}

	lineStart(context, offset) {
		let cursor = Math.max(0, Math.min(offset, context.source.length));
		while (cursor > 0 && context.source[cursor - 1] !== "\n") {
			cursor -= 1;
		}
		return cursor;
	}

	lineEnd(context, offset, limit = context.source.length) {
		let cursor = Math.max(0, Math.min(offset, limit));
		while (cursor < limit && context.source[cursor] !== "\n") {
			cursor += 1;
		}
		return cursor;
	}

	nextLine(context, offset, limit = context.source.length) {
		const end = this.lineEnd(context, offset, limit);
		return end < limit && context.source[end] === "\n" ? end + 1 : end;
	}

	isLineStart(context, offset) {
		return offset <= 0 || context.source[offset - 1] === "\n";
	}

	readLine(context, offset, limit = context.source.length) {
		const start = this.lineStart(context, offset);
		const end = this.lineEnd(context, offset, limit);
		return {
			start,
			end,
			text: context.slice(start, end),
			next: end < limit && context.source[end] === "\n" ? end + 1 : end,
		};
	}

	skipBlankLines(context, offset, limit = context.source.length) {
		let cursor = Math.max(0, Math.min(offset, limit));
		while (cursor < limit) {
			const line = this.readLine(context, cursor, limit);
			if (line.text.trim()) {
				break;
			}
			if (line.next <= cursor) {
				break;
			}
			cursor = line.next;
		}
		return cursor;
	}

	createMatchedRegion(context, match) {
		const createRegion = match.parser.createRegion?.bind(match.parser);
		const region = createRegion
			? createRegion(context, match.start, match.end)
			: null;
		const start = match.start.start;
		const end = match.end.end;
		return this.normalizeRegion(region, {
			kind: match.kind || match.start.kind || "region",
			start,
			end,
			contentStart: match.start.contentStart ?? start,
			contentEnd: match.end.contentEnd ?? end,
			closed: Boolean(match.end.closed ?? true),
			parser: match.parser,
			parseContent: match.end.parseContent ?? match.start.parseContent,
		});
	}

	createTextRegion(_context, start, end) {
		return this.normalizeRegion(null, {
			kind: "text",
			start,
			end,
			contentStart: start,
			contentEnd: end,
			closed: true,
			parser: null,
		});
	}

	normalizeRegion(region, defaults) {
		const value = region || {};
		const normalized = {
			id: value.id || `${defaults.kind}:${defaults.start}:${defaults.end}`,
			type: value.type || "region",
			kind: value.kind || defaults.kind,
			name: value.name,
			attributes: value.attributes || {},
			start: value.start ?? defaults.start,
			end: value.end ?? defaults.end,
			contentStart: value.contentStart ?? defaults.contentStart,
			contentEnd: value.contentEnd ?? defaults.contentEnd,
			closed: value.closed ?? defaults.closed,
			parser: value.parser ?? defaults.parser,
			parseContent: value.parseContent ?? defaults.parseContent ?? true,
			state: value.state || (defaults.closed ? "dirty" : "open"),
			children: value.children || [],
			regions: value.regions || [],
			draftChildren: value.draftChildren || [],
			draftRegions: value.draftRegions || [],
			revision: value.revision || 0,
		};
		return normalized;
	}

	reconcileContainers(context, regions = context.regions) {
		for (let index = 0; index < regions.length; index += 1) {
			const region = regions[index];
			if (region.kind === "text") {
				const replacement = this.matchContainerInRegion(context, region);
				if (replacement) {
					regions.splice(index, 1, ...replacement);
					index -= 1;
					continue;
				}
			}

			if (region.kind === "container") {
				this.scanRegions(
					context,
					region,
					region.contentStart,
					region.contentEnd,
				);
				context.markRegionDirty(region);
				this.reconcileContainers(context, region.regions);
			}
		}

		context.pendingContainerReconciliation = false;
	}

	matchContainerInRegion(context, region) {
		for (const parser of context.profile.containers) {
			const scope = this.createScanScope(context, region.start, region.end);
			const open = parser.findStart
				? parser.findStart(scope)
				: parser.matchOpen(scope);
			if (!open || open.start < region.start || open.start >= region.end) {
				continue;
			}
			const close = parser.matchClose(
				this.createScanScope(context, open.end, region.end),
				open,
			);
			if (!close || close.end > region.end) {
				continue;
			}
			const container = parser.createContainer(context, open, close) || {};
			const normalized = this.normalizeRegion(container, {
				kind: "container",
				start: open.start,
				end: close.end,
				contentStart: open.contentStart ?? open.end,
				contentEnd: close.contentEnd ?? close.start,
				closed: Boolean(close.closed ?? true),
				parser,
				parseContent: close.parseContent ?? open.parseContent ?? true,
			});
			context.markRegionDirty(normalized);
			const parts = [];
			if (region.start < normalized.start) {
				parts.push(
					this.createTextRegion(context, region.start, normalized.start),
				);
			}
			parts.push(normalized);
			if (normalized.end < region.end) {
				parts.push(this.createTextRegion(context, normalized.end, region.end));
			}
			return parts;
		}
		return null;
	}

	parseRegion(context, region) {
		const mark = context.mark();
		context.enterRegion(region);
		region.draftChildren = this.parseBlocks(context, region);
		region.draftRegions = region.regions || [];
		context.commitRegion(region);
		context.leaveRegion();
		context.restore(mark);
		context.refreshDocumentChildren();
	}

	parseBlocks(context, region) {
		if (region.kind === "container") {
			let children = [];
			if (region.parseContent === false) {
				children = [
					context.factory.createTextNode(
						context.slice(region.contentStart, region.contentEnd),
					),
				];
			} else if (Array.isArray(region.regions) && region.regions.length) {
				for (const nested of region.regions) {
					children.push(...this.parseRegionChildren(context, nested));
				}
			}
			return [
				{
					type: region.name || "container",
					attributes: region.attributes || {},
					start: region.start,
					end: region.end,
					parseInline: false,
					children,
				},
			];
		}
		return this.parseRegionChildren(context, region);
	}

	parseRegionChildren(context, region) {
		if (region.kind === "container") {
			return this.parseBlocks(context, region);
		}

		if (region.parseContent === false) {
			return [
				{
					type: region.name || region.kind || "literal",
					attributes: region.attributes || {},
					start: region.contentStart,
					end: region.contentEnd,
					parseInline: false,
					children: [
						context.factory.createTextNode(
							context.slice(region.contentStart, region.contentEnd),
						),
					],
				},
			];
		}

		return this.parseBlockRange(
			context,
			region.contentStart,
			region.contentEnd,
		);
	}

	parseVirtualBlocks(context, source, baseOffset = 0) {
		const virtualContext = {
			...context,
			source,
			limit: source.length,
			offset: 0,
			peek(length = 1, offset = 0) {
				return source.slice(offset, offset + length);
			},
			slice(start, end) {
				return source.slice(start, end);
			},
		};
		const blocks = this.parseBlockRange(virtualContext, 0, source.length);
		return this.shiftNodeOffsets(blocks, baseOffset);
	}

	shiftNodeOffsets(nodes, delta) {
		return nodes.map((node) => this.shiftNodeOffset(node, delta));
	}

	shiftNodeOffset(node, delta) {
		if (!node || typeof node !== "object") {
			return node;
		}
		const shifted = { ...node };
		if (typeof shifted.start === "number") {
			shifted.start += delta;
		}
		if (typeof shifted.end === "number") {
			shifted.end += delta;
		}
		if (Array.isArray(shifted.children)) {
			shifted.children = shifted.children.map((child) =>
				this.shiftNodeOffset(child, delta),
			);
		}
		return shifted;
	}

	parseBlockRange(context, start, end) {
		const nodes = [];
		let cursor = this.skipBlankLines(context, start, end);

		while (cursor < end) {
			const matched = this.parseNextBlock(context, cursor, end);
			if (matched) {
				nodes.push(...matched.blocks);
				cursor = this.skipBlankLines(
					context,
					Math.max(cursor + 1, matched.end),
					end,
				);
				continue;
			}

			const boundary = this.findNextBlockBoundary(context, cursor, end);
			const paragraph = this.createParagraphNode(context, cursor, boundary);
			if (paragraph) {
				nodes.push(paragraph);
			}
			cursor = this.skipBlankLines(
				context,
				Math.max(cursor + 1, boundary),
				end,
			);
		}

		return nodes;
	}

	parseNextBlock(context, cursor, limit) {
		for (const parser of context.profile.blocks) {
			const scope = this.createScanScope(context, cursor, limit);
			const start = parser.matchStart(scope);
			if (!start || start.start !== cursor) {
				continue;
			}
			const end = parser.matchEnd(scope, start);
			if (!end || end.end <= cursor) {
				continue;
			}
			const block = parser.process(scope, start, end);
			if (!block) {
				continue;
			}
			const blocks = Array.isArray(block) ? block : [block];
			this.finalizeBlocks(context, blocks);
			const parsedEnd = this.resolveBlockEnd(blocks, end.end);
			if (parsedEnd <= cursor) {
				continue;
			}
			return { blocks, end: parsedEnd };
		}
		return null;
	}

	resolveBlockEnd(blocks, fallback) {
		let boundary = fallback;
		for (const block of blocks) {
			if (block && typeof block.end === "number") {
				boundary = Math.max(boundary, block.end);
			}
		}
		return boundary;
	}

	finalizeBlocks(context, blocks) {
		for (const current of blocks) {
			if (!current || current.parseInline === false) {
				continue;
			}
			if (Array.isArray(current.children) && current.children.length) {
				continue;
			}
			if (current.start !== undefined && current.end !== undefined) {
				current.children = this.parseInlines(context, current);
			}
		}
	}

	findNextBlockBoundary(context, cursor, limit) {
		let lineStart = cursor;
		while (lineStart < limit) {
			const line = this.readLine(context, lineStart, limit);
			if (line.start !== cursor && !line.text.trim()) {
				return line.start;
			}
			if (
				line.start !== cursor &&
				this.isBlockBoundary(context, line.start, limit)
			) {
				return line.start;
			}
			if (line.next <= lineStart) {
				break;
			}
			lineStart = line.next;
		}
		return limit;
	}

	isBlockBoundary(context, offset, limit) {
		for (const parser of context.profile.blocks) {
			if (parser?.interruptsParagraph === false) {
				continue;
			}
			const scope = this.createScanScope(context, offset, limit);
			const start = parser.matchStart(scope);
			if (start && start.start === offset) {
				return true;
			}
		}
		return false;
	}

	rebuildReferences(context) {
		context.references = new Map();
		for (const parser of context.profile.blocks) {
			if (typeof parser.collectReferences === "function") {
				parser.collectReferences(context, this);
			}
		}
		context.pendingReferenceScan = false;
	}

	createParagraphNode(context, start, end) {
		let blockStart = start;
		let blockEnd = end;
		while (blockStart < blockEnd && /\s/.test(context.source[blockStart])) {
			blockStart += 1;
		}
		while (blockEnd > blockStart && /\s/.test(context.source[blockEnd - 1])) {
			blockEnd -= 1;
		}
		if (blockEnd <= blockStart) {
			return null;
		}
		return {
			type: "paragraph",
			attributes: {},
			start: blockStart,
			end: blockEnd,
			children: this.parseInlineNodes(
				context,
				context.slice(blockStart, blockEnd),
				blockStart,
			),
		};
	}

	parseInlines(context, block) {
		const source = context.slice(block.start, block.end);
		return this.parseInlineNodes(context, source, block.start);
	}

	parseInlineNodes(context, source, _startOffset) {
		if (!source) {
			return [];
		}

		const nodes = [];
		let cursor = 0;
		let buffer = "";
		const limit = source.length;

		while (cursor < limit) {
			const scope = {
				...context,
				source,
				offset: cursor,
				limit,
				peek: (length = 1, offset = cursor) =>
					source.slice(offset, offset + length),
				slice: (start, end) => source.slice(start, end),
			};

			let matched = false;
			for (const parser of context.profile.inlines) {
				const match = parser.match(scope);
				if (!match || match.start !== cursor || match.end <= cursor) {
					continue;
				}
				if (buffer) {
					nodes.push(context.factory.createTextNode(buffer));
					buffer = "";
				}
				const processed = parser.process(scope, match);
				if (processed) {
					nodes.push(...(Array.isArray(processed) ? processed : [processed]));
				}
				cursor = match.end;
				matched = true;
				break;
			}

			if (!matched) {
				buffer += source.slice(cursor, cursor + 1);
				cursor += 1;
			}
		}

		if (buffer) {
			nodes.push(context.factory.createTextNode(buffer));
		}

		return nodes;
	}
}

export {
	BlockParser,
	ContainerParser,
	escapeRegExp,
	InlineParser,
	matchDelimiter,
	normalizeReferenceLabel,
	ParserContext,
	ParserEngine,
	parseAttributes,
	RegionParser,
	TagParser,
};
