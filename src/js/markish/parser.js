import { DocumentFactory } from "./model.js";
import { normalizeProfile } from "./profile.js";

class InlineParser {
	match(context) {}
	process(context, match) {}
}

class BlockParser {
	matchStart(context) {}
	matchEnd(context, start) {}
	process(context, start, end) {}
}

class RegionParser {
	matchStart(context) {}
	matchEnd(context, start) {}
	createRegion(context, start, end) {}
}

class ContainerParser extends RegionParser {
	matchOpen(context) {
		return this.matchStart(context);
	}

	matchClose(context, open) {
		return this.matchEnd(context, open);
	}

	parseAttributes(context, open) {
		return open?.attributes || {};
	}

	createContainer(context, open, close) {
		return this.createRegion(context, open, close);
	}
}

class TagParser extends ContainerParser {
}

class ParserContext {
	constructor(source = "", profile = undefined, options = undefined) {
		this.profile = normalizeProfile(profile);
		this.factory = this.profile.factory || new DocumentFactory();
		this.options = { ...this.profile.options, ...options };
		this.source = source;
		this.offset = 0;
		this.line = 1;
		this.column = 1;
		this.limit = source.length;
		this.document = this.factory.createDocument({ root: this.profile.root }, [], []);
		this.regions = [];
		this.regionStack = [];
		this.currentRegion = null;
		this.currentBlock = null;
		this.committedOffset = 0;
		this.revision = 0;
		this.pendingRegionScan = true;
		this.pendingContainerReconciliation = true;
		this.dirtyRegionIds = new Set();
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
		return this;
	}

	invalidate(start = 0, end = this.source.length) {
		const region = this.findOwningRegion(start, end);
		if (region) {
			this.markRegionDirty(region);
		} else {
			this.pendingRegionScan = true;
			this.pendingContainerReconciliation = true;
		}
		return this;
	}

	findOwningRegion(start, end, regions = this.regions) {
		for (const region of regions) {
			if (start >= region.start && end <= region.end) {
				const nested = this.findOwningRegion(start, end, region.regions || []);
				return nested || region;
			}
		}
		return null;
	}

	markRegionDirty(region) {
		region.state = "dirty";
		region.draftChildren = [];
		region.draftRegions = [];
		this.dirtyRegionIds.add(region.id);
		this.pendingRegionScan = true;
		this.pendingContainerReconciliation = true;
	}

	nextDirtyRegion(regions = this.regions) {
		for (const region of regions) {
			if (region.state === "dirty" || region.state === "open") {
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
		this.document.children = this.factory.flattenRegions(this.regions);
	}
	}

class ParserEngine {
	constructor(profile = undefined) {
		this.profile = normalizeProfile(profile);
	}

	createContext(source = "", profile = this.profile, options = undefined) {
		return new ParserContext(source, profile, options);
	}

	parse(source, profile = this.profile, options = undefined) {
		const context = this.createContext(source, profile, options);
		while (this.step(context)) {
			// Continue until the pipeline reaches a stable state.
		}
		context.refreshDocumentChildren();
		return context.document;
	}

	step(context) {
		if (context.pendingRegionScan) {
			this.scanRegions(context);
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
		const scanned = [];
		let offset = regionStart;

		while (offset < regionEnd) {
			const match = this.matchRegion(context, offset, regionEnd);
			if (match) {
				scanned.push(this.createMatchedRegion(context, match));
				offset = match.end.end;
				continue;
			}

			const nextOffset = this.findNextRegionBoundary(context, offset + 1, regionEnd);
			scanned.push(this.createTextRegion(context, offset, nextOffset));
			offset = nextOffset;
		}

		if (owner) {
			owner.regions = scanned;
			owner.draftRegions = scanned;
			owner.state = owner.closed ? "dirty" : "open";
		} else {
			context.regions = scanned;
		}

		context.pendingRegionScan = false;
		context.pendingContainerReconciliation = true;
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
			const start = parser.matchStart(scope);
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
			peek(length = 1, at = offset) {
				return context.peek(length, at);
			},
			slice(start, end) {
				return context.slice(start, end);
			},
		};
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
		});
	}

	createTextRegion(context, start, end) {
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
				this.scanRegions(context, region, region.contentStart, region.contentEnd);
				this.reconcileContainers(context, region.regions);
			}
		}

		context.pendingContainerReconciliation = false;
	}

	matchContainerInRegion(context, region) {
		for (const parser of context.profile.containers) {
			const open = parser.matchOpen(this.createScanScope(context, region.start, region.end));
			if (!open || open.start < region.start || open.start >= region.end) {
				continue;
			}
			const close = parser.matchClose(this.createScanScope(context, open.end, region.end), open);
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
			});
			const parts = [];
			if (region.start < normalized.start) {
				parts.push(this.createTextRegion(context, region.start, normalized.start));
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
		if (region.kind === "container" && Array.isArray(region.regions) && region.regions.length) {
			const children = [];
			for (const nested of region.regions) {
				children.push(...this.parseRegionChildren(context, nested));
			}
			return children;
		}
		return this.parseRegionChildren(context, region);
	}

	parseRegionChildren(context, region) {
		for (const parser of context.profile.blocks) {
			const scope = this.createScanScope(context, region.contentStart, region.contentEnd);
			const start = parser.matchStart(scope);
			if (!start || start.start !== region.contentStart) {
				continue;
			}
			const end = parser.matchEnd(scope, start);
			if (!end) {
				continue;
			}
			const block = parser.process(scope, start, end);
			if (!block) {
				continue;
			}
			block.children = this.parseInlines(context, block);
			return [block];
		}

		const value = context.slice(region.contentStart, region.contentEnd);
		return [
			{
				type: region.kind === "container" ? region.name || "container" : "paragraph",
				attributes: region.attributes || {},
				start: region.contentStart,
				end: region.contentEnd,
				children: this.parseInlineNodes(context, value, region.contentStart),
			},
		];
	}

	parseInlines(context, block) {
		const source = context.slice(block.start, block.end);
		return this.parseInlineNodes(context, source, block.start);
	}

	parseInlineNodes(context, source, startOffset) {
		if (!source) {
			return [];
		}

		for (const parser of context.profile.inlines) {
			const scope = {
				...context,
				offset: startOffset,
				limit: startOffset + source.length,
				peek: (length = 1, offset = startOffset) => context.peek(length, offset),
				slice: (start, end) => context.slice(start, end),
			};
			const match = parser.match(scope);
			if (!match || match.start !== startOffset) {
				continue;
			}
			const processed = parser.process(scope, match);
			if (processed) {
				return Array.isArray(processed) ? processed : [processed];
			}
		}

		return [context.factory.createTextNode(source)];
	}
	}

export {
	BlockParser,
	ContainerParser,
	InlineParser,
	ParserContext,
	ParserEngine,
	RegionParser,
	TagParser,
};
