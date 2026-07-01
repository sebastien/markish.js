import {
	getCodeLanguage,
	getOmitList,
	getTagName,
	isBlockCode,
	isInlineCode,
	isRawContent,
	isVoid,
} from "./dom.js";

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
	return children.map((c) => toHTMLNode(c, raw)).join("");
}

function toHTMLNode(node, rawParent = false) {
	if (!node) return "";

	if (Array.isArray(node)) {
		return node.map((n) => toHTMLNode(n, rawParent)).join("");
	}

	if (node.type === "#text") {
		const v = node.value || "";
		return rawParent ? v : escapeText(v);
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

	if (isVoid(tag)) {
		return `<${tag}${attrs}>`;
	}

	const raw = isRawContent(tag);
	const inner = renderChildren(node.children, raw);

	if (isBlockCode(node)) {
		const lang = getCodeLanguage(node);
		const codeAttrs = lang ? ` class="language-${escapeAttr(lang)}"` : "";
		// Get raw text content from children (do not double-escape)
		let rawText = "";
		if (Array.isArray(node.children)) {
			for (const c of node.children) {
				if (c && c.type === "#text") rawText += c.value || "";
			}
		}
		if (!rawText && node.children?.[0]?.value) rawText = node.children[0].value;
		return `<pre><code${codeAttrs}>${escapeText(rawText)}</code></pre>`;
	}

	if (isInlineCode(node)) {
		const innerText = node.children?.[0]?.value || "";
		return `<${tag}${attrs}>${escapeText(innerText)}</${tag}>`;
	}

	// Normal element or container
	return `<${tag}${attrs}>${inner}</${tag}>`;
}

function toHTML(input) {
	if (!input) return "";
	return toHTMLNode(input, false);
}

export { toHTML };
