using UnityEngine;
using VContainer;
using VContainer.Unity;

namespace GameKit
{
    /// <summary>
    /// Per-scene services. Put it on a root GameObject of the scene; the parent is ProjectLifetimeScope,
    /// created by ApplicationEntryPoint before the scene loads. Register scene Views/Presenters here.
    /// </summary>
    public sealed class SceneLifetimeScope : LifetimeScope
    {
        protected override LifetimeScope FindParent()
        {
            return FindAnyObjectByType<ProjectLifetimeScope>();
        }

        protected override void Configure(IContainerBuilder builder)
        {
            // Scene-bound services (views, presenters, scene controllers) belong here.
        }
    }
}
