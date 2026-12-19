using System.Drawing;
using System.Drawing.Printing;
using PdfiumViewer;

namespace QuickXerox.PrintAgent;

public sealed record SpoolResult(string SpoolerJobId, List<string> CapabilityWarnings);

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

    public static SpoolResult SubmitToSpooler(
        byte[] documentBytes,
        string mimeType,
        string? preferredPrinter,
        int copies,
        string paperSize,
        bool color,
        bool landscape,
        bool duplex,
        string pageSelection)
    {
        var warnings = new List<string>();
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

        if (duplex)
        {
            if (settings.CanDuplex)
            {
                settings.Duplex = Duplex.Vertical;
            }
            else
            {
                warnings.Add("Selected printer does not support hardware duplex; printed single-sided.");
            }
        }
        else
        {
            settings.Duplex = Duplex.Simplex;
        }

        if (color && !settings.SupportsColor)
        {
            warnings.Add("Selected printer does not support color; printed in monochrome.");
        }
        settings.DefaultPageSettings.Color = color && settings.SupportsColor;
        settings.DefaultPageSettings.Landscape = landscape;

        // Apply paper size if supported by printer
        var targetKind = paperSize.ToUpperInvariant() switch
        {
            "A3" => PaperKind.A3,
            "LEGAL" => PaperKind.Legal,
            "LETTER" => PaperKind.Letter,
            _ => PaperKind.A4
        };
        var matchedPaper = settings.PaperSizes.Cast<PaperSize>().FirstOrDefault(p => p.Kind == targetKind);
        if (matchedPaper is not null)
        {
            settings.DefaultPageSettings.PaperSize = matchedPaper;
        }
        else
        {
            warnings.Add($"Paper size '{paperSize}' not reported by printer driver; used printer default.");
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
            printDoc.DefaultPageSettings.Color = settings.DefaultPageSettings.Color;
            printDoc.DefaultPageSettings.PaperSize = settings.DefaultPageSettings.PaperSize;

            printDoc.PrintPage += (_, args) =>
            {
                if (args.Graphics is not null)
                {
                    args.Graphics.DrawImage(image, args.MarginBounds);
                }
                args.HasMorePages = false;
            };

            printDoc.Print();
            return new SpoolResult(jobToken, warnings);
        }

        if (string.Equals(mimeType, "application/pdf", StringComparison.OrdinalIgnoreCase))
        {
            using var ms = new MemoryStream(documentBytes);
            using var pdfDoc = PdfDocument.Load(ms);
            var selectedPages = ParseSelectedPages(pageSelection, pdfDoc.PageCount);

            if (selectedPages.Count == pdfDoc.PageCount)
            {
                using var printDoc = pdfDoc.CreatePrintDocument();
                printDoc.PrinterSettings = settings;
                printDoc.DocumentName = $"QuickXerox-{jobToken}";
                printDoc.DefaultPageSettings.Landscape = landscape;
                printDoc.DefaultPageSettings.Color = settings.DefaultPageSettings.Color;
                printDoc.DefaultPageSettings.PaperSize = settings.DefaultPageSettings.PaperSize;
                printDoc.PrintController = new StandardPrintController();
                printDoc.Print();
            }
            else
            {
                // Render only the customer-selected page numbers via PdfiumViewer
                int index = 0;
                using var printDoc = new PrintDocument();
                printDoc.PrinterSettings = settings;
                printDoc.DocumentName = $"QuickXerox-{jobToken}";
                printDoc.DefaultPageSettings.Landscape = landscape;
                printDoc.DefaultPageSettings.Color = settings.DefaultPageSettings.Color;
                printDoc.DefaultPageSettings.PaperSize = settings.DefaultPageSettings.PaperSize;
                printDoc.PrintController = new StandardPrintController();

                printDoc.PrintPage += (_, args) =>
                {
                    if (index < selectedPages.Count && args.Graphics is not null)
                    {
                        var pageIndexZeroBased = selectedPages[index] - 1;
                        pdfDoc.Render(pageIndexZeroBased, args.Graphics, args.Graphics.DpiX, args.Graphics.DpiY, args.MarginBounds, PdfRenderFlags.ForPrinting);
                        index++;
                    }
                    args.HasMorePages = index < selectedPages.Count;
                };

                printDoc.Print();
            }

            return new SpoolResult(jobToken, warnings);
        }

        throw new NotSupportedException($"Unsupported MIME type for spooling: {mimeType}");
    }

    private static List<int> ParseSelectedPages(string range, int totalPages)
    {
        if (string.IsNullOrWhiteSpace(range) || range.Trim().Equals("ALL", StringComparison.OrdinalIgnoreCase))
        {
            return Enumerable.Range(1, totalPages).ToList();
        }

        var pages = new SortedSet<int>();
        foreach (var part in range.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (int.TryParse(part, out var single) && single >= 1 && single <= totalPages)
            {
                pages.Add(single);
            }
            else if (part.Contains('-'))
            {
                var bounds = part.Split('-', 2);
                if (int.TryParse(bounds[0], out var s) && int.TryParse(bounds[1], out var e) && s >= 1 && e <= totalPages && s <= e)
                {
                    for (int p = s; p <= e; p++) pages.Add(p);
                }
            }
        }

        return pages.Count > 0 ? pages.ToList() : Enumerable.Range(1, totalPages).ToList();
    }
}
