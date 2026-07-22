import { DocumentFactory } from "./model.js";

function normalizeParserList(value) {
	return Array.isArray(value) ? value.filter(Boolean) : [];
}

let markdownCreator = null;

function registerMarkdownCreator(fn) {
	markdownCreator = fn;
}

function createMarkdownBase(overrides = undefined) {
	if (typeof markdownCreator === "function") {
		return markdownCreator(overrides);
	}
	// Fallback: named markdown profile without parsers (minimal)
	return { name: "markdown", ...(overrides || {}) };
}

function normalizeProfile(profile = undefined) {
	const normalized = profile || {};
	const factory = normalized.factory || new DocumentFactory();
	const options = {
		incremental: true,
		allowOpenRegions: true,
		parseContainerContent: true,
		...normalized.options,
	};

	return {
		name: normalized.name || "default",
		root: normalized.root || "document",
		format: normalized.format,
		factory,
		regions: normalizeParserList(normalized.regions),
		containers: normalizeParserList(normalized.containers || normalized.tags),
		blocks: normalizeParserList(normalized.blocks),
		inlines: normalizeParserList(normalized.inlines),
		options,
	};
}

function resolveProfile(nameOrConfig, overrides) {
	if (nameOrConfig == null) {
		const base = createMarkdownBase(overrides);
		return normalizeProfile(base);
	}

	if (typeof nameOrConfig === "string") {
		const key = nameOrConfig.toLowerCase();
		if (key === "md" || key === "markdown") {
			const base = createMarkdownBase(overrides);
			return normalizeProfile(base);
		}
		const cfg = { name: nameOrConfig, ...(overrides || {}) };
		return normalizeProfile(cfg);
	}

	if (typeof nameOrConfig === "object") {
		const name = (nameOrConfig.name || "").toLowerCase();
		let base;
		if (name === "md" || name === "markdown") {
			base = createMarkdownBase(nameOrConfig);
		} else {
			base = { ...nameOrConfig };
		}
		if (overrides) {
			base = { ...base, ...overrides };
		}
		return normalizeProfile(base);
	}

	return normalizeProfile(nameOrConfig);
}

function createProfile(nameOrConfig, overrides) {
	return resolveProfile(nameOrConfig, overrides);
}

function isProfile(value) {
	return Boolean(
		value &&
		typeof value === "object" &&
		Array.isArray(value.regions) &&
		Array.isArray(value.containers) &&
		Array.isArray(value.blocks) &&
		Array.isArray(value.inlines),
	);
}

const profile = createProfile;

export {
	createProfile,
	isProfile,
	normalizeProfile,
	profile,
	registerMarkdownCreator,
};
