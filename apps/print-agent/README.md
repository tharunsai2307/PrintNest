# QuickXerox Windows Desktop Print Agent

A C# / .NET 8 Windows print agent that connects a print shop's Windows PC to QuickXerox via an outbound authenticated WebSocket + HTTPS connection.

## Features & Security

- **Real PDF & Image Spooling:** Renders PDFs via `PdfiumViewer` and images via `System.Drawing.Common` directly to the Windows Print Spooler, applying copies, paper size, orientation, color/monochrome, duplex, and page ranges.
- **At-Most-Once Persistent Idempotency:** Stores processed/uncertain job states locally in `%LocalApplicationData%\QuickXerox\PrintAgent\job-state.json` so restarts never cause duplicate printing. Reprints require explicit owner action from the dashboard.
- **DPAPI Credential Storage:** Encrypts the revocable `qx_agent_...` credential using Windows `ProtectedData` (`CurrentUser` scope).
- **Production Transport:** Always use `https://` API base URLs (which automatically use `wss://` for WebSocket connections) in production.

## Installation & Setup (Windows with .NET 8 SDK)

```powershell
cd apps/print-agent
dotnet restore
dotnet build -c Release
dotnet run -c Release -- --configure
dotnet run -c Release
```
