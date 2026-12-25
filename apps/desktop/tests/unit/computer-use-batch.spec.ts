import { expect, test } from "@playwright/test";
import {
  ComputerUseController,
  type ComputerTarget,
} from "../../electron/computer-use/computer-use-controller";

const target: ComputerTarget = {
  id: "application:17",
  title: "Fixture app",
  kind: "application",
  identity: "17:42:17",
};

function fixture(approve = true) {
  let frameCounter = 0;
  const invoked: unknown[] = [];
  const prepared: unknown[] = [];
  let fieldValue = "";
  const controller = new ComputerUseController(
    {
      list: async () => [target],
      prepare: async (_target, action) => {
        prepared.push(action);
      },
      inspect: async () => ({
        target,
        geometry: "0,0,684,361",
        width: 684,
        height: 361,
        image: "",
        elements: [{ role: "edit", label: "Fixture text", x: 50, y: 60, value: fieldValue, valueTruncated: false, focused: true, enabled: true }],
        visual: "",
      }),
      perform: async (_target, action) => {
        invoked.push(action);
        if (action.action === "type") fieldValue += action.text ?? "";
        if (action.action === "key" && action.key === "Backspace") fieldValue = fieldValue.slice(0, -1);
      },
      show: async () => {},
      hide: () => {},
    },
    { maxActions: 20 },
  );
  return {
    controller,
    invoked,
    prepared,
    start: () => controller.start("one", target.id, async () => approve),
    value: () => fieldValue,
    nextFrame: () => String(++frameCounter),
  };
}

test("batch runs multiple steps with one frame and one approval decision", async () => {
  const f = fixture();
  const frame = await f.start();
  let approvals = 0;
  const result = await f.controller.act(
    "one",
    {
      action: "batch",
      frame: frame.id,
      steps: [
        { action: "click", frame: frame.id, x: 50, y: 60 },
        { action: "type", frame: frame.id, text: "hel" },
        { action: "key", frame: frame.id, key: "Backspace" },
        { action: "type", frame: frame.id, text: "llo" },
      ],
    },
    async () => {
      approvals++;
      return true;
    },
  );
  expect(result.elements).toEqual([
    expect.objectContaining({ label: "Fixture text", value: "hello" }),
  ]);
  expect(f.invoked.map((a) => (a as { action: string }).action)).toEqual([
    "click",
    "type",
    "key",
    "type",
  ]);
  expect(approvals).toBe(0);
  f.controller.endRun("one");
});

test("batch is bounded to 8 steps and validates every step before input", async () => {
  const f = fixture();
  const frame = await f.start();
  await expect(
    f.controller.act("one", {
      action: "batch",
      frame: frame.id,
      steps: Array.from({ length: 9 }, () => ({ action: "click", frame: frame.id, x: 1, y: 1 })),
    }),
  ).rejects.toThrow(/1–8/);
  await expect(
    f.controller.act("one", {
      action: "batch",
      frame: frame.id,
      steps: [
        { action: "click", frame: frame.id, x: 50, y: 60 },
        { action: "click", frame: frame.id, x: 99999, y: 60 },
      ],
    }),
  ).rejects.toThrow(/Coordinates/);
  expect(f.invoked).toEqual([]);
  f.controller.endRun("one");
});

test("batch requests explicit approval for significant steps and refuses without it", async () => {
  const f = fixture();
  const frame = await f.start();
  const denied = f.controller.act(
    "one",
    {
      action: "batch",
      frame: frame.id,
      steps: [
        { action: "click", frame: frame.id, x: 50, y: 60 },
        { action: "key", frame: frame.id, key: "Enter" },
      ],
    },
    async () => false,
  );
  await expect(denied).rejects.toThrow(/declined/i);
  expect(f.invoked).toEqual([]);
  f.controller.endRun("one");
});

test("batch with system input focuses once for the whole batch", async () => {
  const f = fixture();
  const frame = await f.start();
  await f.controller.act("one", {
    action: "batch",
    frame: frame.id,
    input_mode: "system",
    steps: [
      { action: "click", frame: frame.id, x: 50, y: 60 },
      { action: "type", frame: frame.id, text: "ab" },
    ],
  });
  expect(f.prepared).toHaveLength(1);
  expect(f.prepared[0]).toMatchObject({ action: "batch", input_mode: "system" });
  expect(f.invoked).toHaveLength(2);
  f.controller.endRun("one");
});

test("batch stops on a stale intermediate step and never replays earlier inputs", async () => {
  const f = fixture();
  const frame = await f.start();
  await expect(
    f.controller.act("one", {
      action: "batch",
      frame: frame.id,
      steps: [
        { action: "click", frame: frame.id, x: 50, y: 60 },
        { action: "click", frame: "stale-frame", x: 50, y: 60 },
      ],
    }),
  ).rejects.toThrow(/stale|frame/i);
  expect(f.invoked).toHaveLength(0);
  f.controller.endRun("one");
});