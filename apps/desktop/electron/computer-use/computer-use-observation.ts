import { createHash } from "node:crypto";
import type { ComputerAction, ComputerObservation } from "./computer-use-controller";

export interface ComputerElement {
  role: string;
  label: string;
  x: number;
  y: number;
  value?: string | number;
  valueTruncated?: boolean;
  focused?: boolean;
  enabled?: boolean;
}
export function computerElements(frame: ComputerObservation): ComputerElement[] {
  return frame.elements.filter((e): e is ComputerElement =>
    Boolean(
      e &&
      typeof e === "object" &&
      "role" in e &&
      typeof e.role === "string" &&
      "label" in e &&
      typeof e.label === "string" &&
      "x" in e &&
      typeof e.x === "number" &&
      "y" in e &&
      typeof e.y === "number",
    ),
  );
}
export function actionElement(
  frame: ComputerObservation,
  action: ComputerAction,
): ComputerElement | undefined {
  const elements = computerElements(frame);
  if (action.action === "key" || action.action === "type") return elements.find((e) => e.focused);
  const point = action.action === "drag" ? action.points?.[0] : action;
  if (point?.x === undefined || point.y === undefined) return undefined;
  return elements
    .filter((e) => Math.hypot(e.x - point.x!, e.y - point.y!) <= 24)
    .sort(
      (a, b) =>
        Math.hypot(a.x - point.x!, a.y - point.y!) - Math.hypot(b.x - point.x!, b.y - point.y!),
    )[0];
}
function elementState(e: ComputerElement): string {
  return JSON.stringify([
    e.role,
    e.label,
    Math.round(e.x),
    Math.round(e.y),
    e.value,
    e.focused,
    e.enabled,
  ]);
}
export function visualChange(a: string, b: string): number {
  if (a.length !== 768 || b.length !== 768) return a === b ? 0 : 1;
  let changed = 0;
  for (let i = 0; i < 768; i++)
    if (Math.abs(parseInt(a[i]!, 16) - parseInt(b[i]!, 16)) > 2) changed++;
  return changed / 768;
}
export function targetIsCurrent(
  before: ComputerObservation,
  now: ComputerObservation,
  action: ComputerAction,
): boolean {
  const element = actionElement(before, action);
  if (element) {
    const current = computerElements(now).find(
      (e) =>
        e.role === element.role &&
        e.label === element.label &&
        Math.hypot(e.x - element.x, e.y - element.y) <= 4,
    );
    return Boolean(
      current &&
      current.value === element.value &&
      current.enabled !== false &&
      (!(action.action === "key" || action.action === "type") || current.focused),
    );
  }
  if (!before.visual || !now.visual) return before.image === now.image;
  const p = action.action === "drag" ? action.points?.[0] : action;
  if (p?.x !== undefined && p.y !== undefined) {
    const col = Math.floor((p.x / before.width) * 32),
      row = Math.floor((p.y / before.height) * 24);
    let delta = 0,
      count = 0;
    for (let y = Math.max(0, row - 2); y <= Math.min(23, row + 2); y++)
      for (let x = Math.max(0, col - 2); x <= Math.min(31, col + 2); x++) {
        const i = y * 32 + x;
        delta += Math.abs(parseInt(before.visual[i]!, 16) - parseInt(now.visual[i]!, 16));
        count++;
      }
    return delta / count <= 1.2;
  }
  return visualChange(before.visual, now.visual) < 0.08;
}
export function actionSignature(frame: ComputerObservation, action: ComputerAction): string {
  const element = actionElement(frame, action);
  const { frame: _frame, ...input } = action;
  const state =
    element && action.action !== "scroll"
      ? elementState(element)
      : JSON.stringify([computerElements(frame).map(elementState), frame.visual ?? frame.image]);
  return createHash("sha256")
    .update(JSON.stringify([frame.target.identity, input, state]))
    .digest("hex");
}
export function significantAction(
  frame: ComputerObservation,
  action: ComputerAction,
): string | undefined {
  const element = actionElement(frame, action);
  if (action.action === "key" && action.key === "Delete") return "Delete";
  if (action.action === "type" && /[\r\n]/.test(action.text ?? ""))
    return "Ввод с переводом строки (может выполнить команду или отправить форму)";
  if (
    (action.action === "click" ||
      (action.action === "key" && ["Enter", "Space"].includes(action.key ?? ""))) &&
    element &&
    /(?:\b(?:send|submit|delete|remove|pay|purchase|buy|checkout|confirm payment|sign in)\b|отправ|удал|оплат|купить|оформить заказ|войти)/i.test(
      element.label,
    )
  )
    return element.label;
  // Enter in an editor or an unknown native field can submit a form/execute a command.
  if (action.action === "key" && action.key === "Enter")
    return element?.label || "Enter — подтвердить/отправить";
  return undefined;
}
export interface ComputerExpectation {
  label: string;
  role?: string;
  value?: string;
}
export function verifyComputerExpectation(
  frame: ComputerObservation,
  expected: ComputerExpectation,
): { success: boolean; check: string } {
  if (
    !expected ||
    typeof expected.label !== "string" ||
    !expected.label.trim() ||
    expected.label.length > 120 ||
    (expected.value !== undefined &&
      (typeof expected.value !== "string" || expected.value.length > 1000))
  )
    throw new Error("An exact bounded element label/value is required.");
  const matches = computerElements(frame).filter(
    (e) => e.label === expected.label && (!expected.role || e.role === expected.role),
  );
  const success =
    matches.length === 1 &&
    (expected.value === undefined ||
      (matches[0]!.value !== undefined &&
        !matches[0]!.valueTruncated &&
        String(matches[0]!.value) === expected.value));
  const description = `GUI element: ${expected.label}${expected.value !== undefined ? ` = ${expected.value}` : ""}`;
  return {
    success,
    check:
      description.length <= 180
        ? description
        : `${description.slice(0, 160)} [${createHash("sha256").update(JSON.stringify(expected)).digest("hex").slice(0, 12)}]`,
  };
}
