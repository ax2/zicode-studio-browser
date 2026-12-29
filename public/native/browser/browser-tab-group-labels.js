// Number distinct groups before filtering. A closed tab may retain an earlier
// name for the same group ID, so look up each label by both name and ID.
export function createTabGroupLabel(tabs) {
  const byName = new Map();
  for (const { group } of tabs) {
    if (!group?.id) continue;
    if (!byName.has(group.name)) byName.set(group.name, new Map());
    byName.get(group.name).set(group.id, null);
  }
  const occupied = new Set(byName.keys());
  for (const [name, groups] of byName) {
    if (groups.size === 1) continue;
    let position = 0;
    for (const id of groups.keys()) {
      const number = `(${++position}/${groups.size})`;
      // Native selects clip the trailing edge. Reserve literal names in both orders.
      let space = " ";
      while (occupied.has(name + space + number) || occupied.has(number + space + name)) {
        space = ` ·${space}`;
      }
      const text = name + space + number;
      const option = number + space + name;
      groups.set(id, { text, option });
      occupied.add(text);
      occupied.add(option);
    }
  }
  return (group, format) => {
    const label = byName.get(group?.name)?.get(group?.id);
    return (format === "option" ? label?.option : label?.text) ?? group?.name;
  };
}

// Keep the ordinal visible when the name is clipped in the strip or lookup.
export function tabGroupBadge(className, group, label) {
  const badge = document.createElement("bdi");
  badge.className = className;
  badge.setAttribute("translate", "no");
  badge.title = label;
  if (label === group.name) badge.textContent = label;
  else {
    badge.classList.add("browser-tab-group-numbered");
    const name = document.createElement("bdi");
    name.textContent = group.name;
    const number = document.createElement("span");
    number.textContent = label.slice(group.name.length);
    badge.append(name, number);
  }
  return badge;
}
