import assert from "node:assert/strict";
import test from "node:test";

import { parse, toHTML } from "../src/js/markish/index.js";

const clientSummary = `Client summary based on provided data:
- Household: Cleese Family (household id 1395). Group type: Family. Can be contacted. Created 2022-02-28.
- Primary person/client: John Cleese (person id 166). DOB 1988-01-01, male, single, smoker, citizen. Lives as boarder at 123 Park Lane, Nelson. Employment: FullTime, occupation category Two, annual income 70,000, net salary value 1,500 (fortnight). Person client id 2544. Health: AboveAverage. Acknowledged no cover; insurance discussion not requested. Fact find id 125. Created 2020-11-18.
- Another person record: Matt Gilbert (person id 1) appears as adviser/contact; also listed as organisation contact. Email mgilbertnz@gmail.com.
- Adviser: Gilbert (adviser id 1). Email mgilbertnz@gmail.com. Active and public. Adviser calendar: Microsoft. PI provider AIA with cover 2,500,000 and long renewal dates listed. Adviser licence details present.
- Opportunities/goals: Opportunity id 124 goal: How to pay off your mortgage quickly; Select an appropriate Insurance Products or Provider.
- Lending applications: Two present. One (id 389) for Kiwibank, required lending 450,000, status Packaging, property address 123. Another (id 133) purchase price 500,000, loan term 30 years, deposit source Savings, has new lending/security.
- Assessments: Mortgage/finance review present. Deposit cash recorded 50,000. Kiwisaver marked eligible for deposit. Some assessments marked taken over and validated at Adviser level.
- Documents: Disclosure/workflow NewDisclosure exists; disclosure statement not sent; signature present timestamps/ids included. Some document fields show incomplete sections (ScopeOfAdvice).
- Organisation(s): Financial Dual Branded Platforms (id 11) and Financial Platforms Limited (id 4) present with branding and portal text.

Missing or unclear items needed to answer deeper questions:
- Which person is the primary client for advice (John Cleese appears to be client id 2544, but explicit primary-client designation is not provided).
- Household private notes or further client preferences beyond the snippets shown (there are notes labeled Notes carry over still but full content not included).
- Current insurance policies details (only InsurancePolicySchedule first payment date 2018-01-01 is present; no policy identifiers or cover amounts).
- Full lending application documents or supporting financials (only summary fields present).

Citations: []`;

function collect(node, type, nodes = []) {
	if (node?.type === type) {
		nodes.push(node);
	}
	node?.children?.forEach((child) => collect(child, type, nodes));
	return nodes;
}

test("parses every list item in the client summary payload", () => {
	const document = parse(clientSummary);
	const lists = collect(document, "bulletList");

	assert.deepEqual(lists.map((list) => list.children.length), [9, 4]);
	assert.equal(collect(document, "listItem").length, 13);
	assert.equal((toHTML(document).match(/<li/g) || []).length, 13);
});

test("keeps nested list items with their parent item", () => {
	const document = parse("- outer\n  - nested\n- next");
	const lists = collect(document, "bulletList");

	assert.deepEqual(lists.map((list) => list.children.length), [2, 1]);
});
