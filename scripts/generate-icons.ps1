# Rasterize the flat, 100-unit canyon mark directly from the SVG on Windows.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$iconDirectory = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../icons'))
$mark = ([xml](Get-Content -Raw -LiteralPath (Join-Path $iconDirectory 'icon.svg'))).svg
foreach ($iconSize in @(180, 192, 512)) {
  $bitmap = [Drawing.Bitmap]::new($iconSize, $iconSize)
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  try {
    $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.Clear([Drawing.ColorTranslator]::FromHtml($mark.rect.fill))
    $graphics.ScaleTransform($iconSize / 100.0, $iconSize / 100.0)
    foreach ($shape in @($mark.circle) + $mark.polygon) {
      $brush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($shape.fill))
      try {
        if ($shape.LocalName -eq 'circle') {
          $radius = [single]$shape.r
          $graphics.FillEllipse($brush, [single]$shape.cx - $radius, [single]$shape.cy - $radius, 2 * $radius, 2 * $radius)
        } else {
          $points = foreach ($pair in $shape.points.Split(' ')) {
            $x, $y = $pair.Split(',')
            [Drawing.PointF]::new($x, $y)
          }
          $graphics.FillPolygon($brush, [Drawing.PointF[]]$points)
        }
      } finally { $brush.Dispose() }
    }
    $filename = if ($iconSize -eq 180) { 'apple-touch-icon.png' } else { "icon-$iconSize.png" }
    $bitmap.Save((Join-Path $iconDirectory $filename), [Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $graphics.Dispose()
    $bitmap.Dispose()
  }
}
