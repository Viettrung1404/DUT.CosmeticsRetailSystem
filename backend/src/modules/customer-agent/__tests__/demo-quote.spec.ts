import { flow, output, tool, query, term } from "./bedrock-lab";
test("demo compact quotation identifiers restore exactly without sending long hashes", async () => {
  const f = flow((body, n) => {
    if (n === 1) return output([tool("search_policy", { query })]);
    const { evidence } = JSON.parse(body.messages[0].content[0].text);
    expect(evidence[0].sourceId).toBe("s1");
    expect(evidence[0].sectionId).toBe("p1");
    expect(evidence[0].version).toBe("v1");
    return output(
      [{ text: JSON.stringify(evidence.map((p: any) => p.sourceId)) }],
      "end_turn",
    );
  });
  f.settings.compactQuotes = true;
  const result = await f.send(query);
  expect(result).toMatchObject({ kind: "policy", abstain: false, text: term });
  expect((result.citations as any[])[0].sourceId).toMatch(
    /^page-[a-f0-9]{64}$/,
  );
});
test.each([["outside"], ["s1", "s1"], [], [{ sourceId: "s1" }]])(
  "demo compact quotes reject wrong selection %j",
  async (...selection) => {
    const f = flow((_, n) =>
      n === 1
        ? output([tool("search_policy", { query })])
        : output([{ text: JSON.stringify(selection) }], "end_turn"),
    );
    f.settings.compactQuotes = true;
    expect(await f.send(query)).toMatchObject({
      kind: "policy",
      abstain: true,
      citations: [],
    });
  },
);
