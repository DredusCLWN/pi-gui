import { useEffect, useState } from "react";
import type { PiDesktopApi, SystemTemperatureSample } from "../../contracts/ipc";

/*
 * Hardware temperature chips next to the RAM chip in the status bar.
 * The main process caches sensor readings and never blocks; this component
 * polls once per second (while visible) and only re-renders when a value
 * actually changes. Sensors without a plausible reading show an em-dash.
 */

function sameSample(a: SystemTemperatureSample | undefined, b: SystemTemperatureSample): boolean {
  return (
    a !== undefined &&
    a.gpuCelsius === b.gpuCelsius &&
    a.cpuCelsius === b.cpuCelsius &&
    a.ramCelsius === b.ramCelsius &&
    a.ssdCelsius === b.ssdCelsius
  );
}

function formatCelsius(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : `${value}°C`;
}

export function HeaderTemperatures({ api }: { readonly api: PiDesktopApi }) {
  const [sample, setSample] = useState<SystemTemperatureSample>();
  useEffect(() => {
    let stopped = false;
    let pending = false;
    const measure = () => {
      if (document.hidden || pending) return;
      pending = true;
      void api.readSystemTemperature().then(
        (next) => {
          pending = false;
          if (stopped) return;
          setSample((current) => (sameSample(current, next) ? current : next));
        },
        () => {
          pending = false;
        },
      );
    };
    measure();
    const timer = setInterval(measure, 1000);
    document.addEventListener("visibilitychange", measure);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", measure);
    };
  }, [api]);

  const chip = (label: string, value: number | null | undefined, title: string) => (
    <span title={title}>
      {label} <strong>{formatCelsius(value)}</strong>
    </span>
  );

  return (
    <div className="topbar__temps" data-testid="header-temperatures">
      {chip("GPU", sample?.gpuCelsius, "NVIDIA GPU temperature via nvidia-smi.")}
      {chip(
        "CPU",
        sample?.cpuCelsius,
        "CPU temperature from the ACPI thermal zone; best effort, firmware dependent.",
      )}
      {chip(
        "RAM",
        sample?.ramCelsius,
        "Memory temperature when firmware exposes a DIMM thermal probe; best effort.",
      )}
      {chip(
        "SSD",
        sample?.ssdCelsius,
        "Drive temperature from the storage reliability counter; best effort.",
      )}
    </div>
  );
}
