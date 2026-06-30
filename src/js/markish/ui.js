import { getMarkdownProfile } from "./frontend/markdown.js";
import { ParserEngine } from "./parser/index.js";
import { normalizeProfile } from "./profile.js";

const voidElements = new Set([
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
	"source",
	"track",
	"wbr",
]);

function getOmitList(type) {
	if (type === "heading") return ["level", "style"];
	if (type === "bulletList" || type === "orderedList")
		return ["ordered", "tight"];
	if (type === "listItem") return ["marker", "tight"];
	return [];
}

function setDOMAttributes(el, attributes = {}, omit = []) {
	Object.entries(attributes || {}).forEach(([name, value]) => {
		if (omit.includes(name) || value === false || value == null) return;
		if (value === true) {
			el.setAttribute(name, "");
		} else {
			el.setAttribute(name, String(value));
		}
	});
}

function buildDOMNode(block) {
	if (!block) return null;

	if (Array.isArray(block)) {
		const frag = document.createDocumentFragment();
		block.forEach((b) => {
			const child = buildDOMNode(b);
			if (child) frag.appendChild(child);
		});
		return frag;
	}

	if (block.type === "#text") {
		return document.createTextNode(block.value || "");
	}

	if (block.type === "#comment") {
		return document.createComment(block.value || "");
	}

	if (block.type === "document" || block.type === "region") {
		const frag = document.createDocumentFragment();
		(block.children || []).forEach((child) => {
			const c = buildDOMNode(child);
			if (c) frag.appendChild(c);
		});
		return frag;
	}

	let el;
	let childTarget = null;

	if (block.type === "heading") {
		const level = Math.min(
			6,
			Math.max(1, Number(block.attributes?.level) || 1),
		);
		el = document.createElement(`h${level}`);
	} else if (block.type === "thematicBreak") {
		el = document.createElement("hr");
	} else if (block.type === "hardBreak") {
		el = document.createElement("br");
	} else if (block.type === "bulletList") {
		el = document.createElement("ul");
	} else if (block.type === "orderedList") {
		el = document.createElement("ol");
	} else if (block.type === "listItem") {
		el = document.createElement("li");
	} else if (block.type === "image") {
		el = document.createElement("img");
	} else if (block.type === "paragraph") {
		el = document.createElement("p");
	} else if (block.type === "blockquote") {
		el = document.createElement("blockquote");
	} else if (block.type === "code") {
		el = document.createElement("pre");
		childTarget = document.createElement("code");
		const lang = block.attributes?.language || block.attributes?.info;
		if (lang) {
			childTarget.className = `language-${lang}`;
		}
		el.appendChild(childTarget);
	} else if (voidElements.has(block.type)) {
		el = document.createElement(block.type);
	} else {
		el = document.createElement(block.type);
	}

	const omit = getOmitList(block.type);
	setDOMAttributes(el, block.attributes, omit);

	// For void elements, no children
	const target = childTarget || el;
	if (!voidElements.has(block.type) && block.type !== "image") {
		(block.children || []).forEach((child) => {
			const childNode = buildDOMNode(child);
			if (childNode) {
				if (childNode.nodeType === 11) {
					// DOCUMENT_FRAGMENT_NODE
					target.appendChild(childNode);
				} else {
					target.appendChild(childNode);
				}
			}
		});
	}

	// Special case for lists and items if needed, but general children should work
	return el;
}

function defaultBlockKey(block, src) {
	if (
		!block ||
		typeof block.start !== "number" ||
		typeof block.end !== "number"
	) {
		// fallback for blocks without positions
		const type = block?.type || "block";
		return `${type}:0:0`;
	}
	const s = src.slice(block.start, block.end).replace(/\s+$/, "");
	let h = 0;
	for (let i = 0; i < s.length; i++) {
		h = (h * 31 + s.charCodeAt(i)) | 0;
	}
	return `${block.type}:${(h >>> 0).toString(36)}:${s.length}`;
}

function computeReplaceRange(oldS, newS) {
	let s = 0;
	const m = Math.min(oldS.length, newS.length);
	while (s < m && oldS[s] === newS[s]) s++;
	let eo = oldS.length,
		en = newS.length;
	while (eo > s && en > s && oldS[eo - 1] === newS[en - 1]) {
		eo--;
		en--;
	}
	return { start: s, end: eo, value: newS.slice(s, en) };
}

// ===================== Renderer Strategies =====================

/**
 * Base strategy contract.
 * Implementations are responsible for creating/updating nodes and
 * performing mutations on their render target.
 */
class RendererStrategy {
	createBlockNode(block) {
		throw new Error("RendererStrategy.createBlockNode must be implemented");
	}
	updateBlockNode(node, block) {}
	insertNode(node, before = null) {}
	removeNode(node) {}
	replaceNode(oldNode, newNode) {}
	moveNode(node, before = null) {}
	// Optional hook
	getBlockKey(block, source) {
		return null;
	}
}

/**
 * Strategy for real DOM using the existing buildDOMNode helpers.
 */
class HTMLRendererStrategy extends RendererStrategy {
	constructor(zone) {
		super();
		if (!zone) {
			throw new Error(
				"HTMLRendererStrategy requires a container (DOM element)",
			);
		}
		this.zone = zone;
	}

	createBlockNode(block) {
		return buildDOMNode(block);
	}

	updateBlockNode(node, block) {
		if (!node) return;

		while (node.firstChild) {
			node.removeChild(node.firstChild);
		}

		const omit = getOmitList(block.type);
		setDOMAttributes(node, block.attributes, omit);

		let target = node;
		if (block.type === "code") {
			const code = document.createElement("code");
			const lang = block.attributes?.language || block.attributes?.info;
			if (lang) code.className = `language-${lang}`;
			node.appendChild(code);
			target = code;
		}

		(block.children || []).forEach((child) => {
			const childNode = buildDOMNode(child);
			if (childNode) {
				if (childNode.nodeType === 11) {
					target.appendChild(childNode);
				} else {
					target.appendChild(childNode);
				}
			}
		});
	}

	insertNode(node, before = null) {
		this.zone.insertBefore(node, before);
	}

	removeNode(node) {
		if (node && node.parentNode === this.zone) {
			this.zone.removeChild(node);
		}
	}

	replaceNode(oldNode, newNode) {
		if (oldNode && oldNode.parentNode === this.zone) {
			this.zone.replaceChild(newNode, oldNode);
		} else if (newNode) {
			this.zone.appendChild(newNode);
		}
	}

	moveNode(node, before = null) {
		this.zone.insertBefore(node, before);
	}
}

// ===================== IncrementalRenderer =====================

/**
 * IncrementalRenderer is the core engine responsible for:
 * - Driving the incremental parser (first full render + subsequent updates)
 * - Maintaining keyed block items
 * - Performing minimal reconciliation
 *
 * It delegates all target-specific work (node creation, mutation) to a RendererStrategy.
 */
class IncrementalRenderer {
	constructor(strategy, options = {}) {
		if (!strategy) {
			throw new Error("IncrementalRenderer requires a RendererStrategy");
		}
		this.strategy = strategy;
		this.profile = normalizeProfile(options.profile || getMarkdownProfile());
		this.engine = null;
		this.ctx = null;
		this.currentSource = "";
		this.items = []; // [{ key: string, node, block }]
		this.keyAttribute = options.keyAttribute || "data-key";
		this.lastRender = { touched: 0, total: 0 };
	}

	// --- Public API ---
	setSource(text) {
		if (typeof text !== "string") text = "";
		if (text === this.currentSource) return;

		this._updateIncrementalParser(text);
		const blocks = this._getBlocks();
		const result = this._reconcile(blocks, this.currentSource) || {
			touched: 0,
		};
		this.lastRender = {
			touched: result.touched || 0,
			total: this.items.length,
		};
	}

	setMarkdown(text) {
		this.setSource(text);
	}

	// --- Internal parser management ---
	_updateIncrementalParser(text) {
		if (!this.ctx) {
			this.engine = new ParserEngine(this.profile);
			this.ctx = this.engine.createContext(text, this.profile);
			let guard = 0;
			while (this.engine.step(this.ctx) && guard++ < 10000) {}
		} else {
			const range = computeReplaceRange(this.currentSource, text);
			this.ctx.replace(range.start, range.end, range.value);
			let guard = 0;
			while (this.engine.step(this.ctx) && guard++ < 10000) {}
			if (typeof this.ctx.refreshDocumentChildren === "function") {
				this.ctx.refreshDocumentChildren();
			}
		}
		this.currentSource = this.ctx ? this.ctx.source : text;
	}

	_getBlocks() {
		if (!this.ctx?.document) return [];
		return this.ctx.document.children || [];
	}

	// --- Keying (delegates to strategy if it provides getBlockKey) ---
	getBlockKey(block, source) {
		if (this.strategy && typeof this.strategy.getBlockKey === "function") {
			const custom = this.strategy.getBlockKey(block, source);
			if (custom != null) return custom;
		}
		return defaultBlockKey(block, source);
	}

	// --- Reconciliation ---
	_reconcile(blocks, source) {
		const keys = blocks.map((b) => this.getBlockKey(b, source));
		const total = keys.length;

		const current = this.items;
		const currLen = current.length;
		let touched = 0;

		// Fast exact match
		if (currLen === total) {
			let same = true;
			for (let i = 0; i < total; i++) {
				if (current[i].key !== keys[i]) {
					same = false;
					break;
				}
			}
			if (same) return { touched: 0 };
		}

		// Same number of blocks: update in place
		if (currLen === total) {
			for (let i = 0; i < total; i++) {
				if (current[i].key !== keys[i]) {
					const node = current[i].node;
					const newBlock = blocks[i];
					this.strategy.updateBlockNode(node, newBlock);
					current[i].key = keys[i];
					current[i].block = newBlock;
					if (node?.setAttribute && this.keyAttribute) {
						node.setAttribute(this.keyAttribute, keys[i]);
					}
					touched++;
				}
			}
			return { touched };
		}

		// General path
		const keyToItem = new Map();
		current.forEach((item) => {
			if (!keyToItem.has(item.key)) keyToItem.set(item.key, item);
		});

		const desiredItems = [];

		for (let i = 0; i < total; i++) {
			const k = keys[i];
			const block = blocks[i];
			let item = keyToItem.get(k);

			if (item) {
				keyToItem.delete(k);
				item.block = block;
			} else {
				const node = this.strategy.createBlockNode(block);
				if (this.keyAttribute && node?.setAttribute) {
					node.setAttribute(this.keyAttribute, k);
				}
				item = { key: k, node, block };
				touched++;
			}
			desiredItems.push(item);
		}

		// Remove leftovers via strategy
		for (const leftover of keyToItem.values()) {
			this.strategy.removeNode(leftover.node);
		}

		// Re-establish order by appending desired nodes at the end (in order).
		// insertNode(..., null) moves an existing node to the end.
		for (const item of desiredItems) {
			this.strategy.insertNode(item.node, null);
		}

		this.items = desiredItems;
		return { touched };
	}
}

// ===================== Factory =====================

/**
 * Create an incremental renderer that targets a real DOM container.
 */
function createHTMLRenderer(container, options = {}) {
	const strategy = new HTMLRendererStrategy(container);
	return new IncrementalRenderer(strategy, options);
}

/**
 * Convenience class for the common HTML case.
 * Equivalent to createHTMLRenderer(container, options).
 */
class MarkishHTMLRenderer extends IncrementalRenderer {
	constructor(container, options = {}) {
		const strategy = new HTMLRendererStrategy(container);
		super(strategy, options);
	}
}

export {
	buildDOMNode,
	computeReplaceRange,
	createHTMLRenderer,
	defaultBlockKey,
	HTMLRendererStrategy,
	IncrementalRenderer,
	MarkishHTMLRenderer,
	RendererStrategy,
};
