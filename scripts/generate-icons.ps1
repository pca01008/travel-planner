# Reproduce each trip's geometric SVG mark as PNGs without third-party dependencies.
Add-Type -AssemblyName System.Drawing

function Write-CanyonIcon {
  param($Graphics, $Mark, [int]$IconSize)
  $Graphics.Clear([Drawing.ColorTranslator]::FromHtml($Mark.rect.fill))
  $Graphics.ScaleTransform($IconSize / 100.0, $IconSize / 100.0)
  foreach ($shape in @($Mark.circle) + $Mark.polygon) {
    $brush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($shape.fill))
    try {
      if ($shape.LocalName -eq 'circle') {
        $radius = [single]$shape.r
        $Graphics.FillEllipse($brush, [single]$shape.cx - $radius, [single]$shape.cy - $radius, 2 * $radius, 2 * $radius)
      } else {
        $points = foreach ($pair in $shape.points.Split(' ')) {
          $x, $y = $pair.Split(',')
          [Drawing.PointF]::new($x, $y)
        }
        $Graphics.FillPolygon($brush, [Drawing.PointF[]]$points)
      }
    } finally { $brush.Dispose() }
  }
}

$trips = @(
  @{ Slug = 'us-west-2027'; Canyon = $true },
  @{ Slug = 'bali-2027'; Background = '#133128'; Accent = '#e78b64'; Peak = '#f4f6f1' }
)
foreach ($trip in $trips) {
  $iconDirectory = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "../src/trips/$($trip.Slug)/icons"))
  New-Item -ItemType Directory -Force $iconDirectory | Out-Null
  $mark = if ($trip.Canyon) { ([xml](Get-Content -Raw -LiteralPath (Join-Path $iconDirectory 'icon.svg'))).svg }
  foreach ($iconSize in @(180, 192, 512)) {
    $bitmap = [Drawing.Bitmap]::new($iconSize, $iconSize)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    $accent = $peak = $line = $null
    try {
      $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
      if ($mark) {
        Write-CanyonIcon $graphics $mark $iconSize
      } else {
        $accent = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($trip.Accent))
        $peak = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($trip.Peak))
        $line = [Drawing.Pen]::new($accent, 14)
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
      }
      $filename = if ($iconSize -eq 180) { 'apple-touch-icon.png' } else { "icon-$iconSize.png" }
      $bitmap.Save((Join-Path $iconDirectory $filename), [Drawing.Imaging.ImageFormat]::Png)
    } finally {
      foreach ($drawing in @($line, $peak, $accent, $graphics, $bitmap)) {
        if ($drawing) { $drawing.Dispose() }
      }
    }
  }
}
