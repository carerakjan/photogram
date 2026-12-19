import React from "react";
import { Menu, Button, Text, Group, Kbd } from "@mantine/core";
import { IconKeyboard } from "@tabler/icons-react";
import { useI18n } from "../i18n";

export function ShortcutsMenu() {
  const { t } = useI18n();
  return (
    <Menu shadow="md" width={360} position="bottom-start">
      {/* BUTTON */}
      <Menu.Target>
        <Button variant="subtle" leftSection={<IconKeyboard size={16} />}>
          {t("shortcuts.title")}
        </Button>
      </Menu.Target>

      {/* MENU CONTENT WITH SCROLL */}
      <Menu.Dropdown>
          <Menu.Label>{t("shortcuts.history")}</Menu.Label>
          <ShortcutRow label={t("shortcuts.undo")} keys={["Ctrl", "Z"]} />
          <ShortcutRow label={t("shortcuts.redo")} keys={["Ctrl", "Shift", "Z"]} />
          <ShortcutRow label={t("shortcuts.redo")} keys={["Ctrl", "Y"]} />

          <Menu.Label>{t("shortcuts.tools")}</Menu.Label>
          <ShortcutRow label={t("shortcuts.moveXY")} keys={["↑", "↓", "←", "→"]} />
          <ShortcutRow label={t("shortcuts.moveZ")} keys={["Ctrl", "↑ / ↓"]} />
          <ShortcutRow label={t("shortcuts.rotateXY")} keys={["↑", "↓", "←", "→"]} />
          <ShortcutRow label={t("shortcuts.rotateZ")} keys={["Ctrl", "↑ / ↓"]} />
          <ShortcutRow label={t("shortcuts.scaleXY")} keys={["↑", "↓", "←", "→"]} />
          <ShortcutRow label={t("shortcuts.scaleZ")} keys={["Ctrl", "↑ / ↓"]} />
          <ShortcutRow label={t("shortcuts.fine")} keys={["Shift"]} />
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
