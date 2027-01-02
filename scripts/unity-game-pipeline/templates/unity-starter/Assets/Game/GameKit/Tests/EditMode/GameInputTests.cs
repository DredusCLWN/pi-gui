using System.Collections.Generic;
using NUnit.Framework;
using UnityEngine;

namespace GameKit.Tests
{
    /// <summary>EditMode checks for the legacy input adapter: mapping, clamping and the test seam.</summary>
    public sealed class GameInputTests
    {
        private sealed class FakeSource : ILegacyInputSource
        {
            public readonly HashSet<KeyCode> Held = new HashSet<KeyCode>();
            public readonly HashSet<KeyCode> Pressed = new HashSet<KeyCode>();
            public readonly HashSet<KeyCode> Released = new HashSet<KeyCode>();
            public readonly HashSet<int> MouseHeld = new HashSet<int>();
            public readonly HashSet<int> MousePressed = new HashSet<int>();
            public readonly HashSet<int> MouseReleased = new HashSet<int>();
            public readonly HashSet<string> ButtonsHeld = new HashSet<string>();
            public readonly HashSet<string> ButtonsPressed = new HashSet<string>();
            public readonly HashSet<string> ButtonsReleased = new HashSet<string>();
            public readonly Dictionary<string, float> Axes = new Dictionary<string, float>();
            public Vector2 Pointer;

            public bool GetKey(KeyCode key) => Held.Contains(key);
            public bool GetKeyDown(KeyCode key) => Pressed.Contains(key);
            public bool GetKeyUp(KeyCode key) => Released.Contains(key);
            public bool GetMouseButton(int button) => MouseHeld.Contains(button);
            public bool GetMouseButtonDown(int button) => MousePressed.Contains(button);
            public bool GetMouseButtonUp(int button) => MouseReleased.Contains(button);
            public bool GetButton(string buttonName) => ButtonsHeld.Contains(buttonName);
            public bool GetButtonDown(string buttonName) => ButtonsPressed.Contains(buttonName);
            public bool GetButtonUp(string buttonName) => ButtonsReleased.Contains(buttonName);
            public float GetAxisRaw(string axisName) => Axes.TryGetValue(axisName, out float value) ? value : 0f;
            public Vector2 MousePosition => Pointer;
        }

        [Test]
        public void Move_ClampsDiagonalToUnitLength()
        {
            var source = new FakeSource();
            source.Axes[LegacyGameInput.MoveAxisX] = 1f;
            source.Axes[LegacyGameInput.MoveAxisY] = 1f;
            var input = new LegacyGameInput(source);

            Vector2 move = input.Move;

            Assert.AreEqual(1f, move.magnitude, 0.0001f, "diagonal move is clamped to 1");
            Assert.Greater(move.x, 0f);
            Assert.Greater(move.y, 0f);
        }

        [Test]
        public void Look_SumsMouseAndRightStickAxes()
        {
            var source = new FakeSource();
            source.Axes[LegacyGameInput.MouseAxisX] = 2f;
            source.Axes[LegacyGameInput.MouseAxisY] = -1f;
            source.Axes[LegacyGameInput.PadLookAxisX] = 0.5f;
            source.Axes[LegacyGameInput.PadLookAxisY] = 0.25f;
            var input = new LegacyGameInput(source);

            Assert.AreEqual(new Vector2(2.5f, -0.75f), input.Look);
        }

        [Test]
        public void Actions_CombineKeyboardMouseAndGamepadBindings()
        {
            var source = new FakeSource();
            var input = new LegacyGameInput(source);

            source.Held.Add(KeyCode.R);
            source.MousePressed.Add(0);
            source.ButtonsHeld.Add(LegacyGameInput.PadFireButton);
            source.ButtonsPressed.Add(LegacyGameInput.PadCancelButton);
            source.Released.Add(KeyCode.LeftShift);

            Assert.IsTrue(input.IsHeld(GameInputAction.Reload), "R is reload");
            Assert.IsTrue(input.WasPressed(GameInputAction.Fire), "left mouse fires");
            Assert.IsTrue(input.IsHeld(GameInputAction.Fire), "Pad Fire also fires");
            Assert.IsTrue(input.WasPressed(GameInputAction.Fire), "Pad Fire down also fires");
            Assert.IsTrue(input.WasPressed(GameInputAction.Cancel), "Cancel button is cancel");
            Assert.IsTrue(input.WasReleased(GameInputAction.Sprint), "left shift release is sprint release");
            Assert.IsFalse(input.IsHeld(GameInputAction.Jump), "unbound jump is not held");
        }

        [Test]
        public void InvalidActionEnumValue_IsIgnored()
        {
            var input = new LegacyGameInput(new FakeSource());

            Assert.IsFalse(input.IsHeld((GameInputAction)999));
            Assert.IsFalse(input.WasPressed((GameInputAction)(-1)));
            Assert.IsFalse(input.WasReleased((GameInputAction)999));
        }
    }
}
