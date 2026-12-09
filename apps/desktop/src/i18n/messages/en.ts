/*
 * English copy is the source of truth and the fallback: `MessageKey` is derived
 * from this object, so `t()` accepts only these keys, and any key another catalog
 * leaves out renders this copy. Keys are dotted and flat (no nesting) so
 * `t("settings.nav.general")` stays a checked literal.
 */
import type { PluralCategory, PluralVariantKey } from "../plural";

export const en = {
  "settings.models.ram.recovery": "RAM recovery",
  "settings.models.ram.off": "Off",
  "settings.models.ram.enabled": "Enabled",
  "settings.models.ram.limit": "Process limit",
  "settings.models.ram.label": "RAM limit for {model} (GiB)",
  "settings.models.ram.hint":
    "Private RAM of llama-server.exe. Clear to disable. Saves when leaving this field.",
  "settings.models.ram.unit": "GiB",
  "settings.models.ram.saving": "Saving…",
  "settings.models.ram.enable": "LM Studio · enter a limit to enable",
  "settings.models.ram.reload": "LM Studio · reload at {value} GiB",
  "settings.models.ram.invalid": "Enter a limit from 0.1 to 1024 GiB.",
  "files.openFailed":
    'Could not open "{path}" in project "{project}". The file may be missing or inaccessible.',
  "timeline.tools.commands": "Ran {count} commands",
  "timeline.tools.commands_one": "Ran {count} command",
  "timeline.tools.commands_other": "Ran {count} commands",
  "timeline.tools.explored": "Explored {count} items",
  "timeline.tools.explored_one": "Explored {count} item",
  "timeline.tools.explored_other": "Explored {count} items",
  "timeline.tools.changed": "Changed {count} files",
  "timeline.tools.changed_one": "Changed {count} file",
  "timeline.tools.changed_other": "Changed {count} files",
  "timeline.tools.other": "Used {count} tools",
  "timeline.tools.other_one": "Used {count} tool",
  "timeline.tools.other_other": "Used {count} tools",
  "permissions.label": "How should Pi approve actions?",
  "permissions.sandboxUnavailable":
    "No OS sandbox on this platform: commands run with your permissions.",
  "permissions.ask": "Ask permission",
  "permissions.askDescription":
    "Confirm file changes and commands. Commands stay in the Pi sandbox unless you approve host access.",
  "permissions.auto": "Approve for me",
  "permissions.autoDescription":
    "Work automatically inside this folder. Ask before accessing the host outside the sandbox.",
  "permissions.full": "Full access",
  "permissions.fullDescription":
    "No sandbox or confirmations. Actions use your computer permissions, including network access.",
  "permissions.fullConfirm":
    "Full access runs every command with your computer permissions, including network access, and skips all confirmations.",
  "permissions.fullConfirmTitle": "Enable Full access?",
  "permissions.fullConfirmEnable": "Enable Full access",
  "permissions.fullConfirmCancel": "Cancel",
  "permissions.folder": "Sandbox folder",
  "permissions.chooseFolder": "Choose a project folder",
  "permissions.network":
    "Sandbox commands cannot access the network. Permission changes apply to the next run.",
  "models.enabledCount": "{enabled} of {total}",
  "models.count": "{count} models",
  "models.count_one": "{count} model",
  "models.count_other": "{count} models",
  "providers.manageKey": "Manage API key",
  "providers.replaceKey": "Replace or remove the saved API key for {name}.",
  "providers.saveKey": "Save an API key locally for {name}.",
  "providers.bridgeUnavailable": "Desktop bridge is not available.",
  "providers.invalidUrl": "Base URL must start with http:// or https://",
  "providers.selectModel": "Select at least one model.",
  "providers.requiredId": "Provider ID is required.",
  "providers.idFormat": "Use lowercase letters, digits, and dashes (max 64 chars).",
  "providers.idInUse": 'Provider ID "{trimmed}" is already in use.',
  "mcp.globalConfig": "pi's global mcp.json",
  "mcp.remove": 'Remove MCP server "{name}"? pi in the terminal stops using it too.',
  "mcp.removeHidden":
    "{question} Its hidden settings (environment variables, headers, sign-in config) are deleted too.",
  "ui.customEndpoints": "Custom endpoints",
  "ui.addOpenAICompatibleEndpointsOllamaVLLMOrYourOwnServerStoredIn":
    "Add OpenAI-compatible endpoints (Ollama, vLLM, or your own server). Stored in ~/.pi/agent/models.json.",
  "ui.noCustomEndpointsYet": "No custom endpoints yet.",
  "ui.addEndpoint": "Add endpoint",
  "ui.registerALocalOrCustomOpenAICompatibleServer":
    "Register a local or custom OpenAI-compatible server.",
  "ui.editCustomEndpoint": "Edit custom endpoint",
  "ui.addCustomEndpoint": "Add custom endpoint",
  "ui.configureAnOpenAICompatibleServerTheEndpointAndAPIKeyAreStored":
    "Configure an OpenAI-compatible server. The endpoint and API key are stored in plaintext at",
  "ui.providerID": "Provider ID",
  "ui.lowercaseLettersDigitsAndDashesCannotBeChangedLater":
    "Lowercase letters, digits, and dashes. Cannot be changed later.",
  "ui.baseURL": "Base URL",
  "ui.includeThe": "Include the ",
  "ui.suffixOllama": " suffix. Ollama: ",
  "ui.vllm": ". vLLM: ",
  "ui.vllmPassThroughOllamaLeaveBlank": "vLLM: pass through; Ollama: leave blank",
  "ui.requiredByTheStorageFormatForVLLMStartedWith":
    "Required by the storage format. For vLLM started with ",
  "ui.enterThatKeyForOllamaOrOtherServersWithoutAuthLeaveBlank":
    ", enter that key. For Ollama or other servers without auth, leave blank and a placeholder is saved.",
  "ui.detecting": "Detecting…",
  "ui.detectModels": "Detect models",
  "ui.toolCallingIsRequiredSmallerModels7BOftenDoNotEmitOpenAI":
    "Tool calling is required. Smaller models (< 7B) often do not emit OpenAI-style function calls cleanly.",
  "ui.saveChanges": "Save changes",
  "ui.clickDetectModelsOrTypeAModelIDBelowToAddOne":
    "Click “Detect models” or type a model ID below to add one manually.",
  "ui.enableValue3": "Enable {id}",
  "ui.addModelIDManually": "Add model ID manually",
  "ui.add": "Add",
  "ui.servers": "Servers",
  "ui.sharedWithPiInTheTerminalValuePlusThisProjectSPi":
    "Shared with pi in the terminal: {globalConfigPath}, plus this project's .pi/mcp.json.",
  "ui.noMCPServersYetServersComeFromValueWhichPiInThe":
    "No MCP servers yet. Servers come from {globalConfigPath}, which pi in the terminal uses too. Connection status and sign-in show in threads: type /mcp.",
  "ui.codeMode": "Code mode",
  "ui.alwaysOn": "Always on",
  "ui.letsTheModelRunScriptsThatCallToolsTurningItOnAlso":
    "Lets the model run scripts that call tools. Turning it on also applies to open threads; turning it off applies to new threads. Off, pi turns it on when an MCP server needs it.",
  "ui.codeModeAlwaysOn": "Code mode always on",
  "ui.thisProjectValue": "This project · {target}",
  "ui.enableValue4": "Enable {name}",
  "ui.addServer": "Add server",
  "ui.savedToValue": "Saved to {configPath}.",
  "ui.name": "Name",
  "ui.serverName": "Server name",
  "ui.whatItDoes": "What it does",
  "ui.optionalPiTellsTheModelAboutTheServerWithIt":
    "Optional. pi tells the model about the server with it.",
  "ui.serverDescription": "Server description",
  "ui.searchesTheTeamSDocs": "Searches the team's docs",
  "ui.type": "Type",
  "ui.serverType": "Server type",
  "ui.command": "Command",
  "ui.startedOnThisMachineForEachThread": "Started on this machine for each thread.",
  "ui.serverCommand": "Server command",
  "ui.arguments": "Arguments",
  "ui.separatedBySpacesQuoteAnArgumentThatContainsSpaces":
    "Separated by spaces; quote an argument that contains spaces.",
  "ui.serverArguments": "Server arguments",
  "ui.aStreamableHTTPServerIfItNeedsASignInTypeMcp":
    "A streamable HTTP server. If it needs a sign-in, type /mcp login in a thread.",
  "ui.serverURL": "Server URL",
  "ui.openThreadsReloadToStartItAddEnvOrHeadersInThe":
    "Open threads reload to start it. Add env or headers in the file itself.",
  "ui.refreshModelList": "Refresh model list",
  "ui.modelListRefreshed": "Model list refreshed",
  "ui.defaultModel": "Default model",
  "ui.usedForNewThreads": "Used for new threads.",
  "ui.reasoning": "Reasoning",
  "ui.defaultReasoningEffortForNewThreads": "Default reasoning effort for new threads.",
  "ui.yourDefaultModelValueValueIsTurnedOffOrItsProviderIs":
    "Your default model ({defaultProvider}/{defaultModelId}) is turned off or its provider is not connected. Choose a new default.",
  "ui.enabledModels": "Enabled models",
  "ui.searchModels": "Search models",
  "ui.onlyEnabledModelsAppearInModelPickers": "Only enabled models appear in model pickers.",
  "ui.noConnectedModelsAvailableYetConnectAProviderToAddModels":
    "No connected models available yet. Connect a provider to add models.",
  "ui.noConnectedModelsMatchValue": "No connected models match “{value}”.",
  "ui.enableValue5": "Enable {pattern}",
  "ui.notConnected": "Not connected",
  "ui.connectAProvider": "Connect a provider",
  "ui.modelsFromProvidersYouHaveNotSignedInTo": "Models from providers you have not signed in to.",
  "ui.showValueModels": "Show {length} models",
  "ui.default": "Default",
  "ui.images": "Images",
  "ui.needsAttention": "Needs attention",
  "ui.yourDefaultModelUsesThisProviderButItIsNotConnected":
    "Your default model uses this provider, but it is not connected.",
  "ui.connected": "Connected",
  "ui.piPicksModelsFromConnectedProvidersFirst": "pi picks models from connected providers first.",
  "ui.noProvidersConnectedYetSignInOrAddAnAPIKeyBelow":
    "No providers connected yet. Sign in or add an API key below.",
  "ui.available": "Available",
  "ui.searchProviders": "Search providers",
  "ui.signInWithOAuthOrSaveAnAPIKeyToConnectA":
    "Sign in with OAuth or save an API key to connect a provider.",
  "ui.noProvidersMatchValue": "No providers match “{value}”.",
  "ui.everyProviderIsConnected": "No other providers in the current list.",
  "ui.showValueMore2": "Show {hiddenAvailableCount} more",
  "ui.valueAPIKey": "{name} API key",
  "ui.enterAPIKey": "Enter API key",
  "ui.removeSavedKey": "Remove saved key",
  "ui.saveKey": "Save key",
  "settings.workspace.label": "Workspace",
  "windowControls.label": "Window controls",
  "windowControls.minimize": "Minimize window",
  "windowControls.maximize": "Maximize or restore window",
  "windowControls.close": "Close window",
  "secondarySurface.backToApp": "Back to app",
  "secondarySurface.sectionsLabel": "{title} sections",
  "secondarySurface.searchLabel": "Search {title}",
  "secondarySurface.searchPlaceholder": "Search",
  "secondarySurface.noMatches": "No matches for “{query}”",
  "settings.title": "Settings",
  "settings.thisWorkspace": "this workspace",
  "settings.selectWorkspace.title": "Select a workspace",
  "settings.selectWorkspace.body":
    "Providers and models are set per workspace. Choose one, or open a folder first.",
  "settings.selectWorkspaceFirst": "Select a workspace first.",
  "settings.nav.general": "General",
  "settings.nav.appearance": "Appearance",
  "settings.nav.notifications": "Notifications",
  "settings.nav.shortcuts": "Keyboard shortcuts",
  "settings.nav.providers": "Providers",
  "settings.nav.models": "Models",
  "settings.nav.behavior": "Behavior",
  "settings.nav.mcp": "MCP servers",
  "settings.nav.customize": "Skills and extensions",
  "settings.nav.agentTest": "Agent Test",
  "settings.nav.usage": "Usage",
  "usage.title": "Usage statistics",
  "usage.tab.app": "Application usage",
  "usage.tab.tariff": "Personal tariff",
  "usage.tab.tariffHint": "Coming soon — personal tariff is not implemented yet.",
  "usage.card.total": "Total tokens",
  "usage.card.peak": "Peak tokens",
  "usage.card.longest": "Longest session",
  "usage.card.currentStreak": "Current streak",
  "usage.card.bestStreak": "Best streak",
  "usage.card.sessions": "Sessions",
  "usage.activity": "Activity by tokens",
  "usage.tab.days": "By days",
  "usage.tab.weeks": "By weeks",
  "usage.tab.cumulative": "Cumulative",
  "usage.period": "Period",
  "usage.period.7": "Last 7 days",
  "usage.period.30": "Last 30 days",
  "usage.chartTitle": "Token chart by days",
  "usage.empty": "No usage recorded yet — stats accumulate as threads run",
  "usage.tooltip.tokens": "Tokens",
  "usage.tooltip.sessions": "Sessions",
  "usage.tooltip.day": "day",
  "usage.tooltip.peak": "Peak daily",
  "usage.tooltip.sessionsSub": "sessions with activity",
  "usage.tooltip.streak": "Day streak",
  "usage.daysSuffix": "days",
  "usage.sessionSuffix": "sessions",
  "usage.updated": "Updated",
  "usage.updatedShort": "just now",
  "usage.noData": "No data yet",
  "usage.scopeHint": "Persistent across chat deletion",
  "usage.weeksSummary": "weeks with activity",
  "settings.section.usage.description": "Token usage across every saved thread.",
  "settings.group.usage": "App",
  "settings.group.app": "App",
  "settings.group.agent": "Agent",
  "settings.group.customize": "Customize",
  "settings.group.tests": "Tests",
  "settings.section.general.description": "App and runtime defaults.",
  "settings.section.appearance.description":
    "Choose light, dark or system mode and a color preset.",
  "settings.section.notifications.description": "Choose which background events alert you.",
  "settings.section.shortcuts.description": "Shortcuts available across the app.",
  "settings.section.providers.description": "Connect providers and manage auth for {workspace}.",
  "settings.section.models.description":
    "Choose the default model and which models appear in pickers.",
  "settings.section.mcp.description":
    "Add, remove and switch the MCP servers pi connects in each thread.",
  "settings.section.behavior.description":
    "Instructions appended to every model's system prompt in every session.",
  "settings.behavior.instructions.title": "Model behavior instructions",
  "settings.behavior.instructions.description":
    "Added to the system prompt of every model in every session. Use it to set tone, rules or standing preferences.",
  "settings.behavior.instructions.label": "Model behavior instructions",
  "settings.behavior.instructions.placeholder":
    "e.g. Always answer in a concise, bullet-point style.",
  "settings.general.groupAgent": "Agent",
  "settings.general.modelScope.title": "Model settings scope",
  "settings.general.modelScope.description":
    "Apply the default model and enabled models everywhere, or set them per repo.",
  "settings.general.modelScope.label": "Model settings scope",
  "settings.general.modelScope.appGlobal": "App global",
  "settings.general.modelScope.perRepo": "Per repo",
  "settings.general.skillCommands.title": "Skill slash commands",
  "settings.general.skillCommands.description":
    "Offer each skill as a slash command in the composer.",
  "settings.general.skillCommands.label": "Enable skill slash commands",
  "settings.general.autoCompact.title": "Automatic compaction threshold",
  "settings.general.autoCompact.description":
    "Compact the conversation automatically once it uses this share of the model's context window. Applies to every session; the context meter shows the resulting percentage.",
  "settings.general.autoCompact.label": "Automatic compaction threshold",
  "settings.general.autoCompact.reset": "Follow Pi default",
  "settings.general.autoCompact.default": "Pi default",
  "settings.general.groupTerminal": "Terminal",
  "settings.general.shell.title": "Shell",
  "settings.general.shell.description":
    "The shell the integrated terminal starts. Leave blank to use your login shell.",
  "settings.general.shell.label": "Shell of integrated terminal",
  "settings.diagnostics.title": "Agent diagnostics",
  "settings.diagnostics.description":
    "Read-only counts from the local lifecycle audit. Prompts and command text are never included.",
  "settings.diagnostics.summary.title": "Recent events",
  "settings.diagnostics.summary.value":
    "Approvals: {approvals} · Denials: {denials} · Compactions: {compactions} · Context overflows: {overflows}",
  "settings.diagnostics.loading": "Reading…",
  "settings.diagnostics.unavailable": "Diagnostics unavailable.",
  "settings.diagnostics.openFolder": "Open log folder",
  "settings.diagnostics.path.title": "Lifecycle log",
  "settings.appearance.groupTheme": "Theme",
  "settings.appearance.themeLabel": "Theme",
  "settings.appearance.mode.system": "System",
  "settings.appearance.mode.light": "Light",
  "settings.appearance.mode.dark": "Dark",
  "settings.appearance.themeMode.description":
    "Follow the system or pick light or dark. Applies immediately.",
  "settings.appearance.language.title": "Language",
  "settings.appearance.language.description":
    "Follow the system language, or pick the language pi-gui shows.",
  "settings.appearance.language.label": "Language",
  "settings.appearance.language.system": "Follow system",
  "settings.appearance.colorPreset.title": "Color preset",
  "settings.appearance.colorPreset.label": "Color preset",
  "settings.appearance.colorPreset.description":
    "Pick the interface color preset. Applies immediately.",
  "settings.appearance.groupInterface": "Interface",
  "settings.appearance.scale.title": "Interface size",
  "settings.appearance.scale.description":
    "Zoom the whole interface. Applies immediately, from 80% to 150%.",
  "settings.appearance.scale.label": "Interface size",
  "settings.appearance.scale.reset": "Reset",
  "settings.appearance.textColor.title": "Text color",
  "settings.appearance.textColor.description":
    "Pick a text color from the palette. Applies immediately.",
  "settings.appearance.textColor.default": "Theme default",
  "settings.appearance.preset.default": "The pi-gui palette.",
  "settings.appearance.preset.catppuccin": "Soft pastel Latte and Mocha variants.",
  "settings.appearance.preset.tokyo-night": "A cool editor palette with a bright Day variant.",
  "settings.appearance.preset.nord": "Low-contrast arctic neutrals and blue accents.",
  "settings.appearance.preset.dracula": "Dracula and its official Alucard light variant.",
  "settings.appearance.preset.gruvbox": "Warm retro contrast.",
  "settings.appearance.preset.github": "GitHub-style light and dark surfaces.",
  "settings.appearance.preset.vscode": "Familiar editor colours with blue accents.",
  "settings.notifications.sound.title": "Notification sound",
  "settings.notifications.sound.description":
    "Choose a WAV, MP3, OGG or FLAC file up to 10 MiB. Pi keeps its own copy.",
  "settings.notifications.sound.file": "Sound",
  "settings.notifications.sound.default": "Built-in chime",
  "settings.notifications.sound.choose": "Choose sound",
  "settings.notifications.sound.reset": "Use built-in sound",
  "settings.notifications.sound.preview": "Preview sound",
  "settings.notifications.sound.volume": "Sound volume",
  "settings.notifications.sound.volume.description": "Set to 0% to mute notification sounds.",
  "settings.notifications.groupInApp": "In-app alerts",
  "settings.notifications.groupInApp.description":
    "Choose which background events should send a notification.",
  "settings.notifications.completion.title": "Background completion",
  "settings.notifications.completion.description": "Notify when a background session finishes.",
  "settings.notifications.failures.title": "Background failures",
  "settings.notifications.failures.description": "Notify when a background session fails.",
  "settings.notifications.attention.title": "Needs input or approval",
  "settings.notifications.attention.description": "Notify when input is needed to continue.",
  "settings.shortcuts.groupApp": "App",
  "settings.shortcuts.groupThreads": "Threads",
  "settings.shortcuts.groupComposer": "Composer",
  "settings.shortcuts.groupWorkbench": "Workbench",
  "settings.shortcuts.commandPalette": "Command palette",
  "settings.shortcuts.goToFile": "Go to file",
  "settings.shortcuts.openSettings": "Open settings",
  "settings.shortcuts.toggleSidebar": "Toggle sidebar",
  "settings.shortcuts.toggleSidePanel": "Toggle side panel",
  "settings.shortcuts.newWindow": "New window",
  "settings.shortcuts.newThread": "New thread",
  "settings.shortcuts.switchRecent": "Switch to recent thread",
  "settings.shortcuts.cycleThreads": "Cycle through threads",
  "settings.shortcuts.findInThread": "Find in thread",
  "settings.shortcuts.send": "Send message, or queue it during a run",
  "settings.shortcuts.steer": "Steer the running agent",
  "settings.shortcuts.newLine": "New line",
  "settings.shortcuts.toggleTerminal": "Toggle terminal",
  "settings.shortcuts.newTerminalTab": "New terminal tab",
  "settings.shortcuts.toggleReview": "Toggle review",
  "settings.shortcuts.switchSidePanelTab": "Switch to side panel tab",
  "settings.shortcuts.closeWorkbenchTab": "Close workbench tab",
  "settings.controls.choose": "Choose…",
  "settings.thinking.off": "Off",
  "settings.thinking.minimal": "Minimal",
  "settings.thinking.low": "Low",
  "settings.thinking.medium": "Medium",
  "settings.thinking.high": "High",
  "settings.thinking.xhigh": "Extra High",
  "settings.thinking.max": "Max",
  "settings.provider.status.oauth": "OAuth · connected",
  "settings.provider.status.authFile": "API key · connected",
  "settings.provider.status.env": "Environment variable · connected",
  "settings.provider.status.externalConnected": "Configured externally · connected",
  "settings.provider.status.configureExternally": "Configure externally",
  "settings.provider.status.oauthOrApiKey": "OAuth or API key",
  "settings.provider.status.oauthOnly": "OAuth",
  "settings.provider.status.apiKey": "API key",
  "settings.provider.status.builtIn": "Built in",
  "settings.provider.action.logout": "Logout",
  "settings.provider.action.login": "Login",
  "settings.provider.action.manage": "Manage",
  "settings.provider.action.setApiKey": "Set API key",
  "settings.common.remove": "Remove",
  "settings.common.edit": "Edit",
  "settings.common.cancel": "Cancel",
} as const;

export type MessageKey = keyof typeof en;

/** The plain messages, without plural variants. */
export type RequiredMessageKey = Exclude<MessageKey, PluralVariantKey>;

/** Keys English gives plural forms to, e.g. `models.count` for `models.count_one`. */
type PluralBaseKey = MessageKey extends infer Key
  ? Key extends `${infer Base}_${PluralCategory}`
    ? Base
    : never
  : never;

/**
 * A plural form of one of those keys in any CLDR category, so a language with
 * `few` or `many` (Russian, Polish, Arabic) can add forms English does not have.
 */
export type PluralFormKey = `${PluralBaseKey}_${PluralCategory}`;

/**
 * Every plain key, values widened to `string`. Plural variants (`key_one`,
 * `key_few`, …) are optional because a language only defines the categories its
 * grammar has; `translate.ts` reuses the plain key for the ones it leaves out.
 * Other locales are typed `Partial<Messages>` and fall back to English.
 */
export type Messages = Record<RequiredMessageKey, string> &
  Partial<Record<MessageKey | PluralFormKey, string>>;
