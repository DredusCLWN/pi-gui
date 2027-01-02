// Renderer layer: talks to the OS only through the preload bridge. No Node imports here.
export function describeSettings(bridge) {
  const settings = bridge.settings.get();
  return {
    theme: settings.theme,
    fontSize: settings.fontSize,
    label: `${settings.theme} ${settings.fontSize}px`,
  };
}
