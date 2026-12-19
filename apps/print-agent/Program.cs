using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

namespace QuickXerox.PrintAgent;

internal static class Program
{
    private static readonly HashSet<string> ProcessedJobIds = new();

    public static async Task Main(string[] args)
    {
        Console.WriteLine("QuickXerox Windows Print Agent v0.4.0");

        if (args.Contains("--configure", StringComparer.OrdinalIgnoreCase))
        {
            ConfigureInteractive();
            return;
        }

        var config = CredentialStore.Load();
        if (config is null)
        {
            Console.WriteLine("Agent not configured. Run with --configure to store shop credentials.");
            ConfigureInteractive();
            config = CredentialStore.Load() ?? throw new InvalidOperationException("Configuration failed.");
        }

        using var cts = new CancellationTokenSource();
        Console.CancelKeyPress += (_, e) =>
        {
            e.Cancel = true;
            cts.Cancel();
        };

        using var http = new HttpClient { BaseAddress = new Uri(config.ApiBaseUrl.TrimEnd('/') + "/") };
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", config.AgentToken);

        var heartbeatTask = RunHeartbeatLoopAsync(http, cts.Token);
        var wsTask = RunWebSocketLoopAsync(config, http, cts.Token);

        await Task.WhenAll(heartbeatTask, wsTask);
    }

    private static void ConfigureInteractive()
    {
        Console.Write("Enter QuickXerox API Base URL (e.g. https://api.quickxerox.in/api/v1): ");
        var apiUrl = Console.ReadLine()?.Trim() ?? "";
        Console.Write("Enter Shop Print Agent Credential (qx_agent_...): ");
        var token = Console.ReadLine()?.Trim() ?? "";

        if (string.IsNullOrWhiteSpace(apiUrl) || !token.StartsWith("qx_agent_"))
        {
            Console.WriteLine("Invalid API URL or agent credential.");
            return;
        }

        CredentialStore.Save(new AgentConfig(apiUrl, token));
        Console.WriteLine("Credentials encrypted with Windows DPAPI and saved.");
    }

    private static async Task RunHeartbeatLoopAsync(HttpClient http, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var printers = SpoolerService.GetInstalledPrinters();
                await http.PostAsJsonAsync(
                    "agent/heartbeat",
                    new { machine_name = Environment.MachineName, printers },
                    ct
                );
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                Console.WriteLine($"[Heartbeat] Warning: {ex.Message}");
            }

            await Task.Delay(TimeSpan.FromSeconds(30), ct);
        }
    }

    private static async Task RunWebSocketLoopAsync(AgentConfig config, HttpClient http, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                await PollAndProcessJobsAsync(http, ct);

                using var ws = new ClientWebSocket();
                ws.Options.SetRequestHeader("Authorization", $"Bearer {config.AgentToken}");
                var wsUrl = config.ApiBaseUrl.TrimEnd('/').Replace("http://", "ws://").Replace("https://", "wss://") + "/ws/agent";
                await ws.ConnectAsync(new Uri(wsUrl), ct);
                Console.WriteLine("[WebSocket] Connected to QuickXerox backend.");

                var buffer = new byte[4096];
                while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
                {
                    var result = await ws.ReceiveAsync(buffer, ct);
                    if (result.MessageType == WebSocketMessageType.Close) break;
                    await PollAndProcessJobsAsync(http, ct);
                }
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                Console.WriteLine($"[WebSocket] Disconnected ({ex.Message}). Reconnecting in 5s...");
                await Task.Delay(TimeSpan.FromSeconds(5), ct);
            }
        }
    }

    private static async Task PollAndProcessJobsAsync(HttpClient http, CancellationToken ct)
    {
        var resp = await http.GetAsync("agent/jobs", ct);
        if (!resp.IsSuccessStatusCode) return;

        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
        if (!doc.RootElement.TryGetProperty("data", out var data) ||
            !data.TryGetProperty("jobs", out var jobs))
        {
            return;
        }

        foreach (var job in jobs.EnumerateArray())
        {
            var jobId = job.GetProperty("id").GetString() ?? "";
            if (string.IsNullOrEmpty(jobId) || ProcessedJobIds.Contains(jobId)) continue;

            try
            {
                await http.PostAsJsonAsync($"agent/jobs/{jobId}/status", new { status = "AGENT_RECEIVED" }, ct);

                var dlResp = await http.GetAsync($"agent/jobs/{jobId}/download", ct);
                dlResp.EnsureSuccessStatusCode();
                using var dlDoc = JsonDocument.Parse(await dlResp.Content.ReadAsStringAsync(ct));
                var dlData = dlDoc.RootElement.GetProperty("data");
                var signedUrl = dlData.GetProperty("download_url").GetString() ?? "";
                var mimeType = dlData.GetProperty("mime_type").GetString() ?? "application/pdf";

                using var dlClient = new HttpClient();
                var fileBytes = await dlClient.GetByteArrayAsync(signedUrl, ct);

                var item = job.GetProperty("order_items");
                var copies = item.GetProperty("copies").GetInt32();
                var landscape = string.Equals(item.GetProperty("orientation").GetString(), "LANDSCAPE", StringComparison.OrdinalIgnoreCase);
                var duplex = string.Equals(item.GetProperty("sidedness").GetString(), "DOUBLE_SIDED", StringComparison.OrdinalIgnoreCase);
                var printerName = job.TryGetProperty("printer_name", out var pn) && pn.ValueKind == JsonValueKind.String
                    ? pn.GetString()
                    : null;

                var spoolId = SpoolerService.SubmitToSpooler(fileBytes, mimeType, printerName, copies, landscape, duplex);
                ProcessedJobIds.Add(jobId);

                await http.PostAsJsonAsync($"agent/jobs/{jobId}/status", new
                {
                    status = "SUBMITTED_TO_SPOOLER",
                    printer_name = printerName ?? "Default",
                    spooler_job_id = spoolId,
                }, ct);
            }
            catch (Exception ex)
            {
                await http.PostAsJsonAsync($"agent/jobs/{jobId}/status", new
                {
                    status = "FAILED",
                    error_message = ex.Message,
                }, ct);
            }
        }
    }
}
