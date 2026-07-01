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

const rawContentElements = new Set(["script", "style"]);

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

function getTagName(block) {
	if (!block) return "div";
	const t = block.type;
	if (t === "heading") {
		const level = Math.min(6, Math.max(1, Number(block.attributes?.level) || 1));
		return `h${level}`;
	}
	if (t === "thematicBreak") return "hr";
	if (t === "hardBreak") return "br";
	if (t === "bulletList") return "ul";
	if (t === "orderedList") return "ol";
	if (t === "listItem") return "li";
	if (t === "image") return "img";
	if (t === "paragraph") return "p";
	if (t === "blockquote") return "blockquote";
	if (t === "link") return "a";
	if (t === "delete") return "del";
	if (t === "code") return "code";
	return t;
}

function isBlockCode(block) {
	if (block?.type !== "code") return false;
	return block.parseInline === false || !!block.attributes?.fence || !!block.attributes?.block;
}

function isInlineCode(block) {
	if (block?.type !== "code") return false;
	return !isBlockCode(block);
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
};
