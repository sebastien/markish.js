import {
	createHtmlXmlTagParser,
	createMarkdownBlockParsers,
	createMarkdownInlineParsers,
	createMarkdownRegionParsers,
} from "../parser/index.js";
import { normalizeProfile } from "../profile.js";

function getMarkdownProfile(overrides = undefined) {
	return normalizeProfile({
		name: "markdown",
		regions: createMarkdownRegionParsers(),
		containers: [
			createHtmlXmlTagParser(),
		],
		blocks: createMarkdownBlockParsers(),
		inlines: createMarkdownInlineParsers(),
		...overrides,
	});
}

export { getMarkdownProfile };
