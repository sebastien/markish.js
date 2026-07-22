import assert from "node:assert/strict";
import test from "node:test";

import {
	createMarkdownProfile,
	createProfile,
	ParserEngine,
} from "../src/js/markish/index.js";

function settle(engine, context) {
	let guard = 0;
	while (engine.step(context) && guard++ < 1000) {}
	assert.ok(guard < 1000, "parser should reach a stable state");
}

function trackScans(engine) {
	const scans = [];
	const scanRegions = engine.scanRegions.bind(engine);
	engine.scanRegions = (context, owner, ...args) => {
		scans.push(owner || null);
		return scanRegions(context, owner, ...args);
	};
	return scans;
}

test("creates the Markdown profile with fenced regions", () => {
	const markdown = createMarkdownProfile();
	const normalized = createProfile("markdown");

	assert.equal(markdown.name, "markdown");
	assert.ok(markdown.regions.length > 0);
	assert.equal(normalized.regions.length, markdown.regions.length);
});

test("preserves unchanged region identities after an edit before them", () => {
	const engine = new ParserEngine(createMarkdownProfile());
	const context = engine.createContext("before\n\n```js\ncode\n```\n\nafter");
	settle(engine, context);

	const original = context.regions.map((region) => ({
		id: region.id,
		kind: region.kind,
		start: region.start,
	}));
	assert.equal(original[1].kind, "literal");

	context.replace(0, 0, "prefix\n\n");
	settle(engine, context);

	assert.equal(context.regions[1].id, original[1].id);
	assert.equal(context.regions[2].id, original[2].id);
	assert.equal(context.regions[1].start > original[1].start, true);
});

test("reparses edited region content with updated offsets", () => {
	const source = "```js\nold\n```\n\nafter";
	const engine = new ParserEngine(createMarkdownProfile());
	const context = engine.createContext(source);
	settle(engine, context);

	const editStart = source.indexOf("old");
	context.replace(editStart, editStart + 3, "new value");
	settle(engine, context);

	const fresh = new ParserEngine(createMarkdownProfile()).parse(
		"```js\nnew value\n```\n\nafter",
	);
	assert.deepEqual(context.document.children, fresh.children);
});

test("resynchronizes regions when an edit invalidates a closing fence", () => {
	const source = "hello\n\n```js\ncode\n```\n\n- one\n- two";
	const edited = source.slice(0, 17) + "X" + source.slice(18);
	const engine = new ParserEngine(createMarkdownProfile());
	const context = engine.createContext(source);
	settle(engine, context);

	context.replace(17, 18, "X");
	settle(engine, context);

	const fresh = new ParserEngine(createMarkdownProfile()).parse(edited);
	assert.deepEqual(context.document.children, fresh.children);
	assert.deepEqual(
		context.document.regions.map(({ id, kind, start, end, contentStart, contentEnd, closed }) =>
			({ id, kind, start, end, contentStart, contentEnd, closed })),
		fresh.regions.map(({ id, kind, start, end, contentStart, contentEnd, closed }) =>
			({ id, kind, start, end, contentStart, contentEnd, closed })),
	);
});

test("rescans only the enclosing region for nested delimiter edits", () => {
	const source = "<div>\n<span>\nold\n</span>\n</div>\n\nafter";
	const engine = new ParserEngine(createMarkdownProfile());
	const context = engine.createContext(source);
	settle(engine, context);

	const scans = trackScans(engine);
	const editStart = source.indexOf("</span>");
	context.replace(editStart, editStart + 1, "X");
	settle(engine, context);

	assert.equal(scans.some((owner) => owner === null), false);
	assert.ok(scans.some((owner) => owner?.kind === "container"));

	const fresh = new ParserEngine(createMarkdownProfile()).parse(
		"<div>\n<span>\nold\nX/span>\n</div>\n\nafter",
	);
	assert.deepEqual(context.document.children, fresh.children);
});

test("rescans the root when a top-level region boundary changes", () => {
	const source = "before\n\n```js\nold\n```\n\nafter";
	const engine = new ParserEngine(createMarkdownProfile());
	const context = engine.createContext(source);
	settle(engine, context);

	const scans = trackScans(engine);
	const editStart = source.indexOf("\n```");
	context.replace(editStart, editStart + 1, "X");
	settle(engine, context);

	assert.ok(scans.includes(null));
});
