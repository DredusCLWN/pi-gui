using UnityEngine;

namespace GameKit
{
    /// <summary>
    /// Engine-facing input contract for gameplay. Implementations read the legacy Input Manager
    /// (activeInputHandler: 0) and never the new Input System. Properties allocate nothing per frame.
    /// </summary>
    public interface IGameInput
    {
        /// <summary>Movement axis: WASD/arrows and the left stick via InputManager "Horizontal"/"Vertical", magnitude clamped to 1.</summary>
        Vector2 Move { get; }

        /// <summary>Look delta for camera rotation: mouse delta plus the right stick via "Mouse X/Y" and "Pad Look X/Y".</summary>
        Vector2 Look { get; }

        Vector2 PointerPosition { get; }

        bool IsHeld(GameInputAction action);

        bool WasPressed(GameInputAction action);

        bool WasReleased(GameInputAction action);
    }
}
