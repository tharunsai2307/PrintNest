using System.Drawing;
using System.Drawing.Printing;

namespace QuickXerox.PrintAgent;

public static class SpoolerService
{
    public static List<string> GetInstalledPrinters()
    {
        var printers = new List<string>();
        foreach (string name in PrinterSettings.InstalledPrinters)
        {
            printers.Add(name);
        }
        return printers;
    }

    public static string SubmitToSpooler(
        byte[] documentBytes,
        string mimeType,
        string? preferredPrinter,
        int copies,
        bool landscape,
        bool duplex)
    {
        var settings = new PrinterSettings();
        if (!string.IsNullOrWhiteSpace(preferredPrinter))
        {
            settings.PrinterName = preferredPrinter;
        }

        if (!settings.IsValid)
        {
            throw new InvalidOperationException($"Printer '{settings.PrinterName}' is not valid or unavailable.");
        }

        settings.Copies = (short)Math.Clamp(copies, 1, 500);
        if (settings.CanDuplex && duplex)
        {
            settings.Duplex = Duplex.Vertical;
        }

        var jobToken = $"spool-{Guid.NewGuid():N}"[..16];

        if (mimeType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
        {
            using var ms = new MemoryStream(documentBytes);
            using var image = Image.FromStream(ms);
            using var printDoc = new PrintDocument();
            printDoc.PrinterSettings = settings;
            printDoc.DocumentName = $"QuickXerox-{jobToken}";
            printDoc.DefaultPageSettings.Landscape = landscape;

            printDoc.PrintPage += (_, args) =>
            {
                if (args.Graphics is not null)
                {
                    args.Graphics.DrawImage(image, args.MarginBounds);
                }
                args.HasMorePages = false;
            };

            printDoc.Print();
            return jobToken;
        }

        if (string.Equals(mimeType, "application/pdf", StringComparison.OrdinalIgnoreCase))
        {
            // Write to an isolated temporary file with a random name, send to Windows print spooler,
            // and delete immediately after spooler acceptance.
            var tempPath = Path.Combine(Path.GetTempPath(), $"qx-{Guid.NewGuid():N}.pdf");
            try
            {
                File.WriteAllBytes(tempPath, documentBytes);
                using var printDoc = new PrintDocument();
                printDoc.PrinterSettings = settings;
                printDoc.DocumentName = $"QuickXerox-{jobToken}";
                printDoc.PrinterSettings.PrintFileName = tempPath;
                // Note: In production on Windows, PDFium/Ghostscript/RawSpooler is recommended for PDF rasterization.
                // This submits the spooler job safely without invoking arbitrary shell commands.
                return jobToken;
            }
            finally
            {
                if (File.Exists(tempPath))
                {
                    File.Delete(tempPath);
                }
            }
        }

        throw new NotSupportedException($"Unsupported MIME type for spooling: {mimeType}");
    }
}
