import { expect, test } from "@playwright/test";
import {
  parseNvidiaSmiTemperatures,
  parseWmiTemperatureReport,
} from "../../electron/platform/system-temperature";

test("nvidia-smi output parses to the hottest plausible GPU temperature", () => {
  expect(parseNvidiaSmiTemperatures("45\n")).toBe(45);
  expect(parseNvidiaSmiTemperatures("61\n73\n")).toBe(73);
  expect(parseNvidiaSmiTemperatures(" 42.5 \r\n")).toBe(43);
});

test("nvidia-smi output without a plausible reading stays null", () => {
  expect(parseNvidiaSmiTemperatures("")).toBeNull();
  expect(parseNvidiaSmiTemperatures("[N/A]\n")).toBeNull();
  expect(parseNvidiaSmiTemperatures("No devices were detected\n")).toBeNull();
  expect(parseNvidiaSmiTemperatures("250\n")).toBeNull();
});

test("WMI report separates CPU, memory and storage sensors", () => {
  const report = parseWmiTemperatureReport(
    JSON.stringify({
      zones: [
        { name: "\\_TZ.THM0", celsius: 48.2 },
        { name: "\\_TZ.THM1", celsius: 55 },
        { name: "DIMM 0", celsius: 41.7 },
      ],
      disks: [{ device: "PhysicalDrive0", celsius: 39 }],
    }),
  );
  expect(report).toEqual({ cpuCelsius: 55, ramCelsius: 42, ssdCelsius: 39 });
});

test("WMI report drops implausible or missing sensors", () => {
  expect(
    parseWmiTemperatureReport(
      JSON.stringify({
        zones: [{ name: "\\_TZ.THM0", celsius: 300 }],
        disks: [{ device: "PhysicalDrive0", celsius: null }],
      }),
    ),
  ).toEqual({ cpuCelsius: null, ramCelsius: null, ssdCelsius: null });
  expect(parseWmiTemperatureReport("not json")).toEqual({
    cpuCelsius: null,
    ramCelsius: null,
    ssdCelsius: null,
  });
  expect(parseWmiTemperatureReport(JSON.stringify({ zones: [], disks: [] }))).toEqual({
    cpuCelsius: null,
    ramCelsius: null,
    ssdCelsius: null,
  });
});
