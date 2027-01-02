import { expect, test } from "@playwright/test";
import {
  ComputerUseController,
  type ComputerTarget,
} from "../../electron/computer-use/computer-use-controller";
import { computerUseResult } from "../../electron/computer-use/computer-use-context";

const target: ComputerTarget = {
  id: "application:stall",
  title: "Stall window",
  kind: "application",
  identity: "stall:1",
};

const blank = "0".repeat(768);
function patch(base: string, cells: number[]): string {
  return cells.reduce((text, index) => `${text.slice(0, index)}f${text.slice(index + 1)}`, base);
}

function controllerWith(samples: () => string, onPerform?: () => void) {
  return new ComputerUseController({
    list: async () => [target],
    inspect: async () => ({
      target,
      geometry: "0,0,300,200",
      width: 300,
      height: 200,
      image: "",
      visual: samples(),
      elements: [],
    }),
    perform: async () => {
      onPerform?.();
    },
    show: async () => {},
    hide: () => {},
  });
}

test("stall counter grows when the screen does not change and resets when it does", async () => {
  let frame = blank;
  let actions = 0;
  const controller = controllerWith(
    () => frame,
    () => {
      actions += 1;
      // Second action visibly changes the screen; all others leave it static.
      if (actions === 2) {
        frame = patch(
          blank,
          Array.from({ length: 24 }, (_, index) => index + 8),
        );
      }
    },
  );
  const opened = await controller.start("stall-owner", target.id, async () => true);
  expect(opened.id).toBeTruthy();
  const first = await controller.act("stall-owner", {
    frame: opened.id,
    action: "click",
    x: 10,
    y: 10,
  });
  expect(first.progress?.changed).toBe(false);
  expect(first.progress?.unchangedStreak).toBe(1);

  const second = await controller.act("stall-owner", {
    frame: first.id,
    action: "click",
    x: 20,
    y: 20,
  });
  expect(second.progress?.changed).toBe(true);
  expect(second.progress?.unchangedStreak).toBe(0);

  const third = await controller.act("stall-owner", {
    frame: second.id,
    action: "click",
    x: 30,
    y: 30,
  });
  expect(third.progress?.unchangedStreak).toBe(1);
  const fourth = await controller.act("stall-owner", {
    frame: third.id,
    action: "click",
    x: 40,
    y: 40,
  });
  expect(fourth.progress?.unchangedStreak).toBe(2);
  expect(fourth.progress?.repeatCount).toBe(1);
  controller.stop("finished", "stall-owner");
});

test("computerUseResult exposes an advisory stall hint only after two unchanged actions", () => {
  const base = {
    id: "1",
    target,
    geometry: "0,0,300,200",
    width: 300,
    height: 200,
    image: "",
    visual: blank,
    elements: [],
  };
  const quiet = computerUseResult(
    {
      ...base,
      progress: { changed: false, unchangedStreak: 1, repeatCount: 1 },
    },
    false,
  );
  const quietText = (quiet.content[0] as { text?: string } | undefined)?.text ?? "";
  const payloadQuiet = JSON.parse(quietText) as {
    progress?: unknown;
    stall?: unknown;
  };
  expect(payloadQuiet.progress).toEqual({
    changed: false,
    unchangedStreak: 1,
    repeatCount: 1,
  });
  expect(payloadQuiet.stall).toBeUndefined();

  const stalled = computerUseResult(
    {
      ...base,
      progress: { changed: false, unchangedStreak: 2, repeatCount: 2 },
    },
    false,
  );
  const stalledText = (stalled.content[0] as { text?: string } | undefined)?.text ?? "";
  const payloadStalled = JSON.parse(stalledText) as { stall?: string };
  expect(payloadStalled.stall ?? "").toMatch(/Stall signal/);
  expect(payloadStalled.stall ?? "").toMatch(/did not change for 2 actions/);
  expect(payloadStalled.stall ?? "").toMatch(/same action already ran 2 times/);
  expect(
    (stalled.details as { computerUseProgress?: { unchangedStreak?: number } }).computerUseProgress
      ?.unchangedStreak,
  ).toBe(2);
});
