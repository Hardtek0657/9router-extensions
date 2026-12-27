// Only '*' is special. Literal chunks avoid regex backtracking on user input.
function matches(pattern, model) {
  const parts = pattern.toLowerCase().split('*');
  if (parts.length === 1) return model === parts[0];
  const first = parts.shift();
  const last = parts.pop();
  if (!model.startsWith(first) || !model.endsWith(last)) return false;
  let offset = first.length;
  for (const part of parts) {
    const start = model.indexOf(part, offset);
    if (start < 0) return false;
    offset = start + part.length;
  }
  return offset <= model.length - last.length;
}

export function allowsModel(rules, model) {
  if (rules == null) return true;
  if (!Array.isArray(rules) || !model) return false;
  const id = model.toLowerCase();
  return rules.some(rule => typeof rule === 'string' && matches(rule, id));
}
