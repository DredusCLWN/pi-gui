using System;
using System.Reflection;
using UnityEditor;
using UnityEditor.Build;
using UnityEngine;
using UnityEngine.Rendering;

namespace GameKit.EditorTools
{
    /// <summary>
    /// Applies the PIGUI Unity stack settings (WebGL build + GC + input mode).
    /// Idempotent — safe to run repeatedly from Tools/Stack/Apply Stack Settings.
    /// </summary>
    public static class StackSetup
    {
        [MenuItem("Tools/Stack/Apply Stack Settings")]
        public static void Apply()
        {
            // WebGL compression / caching
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Brotli;
            PlayerSettings.WebGL.decompressionFallback = false;
            PlayerSettings.WebGL.dataCaching = true;

            // WebGL 2 only (OpenGLES3)
            PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.WebGL, false);
            PlayerSettings.SetGraphicsAPIs(BuildTarget.WebGL, new[] { GraphicsDeviceType.OpenGLES3 });

            // Stripping / GC / exceptions
            PlayerSettings.SetManagedStrippingLevel(NamedBuildTarget.WebGL, ManagedStrippingLevel.High);
            PlayerSettings.gcIncremental = true;
            PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.ExplicitlyThrownExceptionsOnly;

            // Memory: wasm heap never returns to browser → linear growth + cap
            PlayerSettings.WebGL.initialMemorySize = 256;
            PlayerSettings.WebGL.memoryGrowthMode = WebGLMemoryGrowthMode.Linear;
            PlayerSettings.WebGL.maximumMemorySize = 2048;

            // Input: legacy Input Manager only (stack rule for new projects; see agent-stack.md "Ввод").
            SetActiveInputHandler(0);

            // ETC2 texture compression for WebGL
            TrySetWebGLTextureCompression("ETC2");

            Time.fixedDeltaTime = 0.02f;

            AssetDatabase.SaveAssets();
            Debug.Log("[StackSetup] WebGL stack settings applied.");
        }

        private static void SetActiveInputHandler(int value)
        {
            var so = new SerializedObject(Unsupported.GetSerializedAssetInterfaceSingleton("PlayerSettings"));
            var prop = so.FindProperty("activeInputHandler");
            if (prop == null)
            {
                Debug.LogWarning("[StackSetup] activeInputHandler property not found.");
                return;
            }
            prop.intValue = value;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        private static void TrySetWebGLTextureCompression(string formatName)
        {
            var method = typeof(PlayerSettings).GetMethod("SetTextureCompressionFormat",
                BindingFlags.Static | BindingFlags.Public);
            if (method == null)
            {
                Debug.LogWarning("[StackSetup] SetTextureCompressionFormat API not found — set WebGL ETC2 manually.");
                return;
            }

            var enumType = method.GetParameters()[1].ParameterType;
            object format;
            try { format = Enum.Parse(enumType, formatName); }
            catch
            {
                try { format = Enum.Parse(enumType, formatName + "_RGBA8"); }
                catch
                {
                    Debug.LogWarning($"[StackSetup] TextureCompressionFormat.{formatName} not found in {enumType.Name}.");
                    return;
                }
            }

            method.Invoke(null, new object[] { NamedBuildTarget.WebGL, format });
        }
    }
}
