import {
	createMarkdownBlockParsers,
	HtmlXmlTagParser,
} from "../parser/blocks.js";
import { createMarkdownInlineParsers } from "../parser/inlines.js";
import { normalizeProfile, registerMarkdownCreator } from "../profile.js";

function createMarkdownProfile(overrides = undefined) {
	return normalizeProfile({
		name: "markdown",
		regions: [],
		containers: [new HtmlXmlTagParser()],
		blocks: createMarkdownBlockParsers(),
		inlines: createMarkdownInlineParsers(),
		...overrides,
	});
}

registerMarkdownCreator(createMarkdownProfile);

export { createMarkdownProfile as getMarkdownProfile };
