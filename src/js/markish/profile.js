import { DocumentFactory } from "./model.js";

function normalizeParserList(value) {
	return Array.isArray(value) ? value.filter(Boolean) : [];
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

export { normalizeProfile };
