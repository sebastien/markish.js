import { getMarkdownProfile } from "./frontend/markdown.js";
import { comment, document, node, region, text, DocumentFactory } from "./model.js";
import { ParserEngine } from "./parser.js";
import {
	BlockParser,
	ContainerParser,
	InlineParser,
	ParserContext,
	RegionParser,
	TagParser,
} from "./parser.js";
import { normalizeProfile } from "./profile.js";

function parse(text, profile = undefined, options = undefined) {
	const normalizedProfile = normalizeProfile(profile || getMarkdownProfile());
	const engine = new ParserEngine(normalizedProfile);
	return engine.parse(text, normalizedProfile, options);
}

function format(document, profile = undefined) {
	const normalizedProfile = normalizeProfile(profile || getMarkdownProfile());
	if (typeof normalizedProfile.format === "function") {
		return normalizedProfile.format(document, normalizedProfile);
	}
	return document;
}

export {
	BlockParser,
	comment,
	ContainerParser,
	document,
	DocumentFactory,
	format,
	InlineParser,
	node,
	parse,
	ParserContext,
	ParserEngine,
	RegionParser,
	region,
	TagParser,
	text,
	normalizeProfile,
	getMarkdownProfile,
};
