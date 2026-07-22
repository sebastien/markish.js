const voidElements = new Set([
	"area", "base", "br", "col", "embed", "hr", "img", "input",
	"link", "meta", "source", "track", "wbr",
]);

const rawContentElements = new Set(["script", "style"]);

function getOmitList(type) {
	if (type === "heading") return ["level", "style"];
	if (type === "bulletList" || type === "orderedList") return ["ordered", "tight"];
	if (type === "listItem") return ["marker", "tight"];
	return [];
}

function getTagName(block) {
	if (!block) return "div";
	const t = block.type;
	if (t === "heading") {
		const level = Math.min(6, Math.max(1, Number(block.attributes?.level) || 1));
		return `h${level}`;
	}
	return {
		thematicBreak: "hr",
		hardBreak: "br",
		bulletList: "ul",
		orderedList: "ol",
		listItem: "li",
		image: "img",
		paragraph: "p",
		blockquote: "blockquote",
		link: "a",
		delete: "del",
		code: "code",
	}[t] || t;
}

function isBlockCode(block) {
	if (block?.type !== "code") return false;
	return block.parseInline === false || !!block.attributes?.fence || !!block.attributes?.block;
}

function isInlineCode(block) {
	return block?.type === "code" && !isBlockCode(block);
}

function getCodeLanguage(block) {
	return block?.attributes?.language || block?.attributes?.info || "";
}

function isVoid(tag) {
	return voidElements.has(tag);
}

function isRawContent(tag) {
	return rawContentElements.has(String(tag).toLowerCase());
}

function setDOMAttributes(el, attributes = {}, omit = []) {
	const names = new Set(Object.keys(attributes || {}));
	for (const attr of Array.from(el.attributes || [])) {
		if (!names.has(attr.name) || omit.includes(attr.name)) {
			el.removeAttribute(attr.name);
		}
	}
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

	const t = block.type;

	if (t === "heading") {
		const level = Math.min(6, Math.max(1, Number(block.attributes?.level) || 1));
		el = document.createElement(`h${level}`);
	} else if (t === "thematicBreak") {
		el = document.createElement("hr");
	} else if (t === "hardBreak") {
		el = document.createElement("br");
	} else if (t === "bulletList") {
		el = document.createElement("ul");
	} else if (t === "orderedList") {
		el = document.createElement("ol");
	} else if (t === "listItem") {
		el = document.createElement("li");
	} else if (t === "image") {
		el = document.createElement("img");
	} else if (t === "paragraph") {
		el = document.createElement("p");
	} else if (t === "blockquote") {
		el = document.createElement("blockquote");
	} else if (t === "code") {
		if (isBlockCode(block)) {
			el = document.createElement("pre");
			childTarget = document.createElement("code");
			const lang = getCodeLanguage(block);
			if (lang) {
				childTarget.className = `language-${lang}`;
			}
			el.appendChild(childTarget);
		} else {
			el = document.createElement("code");
		}
	} else if (t === "link") {
		el = document.createElement("a");
	} else if (t === "delete") {
		el = document.createElement("del");
	} else if (voidElements.has(t)) {
		el = document.createElement(t);
	} else {
		el = document.createElement(t);
	}

	const omit = getOmitList(t);
	setDOMAttributes(el, block.attributes, omit);

	const target = childTarget || el;
	if (!voidElements.has(t) && t !== "image") {
		(block.children || []).forEach((child) => {
			const childNode = buildDOMNode(child);
			if (childNode) {
				target.appendChild(childNode);
			}
		});
	}

	return el;
}

function toDOM(input) {
	if (!input) return null;
	return buildDOMNode(input);
}

function escapeText(s) {
	return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(s) {
	return String(s)
		.replace(/&/g, "&amp;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;")
		.replace(/</g, "&lt;");
}

function escapeComment(s) {
	return String(s).replace(/--/g, "- -");
}

function renderAttributes(attributes = {}, omit = []) {
	const parts = [];
	for (const [name, value] of Object.entries(attributes || {})) {
		if (omit.includes(name) || value === false || value == null) continue;
		if (value === true) {
			parts.push(` ${name}`);
			continue;
		}
		parts.push(` ${name}="${escapeAttr(value)}"`);
	}
	return parts.join("");
}

function renderChildren(children, raw = false) {
	if (!Array.isArray(children) || children.length === 0) return "";
	return children.map((child) => toHTMLNode(child, raw)).join("");
}

function toHTMLNode(node, rawParent = false) {
	if (!node) return "";
	if (Array.isArray(node)) {
		return node.map((child) => toHTMLNode(child, rawParent)).join("");
	}
	if (node.type === "#text") {
		const value = node.value || "";
		return rawParent ? value : escapeText(value);
	}
	if (node.type === "#comment") {
		return `<!--${escapeComment(node.value || "")}-->`;
	}
	if (node.type === "document" || node.type === "region") {
		return renderChildren(node.children, rawParent);
	}

	const tag = getTagName(node);
	const omit = getOmitList(node.type);
	const attrs = renderAttributes(node.attributes, omit);
	if (isVoid(tag)) return `<${tag}${attrs}>`;

	const raw = isRawContent(tag);
	const inner = renderChildren(node.children, raw);
	if (isBlockCode(node)) {
		const lang = getCodeLanguage(node);
		const codeAttrs = lang ? ` class="language-${escapeAttr(lang)}"` : "";
		let rawText = "";
		if (Array.isArray(node.children)) {
			for (const child of node.children) {
				if (child && child.type === "#text") rawText += child.value || "";
			}
		}
		if (!rawText && node.children?.[0]?.value) rawText = node.children[0].value;
		return `<pre><code${codeAttrs}>${escapeText(rawText)}</code></pre>`;
	}
	if (isInlineCode(node)) {
		const innerText = node.children?.[0]?.value || "";
		return `<${tag}${attrs}>${escapeText(innerText)}</${tag}>`;
	}
	return `<${tag}${attrs}>${inner}</${tag}>`;
}

function toHTML(input) {
	if (!input) return "";
	return toHTMLNode(input, false);
}

export {
	buildDOMNode,
	toDOM,
	getOmitList,
	setDOMAttributes,
	voidElements,
	rawContentElements,
	getTagName,
	isBlockCode,
	isInlineCode,
	getCodeLanguage,
	isVoid,
	isRawContent,
	toHTML,
};
