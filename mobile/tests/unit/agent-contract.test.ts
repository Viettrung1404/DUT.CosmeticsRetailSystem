import { expect, it } from "vitest";
import { samples } from "../../../frontend/tests/fixtures/agent-clients/samples";
import { accepted } from "../../../frontend/tests/fixtures/agent-clients/expected";
import { decode } from "@/agent/reader";
for (const [name, sample] of Object.entries(samples)) {
  it("UI-01/02/04/06 " + sample.path + " " + name, () => {
    const read = () =>
      decode(
        sample.path,
        sample.body,
        sample.status,
        sample.data,
        "pick" in sample ? sample.pick : undefined,
        Date.parse("2031-01-01T00:00:00Z"),
      );
    if (accepted.includes(name)) expect(read()).toEqual(sample.data);
    else expect(read).toThrow();
  });
}
