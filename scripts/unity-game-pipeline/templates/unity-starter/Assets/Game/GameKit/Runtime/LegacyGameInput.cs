using System;
using UnityEngine;

namespace GameKit
{
    /// <summary>
    /// Probe adapter for the legacy Input Manager stack (activeInputHandler: 0): keyboard + mouse,
    /// plus gamepad through the named "Pad *" axes/buttons in ProjectSettings/InputManager.asset.
    /// This is the single place where raw input names live for gameplay; do not call Input.GetKey outside it.
    /// </summary>
    public sealed class LegacyGameInput : IGameInput
    {
        public const int ActionCount = 8;

        public const string MoveAxisX = "Horizontal";
        public const string MoveAxisY = "Vertical";
        public const string MouseAxisX = "Mouse X";
        public const string MouseAxisY = "Mouse Y";
        public const string PadLookAxisX = "Pad Look X";
        public const string PadLookAxisY = "Pad Look Y";

        public const string PadFireButton = "Pad Fire";
        public const string PadAimButton = "Pad Aim";
        public const string PadReloadButton = "Pad Reload";
        public const string PadInteractButton = "Pad Interact";
        public const string PadJumpButton = "Pad Jump";
        public const string PadSprintButton = "Pad Sprint";
        public const string PadConfirmButton = "Submit";
        public const string PadCancelButton = "Cancel";

        private static readonly KeyCode[][] Keys =
        {
            Array.Empty<KeyCode>(),                                         // Fire (mouse)
            Array.Empty<KeyCode>(),                                         // Aim (mouse)
            new[] { KeyCode.R },                                            // Reload
            new[] { KeyCode.E, KeyCode.F },                                 // Interact
            new[] { KeyCode.Space },                                        // Jump
            new[] { KeyCode.LeftShift },                                    // Sprint
            new[] { KeyCode.Return, KeyCode.KeypadEnter },                  // Confirm
            new[] { KeyCode.Escape },                                       // Cancel
        };

        private static readonly int[][] MouseButtons =
        {
            new[] { 0 },                                                    // Fire: left button
            new[] { 1 },                                                    // Aim: right button
            Array.Empty<int>(),
            Array.Empty<int>(),
            Array.Empty<int>(),
            Array.Empty<int>(),
            Array.Empty<int>(),
            Array.Empty<int>(),
        };

        private static readonly string[][] Buttons =
        {
            new[] { PadFireButton },
            new[] { PadAimButton },
            new[] { PadReloadButton },
            new[] { PadInteractButton },
            new[] { PadJumpButton },
            new[] { PadSprintButton },
            new[] { PadConfirmButton },
            new[] { PadCancelButton },
        };

        private readonly ILegacyInputSource source;

        public LegacyGameInput() : this(UnityLegacyInputSource.Instance)
        {
        }

        public LegacyGameInput(ILegacyInputSource source)
        {
            this.source = source ?? throw new ArgumentNullException(nameof(source));
        }

        public Vector2 Move
        {
            get
            {
                var move = new Vector2(
                    source.GetAxisRaw(MoveAxisX),
                    source.GetAxisRaw(MoveAxisY));
                return move.sqrMagnitude > 1f ? move.normalized : move;
            }
        }

        public Vector2 Look
        {
            get
            {
                var look = new Vector2(
                    source.GetAxisRaw(MouseAxisX) + source.GetAxisRaw(PadLookAxisX),
                    source.GetAxisRaw(MouseAxisY) + source.GetAxisRaw(PadLookAxisY));
                return look;
            }
        }

        public Vector2 PointerPosition => source.MousePosition;

        public bool IsHeld(GameInputAction action)
        {
            int index = (int)action;
            if ((uint)index >= ActionCount) return false;

            KeyCode[] keys = Keys[index];
            for (int i = 0; i < keys.Length; i++)
            {
                if (source.GetKey(keys[i])) return true;
            }

            int[] mice = MouseButtons[index];
            for (int i = 0; i < mice.Length; i++)
            {
                if (source.GetMouseButton(mice[i])) return true;
            }

            string[] buttons = Buttons[index];
            for (int i = 0; i < buttons.Length; i++)
            {
                if (source.GetButton(buttons[i])) return true;
            }

            return false;
        }

        public bool WasPressed(GameInputAction action)
        {
            int index = (int)action;
            if ((uint)index >= ActionCount) return false;

            KeyCode[] keys = Keys[index];
            for (int i = 0; i < keys.Length; i++)
            {
                if (source.GetKeyDown(keys[i])) return true;
            }

            int[] mice = MouseButtons[index];
            for (int i = 0; i < mice.Length; i++)
            {
                if (source.GetMouseButtonDown(mice[i])) return true;
            }

            string[] buttons = Buttons[index];
            for (int i = 0; i < buttons.Length; i++)
            {
                if (source.GetButtonDown(buttons[i])) return true;
            }

            return false;
        }

        public bool WasReleased(GameInputAction action)
        {
            int index = (int)action;
            if ((uint)index >= ActionCount) return false;

            KeyCode[] keys = Keys[index];
            for (int i = 0; i < keys.Length; i++)
            {
                if (source.GetKeyUp(keys[i])) return true;
            }

            int[] mice = MouseButtons[index];
            for (int i = 0; i < mice.Length; i++)
            {
                if (source.GetMouseButtonUp(mice[i])) return true;
            }

            string[] buttons = Buttons[index];
            for (int i = 0; i < buttons.Length; i++)
            {
                if (source.GetButtonUp(buttons[i])) return true;
            }

            return false;
        }
    }
}
