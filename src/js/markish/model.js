function normalizeAttributes(attributes) {
	return attributes || {};
}

function createTextNode(value, attributes = undefined) {
	return { type: "#text", value, attributes: normalizeAttributes(attributes) };
}

function createCommentNode(value, attributes = undefined) {
	return { type: "#comment", value, attributes: normalizeAttributes(attributes) };
}

function createNode(name, attributes = undefined, ...children) {
	return { type: name, attributes: normalizeAttributes(attributes), children };
}

function createRegion(kind, attributes = undefined, children = []) {
	return {
		type: "region",
		kind,
		attributes: normalizeAttributes(attributes),
		children,
	};
}

function createDocument(attributes = undefined, children = [], regions = []) {
	return {
		type: "document",
		attributes: normalizeAttributes(attributes),
		children,
		regions,
	};
}

class DocumentFactory {
	createDocument(attributes = undefined, children = [], regions = []) {
		return createDocument(attributes, children, regions);
	}

	createNode(name, attributes = undefined, ...children) {
		return createNode(name, attributes, ...children);
	}

	createTextNode(value, attributes = undefined) {
		return createTextNode(value, attributes);
	}

	createCommentNode(value, attributes = undefined) {
		return createCommentNode(value, attributes);
	}

	createRegion(kind, attributes = undefined, children = []) {
		return createRegion(kind, attributes, children);
	}

	flattenRegionChildren(regions) {
		const children = [];
		for (const current of regions) {
			if (Array.isArray(current.children) && current.children.length) {
				children.push(...current.children);
			}
		}
		return children;
	}

	flattenRegions(regions) {
		return this.flattenRegionChildren(regions);
	}

	cloneNode(value) {
		return structuredClone(value);
	}
}

function isTextNode(value) {
	return value?.type === "#text";
}

function isCommentNode(value) {
	return value?.type === "#comment";
}

function isDocumentNode(value) {
	return value?.type === "document";
}

function isRegionNode(value) {
	return value?.type === "region";
}

function isElementNode(value) {
	return Boolean(value && typeof value === "object" && typeof value.type === "string" && !value.type.startsWith("#"));
}

export {
	createCommentNode,
	createDocument,
	createNode,
	createRegion,
	createTextNode,
	DocumentFactory,
	isCommentNode,
	isDocumentNode,
	isElementNode,
	isRegionNode,
	isTextNode,
	normalizeAttributes,
};
