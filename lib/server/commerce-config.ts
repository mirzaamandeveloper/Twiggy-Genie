function positiveSetting(
  name: string,
  defaultValue: number,
  maximum: number,
): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return defaultValue;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > maximum) {
    throw new Error(`${name} must be a number greater than 0 and at most ${maximum}`);
  }
  return value;
}

export function getDeliverySpeedKmh(): number {
  return positiveSetting("DELIVERY_SPEED_KMH", 25, 120);
}

export function getOrderSimulatorSpeed(): number {
  return positiveSetting("ORDER_SIMULATOR_SPEED", 1, 1_000);
}
