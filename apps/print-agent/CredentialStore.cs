using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace QuickXerox.PrintAgent;

public sealed record AgentConfig(string ApiBaseUrl, string AgentToken);

public static class CredentialStore
{
    private static readonly string ConfigDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "QuickXerox",
        "PrintAgent"
    );

    private static readonly string ConfigPath = Path.Combine(ConfigDir, "agent.dpapi");

    public static void Save(AgentConfig config)
    {
        Directory.CreateDirectory(ConfigDir);
        var json = JsonSerializer.Serialize(config);
        var plaintext = Encoding.UTF8.GetBytes(json);
        var encrypted = ProtectedData.Protect(plaintext, null, DataProtectionScope.CurrentUser);
        File.WriteAllBytes(ConfigPath, encrypted);
    }

    public static AgentConfig? Load()
    {
        if (!File.Exists(ConfigPath))
        {
            return null;
        }

        var encrypted = File.ReadAllBytes(ConfigPath);
        var plaintext = ProtectedData.Unprotect(encrypted, null, DataProtectionScope.CurrentUser);
        var json = Encoding.UTF8.GetString(plaintext);
        return JsonSerializer.Deserialize<AgentConfig>(json);
    }
}
