function normalizeAttributes(attributes) {
	return attributes || {};
}

function text(value, attributes = undefined) {
	return { type: "#text", value, attributes: normalizeAttributes(attributes) };
}

function comment(value, attributes = undefined) {
	return { type: "#comment", value, attributes: normalizeAttributes(attributes) };
}

function node(name, attributes = undefined, ...children) {
	return { type: name, attributes: normalizeAttributes(attributes), children };
}

function region(kind, attributes = undefined, children = []) {
	return {
		type: "region",
		kind,
		attributes: normalizeAttributes(attributes),
		children,
	};
}

function document(attributes = undefined, children = [], regions = []) {
	return {
		type: "document",
		attributes: normalizeAttributes(attributes),
		children,
		regions,
	};
}

class DocumentFactory {
	createDocument(attributes = undefined, children = [], regions = []) {
		return document(attributes, children, regions);
	}

	createNode(name, attributes = undefined, ...children) {
		return node(name, attributes, ...children);
	}

	createTextNode(value, attributes = undefined) {
		return text(value, attributes);
	}

	createCommentNode(value, attributes = undefined) {
		return comment(value, attributes);
	}

	createRegion(kind, attributes = undefined, children = []) {
		return region(kind, attributes, children);
	}

	cloneNode(value) {
		return structuredClone(value);
	}

	flattenRegions(regions) {
		const children = [];
		for (const current of regions) {
			if (Array.isArray(current.children) && current.children.length) {
				children.push(...current.children);
			}
		}
		return children;
	}
}

export { comment, document, node, region, text, DocumentFactory };
