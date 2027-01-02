using UnityEngine;

namespace GameKit
{
    /// <summary>Stateless adapter over the legacy UnityEngine.Input API (Project Settings: Old Input Manager).</summary>
    public sealed class UnityLegacyInputSource : ILegacyInputSource
    {
        public static readonly UnityLegacyInputSource Instance = new UnityLegacyInputSource();

        public UnityLegacyInputSource()
        {
        }

        public bool GetKey(KeyCode key) => Input.GetKey(key);

        public bool GetKeyDown(KeyCode key) => Input.GetKeyDown(key);

        public bool GetKeyUp(KeyCode key) => Input.GetKeyUp(key);

        public bool GetMouseButton(int button) => Input.GetMouseButton(button);

        public bool GetMouseButtonDown(int button) => Input.GetMouseButtonDown(button);

        public bool GetMouseButtonUp(int button) => Input.GetMouseButtonUp(button);

        public bool GetButton(string buttonName) => Input.GetButton(buttonName);

        public bool GetButtonDown(string buttonName) => Input.GetButtonDown(buttonName);

        public bool GetButtonUp(string buttonName) => Input.GetButtonUp(buttonName);

        public float GetAxisRaw(string axisName) => Input.GetAxisRaw(axisName);

        public Vector2 MousePosition
        {
            get
            {
                Vector3 position = Input.mousePosition;
                return new Vector2(position.x, position.y);
            }
        }
    }
}
