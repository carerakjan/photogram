import { Modal, Text, NumberInput, Button } from "@mantine/core";
import React, { useState } from "react";

export function CalibrationModal({ opened, onClose, onApply }) {
  const [realMM, setRealMM] = useState(100);

  const handleApply = () => {
    if (onApply) onApply(realMM);
    onClose();
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Calibration">
      <Text size="sm" mb="sm">
        Enter real distance between selected points (mm):
      </Text>

      <NumberInput
        value={realMM}
        min={1}
        step={1}
        onChange={setRealMM}
      />

      <Button fullWidth mt="md" onClick={handleApply}>
        Apply Calibration
      </Button>
    </Modal>
  );
}
