// The user manual (masker/MANUAL.md) in a modal: bundled as text, rendered with marked.
import React, { useMemo } from "react";
import { Modal, TypographyStylesProvider } from "@mantine/core";
import { marked } from "marked";
import manual from "../../MANUAL.md";

export default function HelpModal({ opened, onClose, title }) {
  const html = useMemo(() => marked.parse(manual), []);
  return (
    <Modal opened={opened} onClose={onClose} title={title} size="xl" scrollAreaComponent={Modal.NativeScrollArea}>
      <TypographyStylesProvider>
        <div className="manual" dangerouslySetInnerHTML={{ __html: html }} />
      </TypographyStylesProvider>
    </Modal>
  );
}
