import React from "react";
import { Menu, Button, Text, Group, Kbd } from "@mantine/core";
import { IconKeyboard } from "@tabler/icons-react";

export function ShortcutsMenu() {
  return (
    <Menu shadow="md" width={360} position="bottom-start">
      {/* BUTTON */}
      <Menu.Target>
        <Button variant="subtle" leftSection={<IconKeyboard size={16} />}>
          Shortcuts
        </Button>
      </Menu.Target>

      {/* MENU CONTENT WITH SCROLL */}
      <Menu.Dropdown>
          <Menu.Label>History (all model edits)</Menu.Label>
          <ShortcutRow label="Undo" keys={["Ctrl", "Z"]} />
          <ShortcutRow label="Redo" keys={["Ctrl", "Shift", "Z"]} />
          <ShortcutRow label="Redo" keys={["Ctrl", "Y"]} />

          <Menu.Label>Transform / Measure / Crop </Menu.Label>
          <ShortcutRow label="Move (X/Y)" keys={["↑", "↓", "←", "→"]} />
          <ShortcutRow label="Move (Z)" keys={["Ctrl", "↑ / ↓"]} />
          <ShortcutRow label="Rotate (X/Y)" keys={["↑", "↓", "←", "→"]} />
          <ShortcutRow label="Rotate (Z)" keys={["Ctrl", "↑ / ↓"]} />
          <ShortcutRow label="Scale (X/Y)" keys={["↑", "↓", "←", "→"]} />
          <ShortcutRow label="Scale (Z)" keys={["Ctrl", "↑ / ↓"]} />
          <ShortcutRow label="Fine adjustments" keys={["Shift"]} />
      </Menu.Dropdown>
    </Menu>
  );
}

// ----------------------------------------------
// Reusable helper row
// ----------------------------------------------
function ShortcutRow({ label, keys }) {
  return (
    <Menu.Item>
      <Group justify="space-between" wrap="nowrap">
        <Text size="sm">{label}</Text>
        <Group gap={4}>
          {keys.map((k, i) => (
            <Kbd key={i}>{k}</Kbd>
          ))}
        </Group>
      </Group>
    </Menu.Item>
  );
}
