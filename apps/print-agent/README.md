# QuickXerox Windows Desktop Print Agent

A lightweight C# / .NET 8 Windows service/console agent that connects a shop's Windows PC to QuickXerox via an outbound authenticated WebSocket + HTTPS connection.

## Security Model

- Uses a revocable, shop-scoped credential (`qx_agent_...`) generated from the Owner Dashboard (`/owner/printers`).
- Credentials are encrypted locally using Windows DPAPI (`ProtectedData`, `CurrentUser` scope).
- Never exposes an inbound printer port or accepts shell commands/arbitrary file paths.
- Downloads customer documents via short-lived (60s) signed URLs and deletes temporary files immediately after Windows spooler submission.

## Setup & Build (Windows with .NET 8 SDK)

```powershell
cd apps/print-agent
dotnet build -c Release
dotnet run -- --configure
dotnet run
```
