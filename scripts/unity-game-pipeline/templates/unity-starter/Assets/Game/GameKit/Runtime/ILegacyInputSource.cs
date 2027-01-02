using UnityEngine;

namespace GameKit
{
    /// <summary>Raw legacy Input Manager calls. Test seam: production uses UnityEngine.Input via UnityLegacyInputSource.</summary>
    public interface ILegacyInputSource
    {
        bool GetKey(KeyCode key);

        bool GetKeyDown(KeyCode key);

        bool GetKeyUp(KeyCode key);

        bool GetMouseButton(int button);

        bool GetMouseButtonDown(int button);

        bool GetMouseButtonUp(int button);

        bool GetButton(string buttonName);

        bool GetButtonDown(string buttonName);

        bool GetButtonUp(string buttonName);

        float GetAxisRaw(string axisName);

        Vector2 MousePosition { get; }
    }
}
