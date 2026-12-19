using UnityEngine;

namespace GameKit
{
    public sealed class GameSettings
    {
        public const string SoundKey = "game.sound";

        public bool SoundEnabled { get; private set; }

        public GameSettings()
        {
            SoundEnabled = PlayerPrefs.GetInt(SoundKey, 1) == 1;
        }

        public void SetSound(bool enabled)
        {
            SoundEnabled = enabled;
            PlayerPrefs.SetInt(SoundKey, enabled ? 1 : 0);
            PlayerPrefs.Save();
        }

        public bool ToggleSound()
        {
            SetSound(!SoundEnabled);
            return SoundEnabled;
        }

        public static int LoadBest(string key)
        {
            return PlayerPrefs.GetInt(key, 0);
        }

        public static bool IsBetterScore(int score, int currentBest)
        {
            return score > 0 && (currentBest <= 0 || score < currentBest);
        }

        public static bool SaveBest(string key, int score)
        {
            if (!IsBetterScore(score, LoadBest(key))) return false;
            PlayerPrefs.SetInt(key, score);
            PlayerPrefs.Save();
            return true;
        }
    }
}
