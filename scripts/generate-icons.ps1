# Canyon uses SVG polygons. Ubud uses the approved 512px raster of its curved SVG.
param([ValidateSet('us-west-2027', 'bali-2027')][string[]]$Slug = @('us-west-2027', 'bali-2027'))
$ErrorActionPreference = 'Stop'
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

foreach ($trip in $Slug) {
  $iconDirectory = Join-Path $PSScriptRoot "../src/trips/$trip/icons"
  $master = $null
  try {
    if ($trip -eq 'bali-2027') {
      $master = [Drawing.Image]::FromFile((Join-Path $iconDirectory 'icon-512.png'))
      $sizes = @(180, 192)
    } else {
      $mark = ([xml](Get-Content -Raw -LiteralPath (Join-Path $iconDirectory 'icon.svg'))).svg
      $sizes = @(180, 192, 512)
    }
    foreach ($iconSize in $sizes) {
      $bitmap = [Drawing.Bitmap]::new($iconSize, $iconSize)
      $graphics = [Drawing.Graphics]::FromImage($bitmap)
      try {
        if ($master) {
          $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
          $graphics.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::Half
          $graphics.Clear($master.GetPixel(0, 0))
          $graphics.DrawImage($master, 0, 0, $iconSize, $iconSize)
        } else {
          $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
          Write-CanyonIcon $graphics $mark $iconSize
        }
        $filename = if ($iconSize -eq 180) { 'apple-touch-icon.png' } else { "icon-$iconSize.png" }
        $bitmap.Save((Join-Path $iconDirectory $filename), [Drawing.Imaging.ImageFormat]::Png)
      } finally {
        $graphics.Dispose()
        $bitmap.Dispose()
      }
    }
  } finally {
    if ($master) { $master.Dispose() }
  }
}
