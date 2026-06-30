import { getMarkdownProfile } from "./frontend/markdown.js";
import { ParserEngine } from "./parser/index.js";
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

export { format, getMarkdownProfile, normalizeProfile, parse };

export const profiles = {
	markdown: getMarkdownProfile,
	normalize: normalizeProfile,
};

export * as model from "./model.js";

export {
	BlockParser,
	ContainerParser,
	InlineParser,
	ParserContext,
	ParserEngine,
	RegionParser,
	TagParser,
} from "./parser/engine.js";

export * as parsers from "./parser/index.js";

export {
	buildDOMNode,
	computeReplaceRange,
	createHTMLRenderer,
	defaultBlockKey,
	HTMLRendererStrategy,
	IncrementalRenderer,
	MarkishHTMLRenderer,
	RendererStrategy,
} from "./ui.js";
