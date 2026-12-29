import { BedrockTurn } from "../bedrock-turn";
import { decide, interpret } from "../routing";

test("full HCM public city name resumes the pending product without guessing", () => {
  expect(
    interpret("TP. Hồ Chí Minh", {
      refs: ["a", "b"],
      waitingRef: "a",
      policy: true,
    }),
  ).toEqual({ tool: "check_stock", ref: "a", city: "TP. Hồ Chí Minh" });
});
import { harness, scope, output, tool } from "./bedrock-lab";

test("live explicit stock fields are required and reference domain contains only the selected card", async () => {
  const h = harness((body) => {
    const t = body.toolConfig.tools.find(
      (t: any) => t.toolSpec.name === "check_stock",
    ).toolSpec.inputSchema.json;
    expect(t.required).toEqual(["ref", "ml", "city"]);
    expect(t.properties.ref.enum).toHaveLength(1);
    return output([
      tool("check_stock", {
        ref: t.properties.ref.enum[0],
        ml: 100,
        city: "TP. Hồ Chí Minh",
      }),
    ]);
  });
  const port = Object.assign(h.port, { publicSources: true });
  expect(
    await decide(
      new BedrockTurn(port, scope()),
      "Chai thứ nhất 100 ml còn ở TP. Hồ Chí Minh không?",
      { refs: ["a", "b"], policy: true },
    ),
  ).toEqual({
    tool: "check_stock",
    ref: "a",
    ml: 100,
    city: "TP. Hồ Chí Minh",
  });
});

test("live missing location and size are not offered as guessable tool fields", async () => {
  const h = harness((body) => {
    const spec = body.toolConfig.tools.find(
      (t: any) => t.toolSpec.name === "check_stock",
    ).toolSpec;
    expect(spec.inputSchema.json.properties).not.toHaveProperty("city");
    expect(spec.inputSchema.json.properties).not.toHaveProperty("ml");
    const state = JSON.parse(body.messages[0].content[0].text);
    return output([tool("check_stock", { ref: state.refs[0] })]);
  });
  const port = Object.assign(h.port, { publicSources: true });
  expect(
    await decide(new BedrockTurn(port, scope()), "Chai thứ nhất còn không?", {
      refs: ["a", "b"],
      policy: true,
    }),
  ).toEqual({ tool: "check_stock", ref: "a" });
});
test("demo unique-size stock offers only admissible actions, never asks for an unnecessary size", async () => {
  const h = harness((body) => {
    expect(
      body.toolConfig.tools.map((t: any) => t.toolSpec.name),
    ).not.toContain("clarify");
    const state = JSON.parse(body.messages[0].content[0].text);
    return output([
      tool("check_stock", { ref: state.refs[0], city: "Đà Nẵng" }),
    ]);
  });
  const r = await decide(
    new BedrockTurn(
      h.port,
      scope(),
      () => true,
      () => false,
    ),
    "Chai thứ nhất ở Đà Nẵng còn không?",
    { refs: ["a", "b"], policy: true },
  );
  expect(r).toEqual({ tool: "check_stock", ref: "a", city: "Đà Nẵng" });
});
