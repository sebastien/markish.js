import assert from "node:assert/strict";
import test from "node:test";

import { setDOMAttributes } from "../src/js/markish/render.js";
import { IncrementalRenderer } from "../src/js/markish/ui.js";

function block(type, text, tag) {
	return {
		type,
		attributes: tag ? { tag } : {},
		start: 0,
		end: text.length,
		children: [],
	};
}

class TestNode {
	constructor(tag) {
		this.tag = tag;
		this.attributes = new Map();
	}

	setAttribute(name, value) {
		this.attributes.set(name, String(value));
	}
}

test("keeps the key on a replacement node", () => {
	const nodes = [];
	const strategy = {
		createBlockNode(value) {
			return new TestNode(value.attributes.tag);
		},
		canUpdateBlockNode(node, value) {
			return node.tag === value.attributes.tag;
		},
		updateBlockNode() {},
		insertNode(node) {
			nodes.push(node);
		},
		replaceNode(oldNode, newNode) {
			nodes[nodes.indexOf(oldNode)] = newNode;
		},
		removeNode() {},
	};
	const renderer = new IncrementalRenderer(strategy);

	const first = block("heading", "a", "h1");
	const second = block("heading", "b", "h2");
	renderer._reconcile([first], "a");
	renderer._reconcile([second], "b");

	assert.equal(nodes.length, 1);
	assert.equal(nodes[0].tag, "h2");
	assert.equal(nodes[0].attributes.get("data-key"), renderer.items[0].key);
});

test("removes attributes that are absent from the updated node", () => {
	const element = {
		attributes: [
			{ name: "class" },
			{ name: "id" },
		],
		values: new Map([
			["class", "old"],
			["id", "stale"],
		]),
		removeAttribute(name) {
			this.values.delete(name);
		},
		setAttribute(name, value) {
			this.values.set(name, String(value));
		},
	};

	setDOMAttributes(element, { class: "new" });

	assert.deepEqual([...element.values.entries()], [["class", "new"]]);
});
