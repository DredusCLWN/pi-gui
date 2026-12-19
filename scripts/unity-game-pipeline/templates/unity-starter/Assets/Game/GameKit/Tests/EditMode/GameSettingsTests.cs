using NUnit.Framework;
using GameKit;

namespace GameKitTests
{
    public sealed class GameSettingsTests
    {
        [Test]
        public void LowerMoveCountIsBetterOnlyWhenPositive()
        {
            Assert.IsTrue(GameSettings.IsBetterScore(5, 0));
            Assert.IsTrue(GameSettings.IsBetterScore(4, 5));
            Assert.IsFalse(GameSettings.IsBetterScore(5, 5));
            Assert.IsFalse(GameSettings.IsBetterScore(6, 5));
            Assert.IsFalse(GameSettings.IsBetterScore(0, 0));
        }
    }
}
