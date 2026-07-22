import {
	createProfile,
	normalizeProfile,
	registerMarkdownCreator,
} from "./profile.js";
import * as model from "./model.js";
import * as parser from "./parser.js";
import * as blocks from "./parser/blocks.js";
import * as inlines from "./parser/inlines.js";
import { HtmlXmlTagParser } from "./parser/blocks.js";
import { ParserEngine } from "./parser.js";
import { toHTML, toDOM } from "./render.js";

function createMarkdownProfile(overrides = undefined) {
	return normalizeProfile({
		name: "markdown",
		regions: blocks.createMarkdownRegionParsers(),
		containers: [new HtmlXmlTagParser()],
		blocks: blocks.createMarkdownBlockParsers(),
		inlines: inlines.createMarkdownInlineParsers(),
		...overrides,
	});
}

registerMarkdownCreator(createMarkdownProfile);

const parsers = {
	blocks,
	block: blocks,
	context: parser,
	inline: inlines,
	inlines,
	parser,
	region: blocks,
};

export { model };
export {
	createCommentNode,
	createDocument,
	createNode,
	createRegion,
	createTextNode,
	DocumentFactory,
} from "./model.js";
export {
	BlockParser,
	ContainerParser,
	InlineParser,
	ParserContext,
	ParserEngine,
	RegionParser,
} from "./parser.js";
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

function parse(text, p = undefined, options = undefined) {
	const normalizedProfile = createProfile(p);
	const engine = new ParserEngine(normalizedProfile);
	return engine.parse(text, normalizedProfile, options);
}

function format(document, p = undefined) {
	const normalizedProfile = createProfile(p);
	if (typeof normalizedProfile.format === "function") {
		return normalizedProfile.format(document, normalizedProfile);
	}
	return document;
}

const profiles = {
	markdown: createProfile("markdown"),
};

export {
	createMarkdownProfile,
	createProfile,
	createProfile as profile,
	format,
	parse,
	parsers,
	profiles,
	toDOM,
	toHTML,
};
export default {
	createProfile,
	profile: createProfile,
	parse,
	format,
	profiles,
	toDOM,
	toHTML,
};
// EOF
