using VContainer;
using VContainer.Unity;

namespace GameKit
{
    /// <summary>
    /// Application-wide services, owned by ApplicationEntryPoint and alive for the whole play session.
    /// Register services here; UI panels and disableable objects must not own shared state.
    /// </summary>
    public sealed class ProjectLifetimeScope : LifetimeScope
    {
        protected override void Configure(IContainerBuilder builder)
        {
            builder.Register<IGameInput>(_ => new LegacyGameInput(), Lifetime.Singleton);
        }
    }
}
