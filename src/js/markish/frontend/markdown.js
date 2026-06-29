import { normalizeProfile } from "../profile.js";

function getMarkdownProfile(overrides = undefined) {
	return normalizeProfile({
		name: "markdown",
		...overrides,
	});
}

export { getMarkdownProfile };
