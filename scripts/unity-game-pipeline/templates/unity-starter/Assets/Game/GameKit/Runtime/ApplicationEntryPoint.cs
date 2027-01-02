using UnityEngine;

namespace GameKit
{
    /// <summary>
    /// The single composition root of the stack. Creates an always-alive root GameObject before the first scene
    /// loads, so ProjectLifetimeScope exists for every scene. Do not add a second bootstrap singleton.
    /// </summary>
    public sealed class ApplicationEntryPoint : MonoBehaviour
    {
        private const string RootName = "[ApplicationEntryPoint]";

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        private static void Bootstrap()
        {
            var root = new GameObject(RootName);
            root.SetActive(false);
            root.AddComponent<ApplicationEntryPoint>();
            root.AddComponent<ProjectLifetimeScope>();
            root.SetActive(true);
        }

        private void Awake()
        {
            DontDestroyOnLoad(gameObject);
        }
    }
}
