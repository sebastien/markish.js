import {
	createMarkdownBlockParsers,
	HtmlXmlTagParser,
} from "../parser/blocks.js";
import { createMarkdownInlineParsers } from "../parser/inlines.js";
import { normalizeProfile } from "../profile.js";

function getMarkdownProfile(overrides = undefined) {
	return normalizeProfile({
		name: "markdown",
		regions: [],
		containers: [new HtmlXmlTagParser()],
		blocks: createMarkdownBlockParsers(),
		inlines: createMarkdownInlineParsers(),
		...overrides,
	});
}

export { getMarkdownProfile };
