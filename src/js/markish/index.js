import { ParserEngine } from "./parser/index.js";
import { profile } from "./profile.js";
// Side-effect import ensures the markdown profile creator is registered
import "./frontend/markdown.js";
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
import { toHTML } from "./backend/html.js";
import { toDOM } from "./backend/dom.js";

function parse(text, p = undefined, options = undefined) {
	const normalizedProfile = profile(p);
	const engine = new ParserEngine(normalizedProfile);
	return engine.parse(text, normalizedProfile, options);
}

function format(document, p = undefined) {
	const normalizedProfile = profile(p);
	if (typeof normalizedProfile.format === "function") {
		return normalizedProfile.format(document, normalizedProfile);
	}
	return document;
}

const profiles = {
	markdown: profile("markdown"),
};

export { format, parse, profile, profiles, toDOM, toHTML };
export default { profile, parse, format, profiles, toDOM, toHTML };
// EOF
