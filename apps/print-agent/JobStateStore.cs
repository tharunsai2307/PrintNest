using System.Text.Json;

namespace QuickXerox.PrintAgent;

public enum LocalJobState
{
    Received,
    Submitting,
    Uncertain,
    Submitted,
    Failed
}

public sealed record PersistedJobRecord(
    string JobId,
    LocalJobState State,
    string? SpoolerJobId,
    DateTimeOffset UpdatedAt,
    string? Note
);

public sealed class JobStateStore
{
    private static readonly string StatePath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "QuickXerox",
        "PrintAgent",
        "job-state.json"
    );

    private readonly object _lock = new();
    private Dictionary<string, PersistedJobRecord> _jobs;

    public JobStateStore()
    {
        _jobs = LoadInternal();
    }

    public bool ShouldSkipAutomaticPrint(string jobId, out PersistedJobRecord? existing)
    {
        lock (_lock)
        {
            if (_jobs.TryGetValue(jobId, out existing))
            {
                // At-most-once safety: never auto-reprint Submitted, Submitting, or Uncertain jobs
                return existing.State is LocalJobState.Submitted
                    or LocalJobState.Submitting
                    or LocalJobState.Uncertain;
            }
            return false;
        }
    }

    public void SetState(string jobId, LocalJobState state, string? spoolerJobId = null, string? note = null)
    {
        lock (_lock)
        {
            _jobs[jobId] = new PersistedJobRecord(jobId, state, spoolerJobId, DateTimeOffset.UtcNow, note);
            SaveInternal();
        }
    }

    private static Dictionary<string, PersistedJobRecord> LoadInternal()
    {
        if (!File.Exists(StatePath)) return new Dictionary<string, PersistedJobRecord>();
        try
        {
            var json = File.ReadAllText(StatePath);
            return JsonSerializer.Deserialize<Dictionary<string, PersistedJobRecord>>(json)
                ?? new Dictionary<string, PersistedJobRecord>();
        }
        catch
        {
            return new Dictionary<string, PersistedJobRecord>();
        }
    }

    private void SaveInternal()
    {
        var dir = Path.GetDirectoryName(StatePath)!;
        Directory.CreateDirectory(dir);
        var tmp = StatePath + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(_jobs));
        File.Move(tmp, StatePath, overwrite: true);
    }
}
