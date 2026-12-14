# Reproduce each trip's geometric SVG mark as PNGs without third-party dependencies.
Add-Type -AssemblyName System.Drawing
$trips = @(
  @{ Slug = 'us-west-2027'; Background = '#142b3d'; Accent = '#e6a15c'; Peak = '#f7f3eb' },
  @{ Slug = 'bali-2027'; Background = '#133128'; Accent = '#e78b64'; Peak = '#f4f6f1' }
)
foreach ($trip in $trips) {
  $iconDirectory = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "../src/trips/$($trip.Slug)/icons"))
  New-Item -ItemType Directory -Force $iconDirectory | Out-Null
  foreach ($iconSize in @(180, 192, 512)) {
    $bitmap = [Drawing.Bitmap]::new($iconSize, $iconSize)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    $accent = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($trip.Accent))
    $peak = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($trip.Peak))
    $line = [Drawing.Pen]::new($accent, 14)
    try {
      $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
      $graphics.Clear([Drawing.ColorTranslator]::FromHtml($trip.Background))
      $graphics.ScaleTransform($iconSize / 512.0, $iconSize / 512.0)
      $graphics.FillEllipse($accent, 274, 142, 96, 96)
      $graphics.FillPolygon($peak, [Drawing.PointF[]]@(
        [Drawing.PointF]::new(102,326), [Drawing.PointF]::new(203,170),
        [Drawing.PointF]::new(269,273), [Drawing.PointF]::new(307,223), [Drawing.PointF]::new(410,326)))
      $graphics.FillPolygon($accent, [Drawing.PointF[]]@(
        [Drawing.PointF]::new(203,170), [Drawing.PointF]::new(171,220),
        [Drawing.PointF]::new(203,208), [Drawing.PointF]::new(235,220)))
      $line.StartCap = $line.EndCap = [Drawing.Drawing2D.LineCap]::Round
      $graphics.DrawLine($line, 119, 359, 393, 359)
      $filename = if ($iconSize -eq 180) { 'apple-touch-icon.png' } else { "icon-$iconSize.png" }
      $bitmap.Save((Join-Path $iconDirectory $filename), [Drawing.Imaging.ImageFormat]::Png)
    } finally {
      $line.Dispose(); $peak.Dispose(); $accent.Dispose(); $graphics.Dispose(); $bitmap.Dispose()
    }
  }
}
