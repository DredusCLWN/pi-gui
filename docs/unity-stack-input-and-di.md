# Unity stack: input and DI scopes (new projects)

Status: mandatory for every Unity project created through PIGUI (`bootstrap-unity-project.mjs` + `unity-starter`). Source of truth: `.agents/skills/unity-game-production/references/agent-stack.md` (§1, §2, §5, §8). Existing projects keep their current input and DI; this page never forces migration.

## 1. Input: legacy Input Manager only

New projects:

- `ProjectSettings.asset`: `activeInputHandler: 0` (Old). `bootstrap-unity-project.mjs` fails if the field is missing or the manifest carries `com.unity.inputsystem`.
- `Packages/manifest.json`: no `com.unity.inputsystem`; `asmdef` files and `link.xml` do not reference `Unity.InputSystem`.
- UI: `StandaloneInputModule`; never `InputSystemUIInputModule`.
- Gameplay code calls the adapter `GameKit.IGameInput` (`Assets/Game/GameKit/Runtime/LegacyGameInput.cs`), never `Input.GetKey` directly. Raw names live only in the adapter (`LegacyGameInput` + `UnityLegacyInputSource`).

Gamepad in legacy-v1 is read through named entries in `ProjectSettings/InputManager.asset` (shipped by the template `templates/unity-project/ProjectSettings/InputManager.asset`):

| Entry                      | Type                                                                       | Reads                      |
| -------------------------- | -------------------------------------------------------------------------- | -------------------------- |
| `Horizontal`, `Vertical`   | keyboard + joystick axis (left stick)                                      | `Move`                     |
| `Mouse X`, `Mouse Y`       | mouse delta                                                                | `Look` (mouse part)        |
| `Pad Look X`, `Pad Look Y` | joystick axis 3 / 4 (right stick)                                          | `Look` (gamepad part)      |
| `Pad Fire`                 | joystick button 5                                                          | `GameInputAction.Fire`     |
| `Pad Aim`                  | joystick button 4                                                          | `GameInputAction.Aim`      |
| `Pad Reload`               | joystick button 2                                                          | `GameInputAction.Reload`   |
| `Pad Interact`             | joystick button 0                                                          | `GameInputAction.Interact` |
| `Pad Jump`                 | joystick button 3                                                          | `GameInputAction.Jump`     |
| `Pad Sprint`               | joystick button 8                                                          | `GameInputAction.Sprint`   |
| `Submit`, `Cancel`         | `return`/`enter`/`space`/`joystick button 0`; `escape`/`joystick button 1` | `Confirm`, `Cancel`        |

Default keyboard/mouse bindings in `LegacyGameInput`: Fire — mouse button 0, Aim — mouse button 1, Reload — `R`, Interact — `E`/`F`, Jump — `Space`, Sprint — `LeftShift`, Confirm — `Return`/`KeypadEnter`, Cancel — `Escape`. Tests substitute `ILegacyInputSource` instead of hardware.

Existing projects (already on Input System or Both) keep their current input: no forced migration, only a separate explicit user task may convert them.

Third-party packs that depend on the new Input System are allowed in new projects only with a dedicated adapter over `IGameInput` and a provenance record (`GameDesign/decisions.md` + `GameDesign/asset-manifest.json`: package, version, license, adapter script). Editing `Assets/ThirdParty/**` in place is forbidden by default.

## 2. DI scopes: VContainer, exactly two scopes

The `unity-starter` GameKit ships the working card:

- `Assets/Game/GameKit/Runtime/ApplicationEntryPoint.cs` — single composition root, `[RuntimeInitializeOnLoadMethod(BeforeSceneLoad)]`, creates the always-alive `[ApplicationEntryPoint]` root with `ProjectLifetimeScope`.
- `Assets/Game/GameKit/Runtime/ProjectLifetimeScope.cs` — application-wide services (`Lifetime.Singleton`), registers `IGameInput` → `LegacyGameInput`.
- `Assets/Game/GameKit/Runtime/SceneLifetimeScope.cs` — per-scene services; `FindParent()` resolves `ProjectLifetimeScope`.
- `GameKit.Runtime.asmdef` references `VContainer`; `Packages/manifest.json` pins `jp.hadashikick.vcontainer` at v1.19.0.

Rules: mutable state only in scopes; no static state; single composition root; `ServiceLocator` and `FindObjectOfType` in gameplay are forbidden; registration by type via `IContainerBuilder`; configs are ScriptableObjects resolved via DI.

## 3. How to verify

```powershell
# bootstrap creates the project with legacy input, VContainer, Pad * axes and the GameKit input + DI files
node --test scripts/unity-game-pipeline/tests/bootstrap.test.mjs
```

For a bootstrapped project (live Editor):

- `ProjectSettings/ProjectSettings.asset` contains `activeInputHandler: 0`; `Packages/manifest.json` has no `com.unity.inputsystem` and has `jp.hadashikick.vcontainer`.
- `Assets/Game/GameKit/Tests/EditMode/GameInputTests.cs` passes in EditMode (Move clamp, Look sum, keyboard/mouse/gamepad mappings, invalid enum ignored).

## 4. DI audit checklist (any project)

1. VContainer present in `Packages/manifest.json`.
2. `ApplicationEntryPoint` exists and creates the root scope.
3. `ProjectLifetimeScope` and `SceneLifetimeScope` exist; `SceneLifetimeScope.FindParent()` returns the project scope.
4. No static mutable state, `ServiceLocator`, singleton MonoBehaviours or `FindObjectOfType` in gameplay code.
5. Dependencies arrive via constructors/`[Inject]`, registered in a scope.
6. `GameKit.Runtime.asmdef` references `VContainer` (if starter is adapted).

Record: audit results go to the project report; migration of an existing project is a separate task.
