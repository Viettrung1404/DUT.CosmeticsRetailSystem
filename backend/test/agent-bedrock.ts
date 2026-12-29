import { harness, output, tool } from '@modules/customer-agent/__tests__/bedrock-lab';
import { interpret } from '@modules/customer-agent/routing';
import { randomUUID } from 'node:crypto';

// Enabled by test setup or the Playwright child's IPC only.
export function labConverse() {
  const switches = { enabled: false, invalid: false, fail: false, marker: randomUUID() };
  function create() {
    return harness((body) => {
      if (switches.fail) throw Error(switches.marker);
      if (switches.invalid) return output([tool('unlisted', {})]);
      const state = JSON.parse(body.messages[0].content[0].text);
      if (!body.toolConfig) return output([{ text: JSON.stringify(state.evidence) }], 'end_turn');
      const { tool: name, ...args } = interpret(state.question, {
        refs: state.refs ?? [],
        city: state.city,
        waitingRef: state.waitingRef,
        policy: true,
      });
      return output([tool(name, args)]);
    });
  }
  let h = create();
  return Object.assign(switches, {
    factory: () => (switches.enabled ? { port: h.port, explain: true } : undefined),
    counts: () =>
      ['send', 'handler', 'transfer'].map(
        (s) => h.events.filter((x) => x.endsWith('-' + s)).length,
      ),
    reset() {
      switches.enabled = switches.invalid = switches.fail = false;
      h = create();
    },
  });
}
