/**
 * Tab labels for a skill's install options.
 *
 * A label comes from the first word of a README install line, so two lines for the same
 * tool got the same one: a Claude Code plugin's README gives `/plugin marketplace add …`
 * and then `/plugin install …`, and the page showed two tabs that both read "Claude Code"
 * (seen on /skill/Bodila51/gtavi-claudecode/, 2026-12-05). Repeated labels are numbered in
 * the README's order, "Claude Code 1/2" and "Claude Code 2/2"; a label used once is left
 * as it is.
 */
export function distinctLabels(options) {
  const total = new Map();
  for (const o of options) total.set(o.label, (total.get(o.label) ?? 0) + 1);
  const seen = new Map();
  return options.map((o) => {
    const count = total.get(o.label);
    if (count === 1) return o;
    const n = (seen.get(o.label) ?? 0) + 1;
    seen.set(o.label, n);
    return { ...o, label: `${o.label} ${n}/${count}` };
  });
}
